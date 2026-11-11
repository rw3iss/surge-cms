/**
 * What a notification digest reads, per source — each returns ITEMS with the
 * text to summarize, a title, who it came from, a link and its group:
 *
 *  - form submissions (saved ones), grouped per form — field `answers`
 *  - contact messages (spam excluded) — field `message`
 *  - the notification LOG (`notification_events`), grouped per type — field
 *    `body`; a logged notification about a record already listed above
 *    (its `ref`) is skipped, so a saved submission is not listed twice.
 *    A form that does not save submissions still shows up here.
 *
 * The same loaders are registered as AI summary SOURCES, so any of these
 * records can be summarized on demand by key (POST /ai/summaries/summarize).
 */
import { formatAnswerValue, formContactValues, NOTIFICATION_TYPES, type NotificationDigestGroupKind, type NotificationDigestSettings, } from '@sitesurge/types';
import { query, } from '../../db';
import { registerSummarySource, type SummaryInput, } from '../ai/summaries';
import { eventsBetween, eventsByIds, } from '../notifications';
import { UNLOGGED_TYPES, } from '../notifications/events';

export interface DigestSourceItem extends SummaryInput {
    from: string | null;
    at: string;
    url: string | null;
    title: string;
    groupKey: string;
    groupKind: NotificationDigestGroupKind;
    groupLabel: string;
    groupUrl: string | null;
}

export interface Range { from: Date; to: Date; }

// ─── Form submissions ────────────────────────────────────────────────────────

interface SubRow {
    id: string; form_id: string; answers: unknown; submitted_at: Date; form_title: string;
    user_name: string | null; user_email: string | null;
}
interface QRow { id: string; form_id: string; question: string; type: string | null; contact_field: string | null; order: number; }

const submissionUrl = (formId: string, id: string,) => `/admin/forms/${formId}/submissions?submission=${id}`;

async function submissionItems(rows: SubRow[],): Promise<DigestSourceItem[]> {
    if (!rows.length) return [];
    const formIds = [...new Set(rows.map((r,) => r.form_id),),];
    const qs = await query<QRow>(
        `SELECT id, form_id, question, type::text AS type, contact_field, "order" FROM form_questions WHERE form_id = ANY($1::uuid[]) ORDER BY "order"`,
        [formIds,],
    );
    const byForm = new Map<string, QRow[]>();
    for (const q of qs.rows) byForm.set(q.form_id, [...(byForm.get(q.form_id,) ?? []), q,],);
    return rows.map((r,) => {
        const questions = byForm.get(r.form_id,) ?? [];
        const answers = Array.isArray(r.answers,) ? r.answers as Array<{ questionId: string; value: unknown; }> : [];
        const lines: string[] = [];
        for (const q of questions) {
            const v = formatAnswerValue(answers.find((a,) => a.questionId === q.id)?.value,).trim();
            if (v) lines.push(`${q.question}: ${v}`,);
        }
        const contact = formContactValues(
            questions.map((q,) => ({ id: q.id, question: q.question, type: q.type, contactField: q.contact_field as never, })),
            answers,
        );
        const from = r.user_name || contact.name || r.user_email || contact.email || null;
        return {
            entityType: 'form_submission', entityId: r.id, field: 'answers',
            text: lines.join('\n',), title: `${r.form_title} submission`,
            from, at: new Date(r.submitted_at,).toISOString(), url: submissionUrl(r.form_id, r.id,),
            groupKey: `form:${r.form_id}`, groupKind: 'form', groupLabel: r.form_title, groupUrl: `/admin/forms/${r.form_id}/submissions`,
        };
    },);
}

const SUB_SELECT = `SELECT s.id, s.form_id, s.answers, s.submitted_at, f.title AS form_title,
        u.display_name AS user_name, u.email AS user_email
   FROM form_submissions s JOIN forms f ON f.id = s.form_id LEFT JOIN users u ON u.id = s.user_id`;

export async function formSubmissions(range: Range, formIds: string[], limit: number,): Promise<DigestSourceItem[]> {
    const r = await query<SubRow>(
        `${SUB_SELECT}
          WHERE s.submitted_at >= $1 AND s.submitted_at < $2 AND ($3::uuid[] IS NULL OR s.form_id = ANY($3::uuid[]))
          ORDER BY s.submitted_at DESC LIMIT $4`,
        [range.from, range.to, formIds.length ? formIds : null, limit,],
    );
    return submissionItems(r.rows,);
}

// ─── Contact messages ────────────────────────────────────────────────────────

interface MsgRow { id: string; name: string; email: string; subject: string | null; message: string; created_at: Date; }

function messageItem(r: MsgRow,): DigestSourceItem {
    return {
        entityType: 'contact_message', entityId: r.id, field: 'message',
        text: `${r.subject ? `Subject: ${r.subject}\n` : ''}${r.message}`,
        title: r.subject ? `Contact message: ${r.subject}` : 'Contact message',
        from: r.name ? `${r.name} (${r.email})` : r.email,
        at: new Date(r.created_at,).toISOString(), url: `/admin/messages/${r.id}`,
        groupKey: 'messages', groupKind: 'messages', groupLabel: 'Contact messages', groupUrl: '/admin/messages',
    };
}

export async function contactMessages(range: Range, limit: number,): Promise<DigestSourceItem[]> {
    const r = await query<MsgRow>(
        `SELECT id, name, email, subject, message, created_at FROM contact_messages
          WHERE created_at >= $1 AND created_at < $2 AND status <> 'spam' ORDER BY created_at DESC LIMIT $3`,
        [range.from, range.to, limit,],
    );
    return r.rows.map(messageItem,);
}

// ─── Notification log ────────────────────────────────────────────────────────

export const typeLabel = (type: string,) => NOTIFICATION_TYPES.find((t,) => t.key === type)?.label
    ?? type.replace(/_/g, ' ',).replace(/^\w/, (c,) => c.toUpperCase(),);

export async function notificationItems(
    range: Range,
    opts: { types: string[]; limit: number; skipRefs: Set<string>; },
): Promise<DigestSourceItem[]> {
    const events = await eventsBetween(range.from, range.to, { types: opts.types, limit: opts.limit, },);
    return events
        .filter((e,) => !UNLOGGED_TYPES.has(e.type,) && !(e.refType && e.refId && opts.skipRefs.has(`${e.refType}:${e.refId}`,)))
        .map((e,) => ({
            entityType: 'notification_event', entityId: e.id, field: 'body',
            text: e.body || e.title, title: e.title, from: null, at: e.createdAt, url: e.url,
            groupKey: `type:${e.type}`, groupKind: 'notification' as const, groupLabel: typeLabel(e.type,), groupUrl: null,
        }));
}

// ─── All sources for a digest ────────────────────────────────────────────────

export interface GatherResult { items: DigestSourceItem[]; total: number; omitted: number; counts: { forms: number; messages: number; notifications: number; }; }

/** Every item in the range from the enabled sources, newest first, capped at `maxItems`. */
export async function gatherItems(range: Range, d: NotificationDigestSettings['digest'],): Promise<GatherResult> {
    const cap = d.maxItems + 1;
    const [forms, messages,] = await Promise.all([
        d.forms ? formSubmissions(range, d.formIds, cap,) : Promise.resolve([],),
        d.messages ? contactMessages(range, cap,) : Promise.resolve([],),
    ],);
    // A notification about a record listed above is not listed again.
    const skipRefs = new Set([...forms, ...messages,].map((i,) => `${i.entityType}:${i.entityId}`,),);
    // With a source turned off, its saved records' notifications are skipped too (only unsaved submissions remain).
    if (!d.forms || !d.messages) {
        const extra = await query<{ ref_type: string; ref_id: string; }>(
            `SELECT ref_type, ref_id FROM notification_events
              WHERE created_at >= $1 AND created_at < $2 AND ref_type = ANY($3::text[]) AND ref_id IS NOT NULL`,
            [range.from, range.to, [...(!d.forms ? ['form_submission',] : []), ...(!d.messages ? ['contact_message',] : []),],],
        ).catch(() => ({ rows: [], }));
        for (const r of extra.rows) skipRefs.add(`${r.ref_type}:${r.ref_id}`,);
    }
    const notes = d.notifications ? await notificationItems(range, { types: d.notificationTypes, limit: cap * 2, skipRefs, },) : [];
    const all = [...forms, ...messages, ...notes,].sort((a, b,) => b.at.localeCompare(a.at,));
    return {
        items: all.slice(0, d.maxItems,),
        total: all.length,
        omitted: Math.max(0, all.length - d.maxItems,),
        counts: { forms: forms.length, messages: messages.length, notifications: notes.length, },
    };
}

/** Counts only (the Generate modal's preview). */
export async function countItems(range: Range, d: NotificationDigestSettings['digest'],): Promise<GatherResult['counts']> {
    const r = await query<{ forms: string; messages: string; notifications: string; }>(
        `SELECT
            (SELECT COUNT(*) FROM form_submissions WHERE submitted_at >= $1 AND submitted_at < $2 AND ($3::uuid[] IS NULL OR form_id = ANY($3::uuid[]))) AS forms,
            (SELECT COUNT(*) FROM contact_messages WHERE created_at >= $1 AND created_at < $2 AND status <> 'spam') AS messages,
            (SELECT COUNT(*) FROM notification_events WHERE created_at >= $1 AND created_at < $2
                AND type <> ALL($4::text[]) AND ($5::text[] IS NULL OR type = ANY($5::text[]))
                AND NOT (ref_type IN ('form_submission', 'contact_message') AND ref_id IS NOT NULL)) AS notifications`,
        [range.from, range.to, d.formIds.length ? d.formIds : null, [...UNLOGGED_TYPES,], d.notificationTypes.length ? d.notificationTypes : null,],
    );
    const row = r.rows[0];
    return {
        forms: d.forms ? Number(row?.forms ?? 0,) : 0,
        messages: d.messages ? Number(row?.messages ?? 0,) : 0,
        notifications: d.notifications ? Number(row?.notifications ?? 0,) : 0,
    };
}

// ─── Summary sources (on-demand summaries by key) ────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuids = (ids: string[],) => ids.filter((id,) => UUID_RE.test(id,),);

export function registerDigestSummarySources(): void {
    registerSummarySource({
        entityType: 'form_submission', label: 'Form submission', fields: ['answers',],
        load: async (ids,) => {
            const r = await query<SubRow>(`${SUB_SELECT} WHERE s.id = ANY($1::uuid[])`, [uuids(ids,),],);
            return submissionItems(r.rows,);
        },
    },);
    registerSummarySource({
        entityType: 'contact_message', label: 'Contact message', fields: ['message',],
        load: async (ids,) => {
            const r = await query<MsgRow>(`SELECT id, name, email, subject, message, created_at FROM contact_messages WHERE id = ANY($1::uuid[])`, [uuids(ids,),],);
            return r.rows.map(messageItem,);
        },
    },);
    registerSummarySource({
        entityType: 'notification_event', label: 'Notification', fields: ['body',],
        load: async (ids,) => (await eventsByIds(uuids(ids,),)).map((e,) => ({
            entityType: 'notification_event', entityId: e.id, field: 'body', text: e.body || e.title, title: e.title,
        })),
    },);
}

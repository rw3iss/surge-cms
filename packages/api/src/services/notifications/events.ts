/**
 * The notification LOG: one `notification_events` row per `notify()` call,
 * whatever its channels and recipients — the source of "other notifications"
 * in notification digests. Never throws.
 */
import type { NotificationEvent, } from '@sitesurge/types';
import { query, } from '../../db';
import { logger, } from '../../utils/logger';
import { shortForm, type NotificationMessage, } from './channels';

/** Types that are not logged (a digest must not report digests). */
export const UNLOGGED_TYPES = new Set(['notification_digest', 'social_analytics_digest',],);

const MAX_BODY = 8000;

/** The full plain text of a message (its text, else its HTML stripped). */
export function messageText(msg: NotificationMessage,): string {
    if (msg.text?.trim()) return msg.text.trim();
    if (msg.html) {
        return msg.html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '',).replace(/<br\s*\/?>|<\/(p|div|tr|h\d|li)>/gi, '\n',)
            .replace(/<[^>]+>/g, '',).replace(/&nbsp;/g, ' ',).replace(/&amp;/g, '&',).replace(/&lt;/g, '<',).replace(/&gt;/g, '>',)
            .replace(/&quot;/g, '"',).replace(/&#39;/g, "'",).replace(/[ \t]+/g, ' ',).replace(/\n\s*\n+/g, '\n',).trim();
    }
    return msg.body?.trim() ?? '';
}

export async function logEvent(type: string, msg: NotificationMessage,): Promise<void> {
    if (UNLOGGED_TYPES.has(type,)) return;
    try {
        const f = shortForm(msg,);
        const body = messageText(msg,) || f.body || '';
        await query(
            `INSERT INTO notification_events (type, title, body, url, ref_type, ref_id) VALUES ($1, $2, $3, $4, $5, $6)`,
            [type.slice(0, 64,), f.title.slice(0, 300,), body.slice(0, MAX_BODY,) || null, f.url, msg.ref?.type ?? null, msg.ref?.id ?? null,],
        );
    } catch (err) {
        logger.warn('notification log: insert failed', { type, error: (err as Error).message, },);
    }
}

interface Row { id: string; type: string; title: string; body: string | null; url: string | null; ref_type: string | null; ref_id: string | null; created_at: Date; }

export const mapEvent = (r: Row,): NotificationEvent => ({
    id: r.id, type: r.type, title: r.title, body: r.body, url: r.url, refType: r.ref_type, refId: r.ref_id,
    createdAt: new Date(r.created_at,).toISOString(),
});

/** Events in [from, to), newest first. */
export async function eventsBetween(from: Date, to: Date, opts: { types?: string[]; limit?: number; } = {},): Promise<NotificationEvent[]> {
    const r = await query<Row>(
        `SELECT * FROM notification_events
          WHERE created_at >= $1 AND created_at < $2 AND ($3::text[] IS NULL OR type = ANY($3::text[]))
          ORDER BY created_at DESC LIMIT $4`,
        [from, to, opts.types?.length ? opts.types : null, opts.limit ?? 1000,],
    );
    return r.rows.map(mapEvent,);
}

export async function eventsByIds(ids: string[],): Promise<NotificationEvent[]> {
    if (!ids.length) return [];
    const r = await query<Row>(`SELECT * FROM notification_events WHERE id::text = ANY($1::text[])`, [ids,],);
    return r.rows.map(mapEvent,);
}

/** Drop log rows older than `days`. */
export async function sweepEvents(days: number,): Promise<number> {
    const r = await query(`DELETE FROM notification_events WHERE created_at < NOW() - make_interval(days => $1)`, [days,],);
    return r.rowCount ?? 0;
}

/**
 * A notification digest as an EMAIL: inline styles inside the branded shell.
 * Pure (digest + layout in, HTML out). Brief by design: the headline, the
 * "Needs attention" list, then each group with its items' cliff notes and a
 * link to the full content.
 */
import { aiSummaryPriorityLabel, type NotificationDigest, type NotificationDigestItem, } from '@sitesurge/types';
import { escapeHtml as esc, } from '../../utils/html';
import { type BrandLayout, brandedEmail, } from '../mail/branded';

const FONT = 'Arial,Helvetica,sans-serif';
const MUTED = '#6b7280';
const TEXT = '#111827';
const BORDER = '#e5e7eb';
const ACCENT = '#2563eb';
const PRIORITY_COLORS: Record<number, { fg: string; bg: string; }> = {
    5: { fg: '#991b1b', bg: '#fee2e2', },
    4: { fg: '#9a3412', bg: '#ffedd5', },
    3: { fg: '#1e40af', bg: '#dbeafe', },
    2: { fg: '#374151', bg: '#f3f4f6', },
    1: { fg: '#6b7280', bg: '#f9fafb', },
};
/** Items per group in the email; the rest are counted with a link to the browser view. */
export const EMAIL_ITEMS_PER_GROUP = 12;

const row = (html: string, pad = '8px 32px',) => `<tr><td style="padding:${pad};font-family:${FONT}">${html}</td></tr>`;
const h2 = (t: string,) => `<p style="margin:16px 0 8px;font-family:${FONT};font-size:16px;font-weight:700;color:${TEXT}">${t}</p>`;

function fmtDay(isoStr: string, tz?: string,): string {
    try {
        return new Date(isoStr,).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz, },);
    } catch {
        return isoStr.slice(0, 10,);
    }
}

export function periodText(from: string, to: string, tz?: string,): string {
    // `to` is exclusive: show the day before when it falls at midnight.
    const end = new Date(to,);
    const endShown = end.getUTCHours() === 0 && end.getUTCMinutes() === 0 ? new Date(end.getTime() - 1,).toISOString() : to;
    return `${fmtDay(from, tz,)} – ${fmtDay(endShown, tz,)}`;
}

export function digestTitle(d: Pick<NotificationDigest, 'from' | 'to'>, tz?: string,): string {
    return `Notification digest · ${periodText(d.from, d.to, tz,)}`;
}

/** Only http(s) or site-relative links, made absolute. */
export function absUrl(url: string | null | undefined, origin: string,): string | null {
    if (!url) return null;
    if (url.startsWith('/',) && !url.startsWith('//',)) return `${origin}${url}`;
    return /^https?:\/\//i.test(url,) ? url : null;
}

const pill = (p: number,) => {
    const c = PRIORITY_COLORS[p] ?? PRIORITY_COLORS[3]!;
    return `<span style="display:inline-block;padding:1px 7px;border-radius:9px;font-size:11px;font-weight:700;color:${c.fg};background:${c.bg}">${esc(aiSummaryPriorityLabel(p,),)}</span>`;
};

function itemHtml(i: NotificationDigestItem, origin: string, why?: string,): string {
    const link = absUrl(i.url, origin,);
    const meta = [i.category, i.from, fmtDay(i.at,),].filter(Boolean,).map((x,) => esc(String(x,),),).join(' · ',);
    const actions = (why ? [why,] : why === '' ? [] : i.actions).map((a,) => `<div style="color:${TEXT};font-size:13px;margin-top:2px">→ ${esc(a,)}</div>`,).join('',);
    return `<div style="padding:8px 0;border-top:1px solid ${BORDER}">`
        + `<div style="font-size:14px;line-height:1.45;color:${TEXT}">${i.priority >= 4 ? `${pill(i.priority,)} ` : ''}${esc(i.gist ?? i.excerpt,)}</div>`
        + actions
        + `<div style="font-size:12px;color:${MUTED};margin-top:3px">${meta}${link ? ` · <a href="${esc(link,)}" style="color:${ACCENT}">Open</a>` : ''}</div>`
        + `</div>`;
}

export function renderDigestEmail(digest: NotificationDigest, layout: BrandLayout, opts: { viewUrl: string; settingsUrl: string; origin: string; tz?: string; },): string {
    const title = digestTitle(digest, opts.tz,);
    const data = digest.data;
    if (!data) return brandedEmail(row(`<p>This digest has no data.</p>`, '24px 32px',), layout, { title, },);
    const items = new Map(data.groups.flatMap((g,) => g.items).map((i,) => [i.key, i,]),);
    const parts: string[] = [];
    parts.push(row(
        `<p style="margin:0;font-size:22px;font-weight:700;color:${TEXT}">${esc(title,)}</p>`
        + `<p style="margin:6px 0 0;font-size:15px;color:${TEXT};line-height:1.4">${esc(data.headline ?? '',)}</p>`
        + `<p style="margin:4px 0 0;font-size:12px;color:${MUTED}">${data.total} item${data.total === 1 ? '' : 's'}${digest.urgentCount ? ` · ${digest.urgentCount} high priority` : ''}${data.omitted ? ` · ${data.omitted} not summarized (limit)` : ''}</p>`,
        '24px 32px 8px',
    ),);

    const prio = data.priorities.map((p,) => ({ p, i: items.get(p.key,), })).filter((x,) => x.i);
    if (prio.length) {
        parts.push(row(
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7ed;border-left:4px solid #ea580c;border-radius:6px"><tr><td style="padding:10px 14px;font-family:${FONT}">`
            + `<div style="font-size:15px;font-weight:700;color:${TEXT}">Needs attention</div>`
            + prio.map(({ p, i, },) => itemHtml(i!, opts.origin, p.why,),).join('',)
            + `</td></tr></table>`,
        ),);
    }

    for (const g of data.groups) {
        const shown = g.items.slice(0, EMAIL_ITEMS_PER_GROUP,);
        const groupLink = absUrl(g.url, opts.origin,);
        parts.push(row(
            h2(`${esc(g.label,)} <span style="font-weight:400;color:${MUTED}">· ${g.count}</span>`)
            + (g.summary ? `<p style="margin:0 0 4px;font-size:13px;color:${MUTED}">${esc(g.summary,)}</p>` : '')
            + shown.map((i,) => itemHtml(i, opts.origin,),).join('',)
            + (g.count > shown.length
                ? `<p style="margin:6px 0 0;font-size:12px"><a href="${esc(groupLink ?? opts.viewUrl,)}" style="color:${ACCENT}">+${g.count - shown.length} more</a></p>`
                : ''),
        ),);
    }
    if (!data.groups.length) parts.push(row(`<p style="font-size:14px;color:${MUTED}">Nothing new in this period.</p>`,),);
    if (data.ai.error) parts.push(row(`<p style="margin:8px 0 0;font-size:12px;color:${MUTED}">Note: ${esc(data.ai.error,)}</p>`,),);
    parts.push(row(
        `<p style="margin:12px 0 0"><a href="${esc(opts.viewUrl,)}" style="display:inline-block;padding:10px 16px;background:${ACCENT};color:#fff;border-radius:6px;text-decoration:none;font-size:14px;font-weight:700">Open the digest</a></p>`
        + `<p style="margin:12px 0 0;font-size:12px;color:${MUTED}"><a href="${esc(opts.settingsUrl,)}" style="color:${MUTED}">Digest settings</a></p>`,
        '8px 32px 24px',
    ),);
    return brandedEmail(parts.join('',), layout, { title, preheader: data.headline ?? undefined, },);
}

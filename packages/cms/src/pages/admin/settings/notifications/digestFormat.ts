/** Formatting for notification digests (admin). Pure. */
import { aiSummaryPriorityLabel, type NotificationDigestSendResponse, } from '@sitesurge/types';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',];

const fmt = (d: Date, withTime: boolean,) => d.toLocaleString('en-US', withTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', }
    : { month: 'short', day: 'numeric', year: 'numeric', },);

/** "Nov 1, 2026 9:00 AM – Nov 8, 2026 9:00 AM" (times only when not at midnight). */
export function rangeLabel(from: string, to: string,): string {
    const a = new Date(from,);
    const b = new Date(to,);
    const midnight = (d: Date,) => d.getHours() === 0 && d.getMinutes() === 0;
    const withTime = !(midnight(a,) && midnight(b,));
    return `${fmt(a, withTime,)} – ${fmt(withTime ? b : new Date(b.getTime() - 1,), withTime,)}`;
}

export const when = (iso: string | null | undefined,) => (iso ? new Date(iso,).toLocaleString() : '—');

export const priorityLabel = aiSummaryPriorityLabel;

export function parseRecipients(text: string,): string[] {
    return [...new Set(text.split(/[\s,;]+/,).map((x,) => x.trim().toLowerCase(),).filter(Boolean,),),];
}

export function invalidRecipients(list: string[],): string[] {
    return list.filter((a,) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a,));
}

export function sendResultMessage(r: NotificationDigestSendResponse,): { kind: 'success' | 'error' | 'info'; text: string; } {
    if (r.reason === 'not_ready') return { kind: 'info', text: 'The digest is not ready yet.', };
    if (r.reason === 'no_recipients') return { kind: 'info', text: 'No recipients — add them in Digest settings or on the "Notification digest" type.', };
    if (!r.sent) return { kind: 'error', text: `The email could not be sent to ${r.recipients.length} recipient(s).`, };
    return { kind: 'success', text: `Emailed to ${r.sent} recipient${r.sent === 1 ? '' : 's'}${r.failed ? ` (${r.failed} failed)` : ''}.`, };
}

/** `yyyy-mm-dd` of a date in local time. */
export function localDay(d: Date,): string {
    const p = (n: number,) => String(n,).padStart(2, '0',);
    return `${d.getFullYear()}-${p(d.getMonth() + 1,)}-${p(d.getDate(),)}`;
}

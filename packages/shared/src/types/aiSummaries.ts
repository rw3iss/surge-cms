/**
 * AI SUMMARIES — one stored "cliff notes" summary per piece of content,
 * keyed by (entity type, entity id, field). Any part of the CMS can ask for
 * one (`services/ai/summaries.ts`): a stored summary of the SAME text is
 * reused, a changed text or `force` makes a new one. Digests read them; a
 * future "Summarize" button on any field writes the same rows.
 */

/** How much a summarized item needs an admin's eye: 1 = info only … 5 = act now. */
export type AiSummaryPriority = 1 | 2 | 3 | 4 | 5;

export const AI_SUMMARY_PRIORITIES: Array<{ value: AiSummaryPriority; label: string; }> = [
    { value: 5, label: 'Urgent', },
    { value: 4, label: 'High', },
    { value: 3, label: 'Normal', },
    { value: 2, label: 'Low', },
    { value: 1, label: 'Info', },
];

export function aiSummaryPriorityLabel(p: number | null | undefined,): string {
    return AI_SUMMARY_PRIORITIES.find((x,) => x.value === p,)?.label ?? 'Normal';
}

/** One stored summary. */
export interface AiSummary {
    id: string;
    /** What was summarized: `form_submission`, `contact_message`, `notification_event`, any key. */
    entityType: string;
    entityId: string;
    /** Which field of it (`answers`, `message`, `body`, …). */
    field: string;
    /** The gist in one or two short sentences. */
    gist: string;
    /** What an admin should do about it (may be empty). */
    actions: string[];
    priority: AiSummaryPriority;
    /** A short topic label ("Tip", "Bug report", "Complaint", "Spam" …). */
    category: string | null;
    /** sha256 of the summarized text — a changed text makes the summary stale. */
    sourceHash: string;
    provider: string | null;
    pool: string | null;
    generatedAt: string;
}

/** POST /ai/summaries/summarize — summarize one registered entity's field(s). */
export interface AiSummarizeBody {
    entityType: string;
    entityId: string;
    /** One field; default = every field the entity's source summarizes. */
    field?: string;
    /** Make a new summary even when a current one exists. */
    force?: boolean;
}

export interface AiSummariesQuery {
    entityType: string;
    /** Comma-separated ids. */
    ids: string;
    field?: string;
}

export interface AiSummarizeResponse {
    summaries: AiSummary[];
    /** Made now (vs reused). */
    generated: number;
    reused: number;
    /** Why some could not be made (no AI session, …). */
    error: string | null;
}

/** The entity types that can be summarized on demand (registered sources). */
export interface AiSummarySourceInfo {
    entityType: string;
    label: string;
    fields: string[];
}

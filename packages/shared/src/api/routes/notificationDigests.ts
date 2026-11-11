/**
 * /notification-digests — Settings → Notifications → Digests (staff).
 * Wire types for routes/notificationDigests.ts.
 */
import type { NotificationDigest, NotificationDigestSettings, NotificationDigestSummary, } from '../../types/notificationDigests';

export type NotificationDigestSettingsResponse = NotificationDigestSettings;
export interface NotificationDigestSettingsBody {
    digest?: Partial<NotificationDigestSettings['digest']>;
    email?: Partial<NotificationDigestSettings['email']>;
    retentionDays?: number | null;
}

export interface NotificationDigestsQuery {
    page?: number;
    limit?: number;
}
export type NotificationDigestsResponse = NotificationDigestSummary[];
export type NotificationDigestResponse = NotificationDigest;

/** The period "Generate now" covers by default: since the end of the previous digest. */
export interface NotificationDigestNextRangeResponse {
    from: string;
    to: string;
    /** The previous digest it continues from (null = none yet → the last frequency period). */
    previousId: string | null;
    /** How many items fall in the period, per source. */
    counts: { forms: number; messages: number; notifications: number; };
}

export interface NotificationDigestCreateBody {
    /** ISO date or date-time; default = since the previous digest. */
    from?: string;
    to?: string;
    email?: boolean;
    /** Summarize every item again (default: the settings value). */
    resummarize?: boolean;
}

export interface NotificationDigestSendResponse {
    sent: number;
    recipients: string[];
    failed?: number;
    reason?: 'not_ready' | 'no_recipients' | null;
}

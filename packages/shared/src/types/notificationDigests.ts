/**
 * NOTIFICATION DIGESTS — a periodic "what needs an eye" report of everything
 * that happened in the CMS since the previous digest: form submissions,
 * contact messages and every other notification, each summarized by the AI
 * into cliff notes (gist + actions + priority), the most important first.
 * Stored as a SNAPSHOT (`notification_digests.data`). Settings → Notifications
 * → Digests. Guide: docs/how-it-works/NOTIFICATION-DIGESTS.md.
 */
import type { AiSummaryPriority, } from './aiSummaries';

export type NotificationDigestFrequency = 'daily' | 'weekly' | 'monthly';

export interface NotificationDigestSettings {
    digest: {
        enabled: boolean;
        frequency: NotificationDigestFrequency;
        /** Weekly: 0 = Sunday … 6 = Saturday. */
        weekday: number;
        /** Monthly: 1–28. */
        monthDay: number;
        /** Local hour (0–23) in `timezone`. */
        hour: number;
        timezone: string;
        /** Include saved form submissions. */
        forms: boolean;
        /** Only these forms (ids); empty = every form. */
        formIds: string[];
        /** Include contact messages (spam excluded). */
        messages: boolean;
        /** Include other notifications. */
        notifications: boolean;
        /** Only these notification types; empty = every type. */
        notificationTypes: string[];
        /** At most this many items are summarized per digest (the newest are kept). */
        maxItems: number;
        /** The claude-broker pool the summaries run on (falls back to `analytics`, the default pool, then the Anthropic API). */
        aiPool: string;
        /** Summarize every item again, even ones with a stored summary. */
        resummarize: boolean;
    };
    email: {
        enabled: boolean;
        /** Extra addresses for the digest email. */
        recipients: string[];
        /** augment = these + the email recipients of the "Notification digest" type; override = only these. */
        recipientMode: 'augment' | 'override';
    };
    /** Keep digests this many days; null = forever. */
    retentionDays: number | null;
}

export const DEFAULT_NOTIFICATION_DIGEST_SETTINGS: NotificationDigestSettings = {
    digest: {
        enabled: true,
        frequency: 'weekly',
        weekday: 1,
        monthDay: 1,
        hour: 9,
        timezone: 'America/New_York',
        forms: true,
        formIds: [],
        messages: true,
        notifications: true,
        notificationTypes: [],
        maxItems: 300,
        aiPool: 'summaries',
        resummarize: false,
    },
    email: { enabled: true, recipients: [], recipientMode: 'augment', },
    retentionDays: 365,
};

/** One summarized item in a digest. */
export interface NotificationDigestItem {
    /** `<entityType>:<entityId>` — unique in the digest. */
    key: string;
    entityType: string;
    entityId: string;
    title: string;
    /** Who it came from (name / email), when known. */
    from: string | null;
    at: string;
    /** Admin link to the full content. */
    url: string | null;
    /** The start of the original text (shown when there is no summary). */
    excerpt: string;
    gist: string | null;
    actions: string[];
    priority: AiSummaryPriority;
    category: string | null;
}

export type NotificationDigestGroupKind = 'form' | 'messages' | 'notification';

/** Items of one source: one form, the contact messages, or one notification type. */
export interface NotificationDigestGroup {
    key: string;
    kind: NotificationDigestGroupKind;
    label: string;
    /** Admin link to the whole group (the form's submissions, the inbox …). */
    url: string | null;
    count: number;
    /** One line written by the AI about the group. */
    summary: string | null;
    /** Most important first. */
    items: NotificationDigestItem[];
}

export interface NotificationDigestData {
    v: 1;
    from: string;
    to: string;
    total: number;
    /** Items left out by `maxItems`. */
    omitted: number;
    headline: string | null;
    /** The items that need attention, most important first (item keys + why). */
    priorities: Array<{ key: string; why: string; }>;
    groups: NotificationDigestGroup[];
    ai: {
        status: 'ok' | 'partial' | 'failed' | 'skipped';
        error: string | null;
        provider: string | null;
        pool: string | null;
        /** Summaries made for this digest vs reused from earlier ones. */
        generated: number;
        reused: number;
        missing: number;
    };
}

export interface NotificationDigestSummary {
    id: string;
    frequency: NotificationDigestFrequency | 'manual';
    trigger: 'schedule' | 'manual';
    /** ISO timestamps — the digest covers [from, to). */
    from: string;
    to: string;
    status: 'generating' | 'ready' | 'failed';
    headline: string | null;
    itemCount: number;
    /** Items at priority 4–5. */
    urgentCount: number;
    createdAt: string;
    emailedAt: string | null;
    emailCount: number;
    error: string | null;
}

export interface NotificationDigest extends NotificationDigestSummary {
    data: NotificationDigestData | null;
}

/** One logged notification (every `notify()` call, whoever receives it). */
export interface NotificationEvent {
    id: string;
    type: string;
    title: string;
    body: string | null;
    url: string | null;
    refType: string | null;
    refId: string | null;
    createdAt: string;
}

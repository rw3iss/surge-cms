import type {
    NotificationDigestCreateBody,
    NotificationDigestNextRangeResponse,
    NotificationDigestResponse,
    NotificationDigestSendResponse,
    NotificationDigestSettingsBody,
    NotificationDigestSettingsResponse,
    NotificationDigestsQuery,
    NotificationDigestSummary,
    Paginated,
} from '@sitesurge/types';
import { ModuleBase, } from './base';

/**
 * /notification-digests — AI "cliff notes" digests of form submissions,
 * contact messages and other notifications since the previous digest
 * (Settings → Notifications → Digests).
 */
export class NotificationDigestsModule extends ModuleBase {
    protected readonly module = 'notification-digests';
    private readonly fresh = { cache: false, } as const;

    /** Digest settings: schedule, sources, AI pool, email, retention. */
    settings(): Promise<NotificationDigestSettingsResponse> {
        return this.get('/notification-digests/settings', { options: this.fresh, },);
    }

    updateSettings(body: NotificationDigestSettingsBody,): Promise<NotificationDigestSettingsResponse> {
        return this.mutate('PUT', '/notification-digests/settings', { body, invalidates: ['notification-digests',], },);
    }

    /** The period "Generate now" covers by default (since the previous digest) + item counts. */
    nextRange(): Promise<NotificationDigestNextRangeResponse> {
        return this.get('/notification-digests/next-range', { options: this.fresh, },);
    }

    /** Stored digests, newest first (paginated). */
    list(query: NotificationDigestsQuery = {},): Promise<Paginated<NotificationDigestSummary>> {
        return this.getPaged('/notification-digests', { query: { ...query, }, options: this.fresh, },);
    }

    /** One digest with its snapshot. */
    digest(id: string,): Promise<NotificationDigestResponse> {
        return this.get('/notification-digests/:id', { params: { id, }, options: this.fresh, },);
    }

    /** Generate a digest now (default: since the previous digest). Returns at once ('generating') — poll `digest(id)`. */
    generate(body: NotificationDigestCreateBody = {},): Promise<NotificationDigestResponse> {
        return this.mutate('POST', '/notification-digests', { body, invalidates: ['notification-digests',], },);
    }

    /** Email a stored digest to the configured recipients. */
    send(id: string,): Promise<NotificationDigestSendResponse> {
        return this.mutate('POST', '/notification-digests/:id/send', { params: { id, }, invalidates: ['notification-digests',], },);
    }

    remove(id: string,): Promise<{ deleted: true; }> {
        return this.mutate('DELETE', '/notification-digests/:id', { params: { id, }, invalidates: ['notification-digests',], },);
    }

    /** URL of a digest's email rendering (HTML page; staff session). */
    emailUrl(id: string,): string {
        return `${this.core.config.apiBase}/notification-digests/${encodeURIComponent(id,)}/email`;
    }
}

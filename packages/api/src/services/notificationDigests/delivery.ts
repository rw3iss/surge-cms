/**
 * Delivery: the digest email (settings recipients, plus — in `augment` mode —
 * the email recipients of the "Notification digest" notification type) and the
 * type's other channels (in-app, desktop, SMS) with a link to the digest.
 */
import type { NotificationDigest, NotificationDigestSendResponse, NotificationDigestSettings, } from '@sitesurge/types';
import { config, } from '../../config';
import { query, } from '../../db';
import { logger, } from '../../utils/logger';
import { sendEmail, } from '../email';
import { brandLayout, } from '../mail/branded';
import { getNotificationSettings, notify, } from '../notifications';
import { digestTitle, renderDigestEmail, } from './email';
import { getSettings, } from './settings';

export const DIGEST_NOTIFICATION_TYPE = 'notification_digest';

const siteUrl = () => String(config.frontendUrl || '',).replace(/\/+$/, '',);
export const digestViewPath = (id: string,) => `/admin/settings?tab=notifications&view=digests&digest=${id}`;
export const DIGEST_SETTINGS_PATH = '/admin/settings?tab=notifications&view=digest-settings';

export async function digestRecipients(settings: NotificationDigestSettings, opts: { manual?: boolean; } = {},): Promise<string[]> {
    if (!settings.email.enabled && !opts.manual) return [];
    const out = new Set(settings.email.recipients.map((a,) => a.toLowerCase(),),);
    if (settings.email.recipientMode === 'augment') {
        const n = (await getNotificationSettings())[DIGEST_NOTIFICATION_TYPE];
        if (n?.email?.enabled) for (const a of n.email.addresses ?? []) if (a.trim()) out.add(a.trim().toLowerCase(),);
    }
    return [...out,];
}

export async function renderEmailFor(digest: NotificationDigest, settings?: NotificationDigestSettings,): Promise<string> {
    const s = settings ?? await getSettings();
    return renderDigestEmail(digest, await brandLayout(), {
        viewUrl: `${siteUrl()}${digestViewPath(digest.id,)}`,
        settingsUrl: `${siteUrl()}${DIGEST_SETTINGS_PATH}`,
        origin: siteUrl(),
        tz: s.digest.timezone,
    },);
}

export async function sendDigestEmail(
    digest: NotificationDigest,
    opts: { settings?: NotificationDigestSettings; manual?: boolean; } = {},
): Promise<NotificationDigestSendResponse> {
    const s = opts.settings ?? await getSettings();
    const recipients = await digestRecipients(s, { manual: opts.manual, },);
    if (digest.status !== 'ready') return { sent: 0, failed: 0, recipients, reason: 'not_ready', };
    if (!recipients.length) return { sent: 0, failed: 0, recipients, reason: 'no_recipients', };
    const html = await renderEmailFor(digest, s,);
    const subject = `${digest.urgentCount ? `[${digest.urgentCount} high priority] ` : ''}${digestTitle(digest, s.digest.timezone,)}`;
    let sent = 0;
    for (const to of recipients) {
        try {
            await sendEmail({ to, subject, html, },);
            sent++;
        } catch (e) {
            logger.warn('notification digest email: send failed', { to, error: (e as Error).message, },);
        }
    }
    if (sent) {
        await query(`UPDATE notification_digests SET emailed_at = NOW(), email_count = email_count + $2, updated_at = NOW() WHERE id = $1`, [digest.id, sent,],);
    }
    return { sent, failed: recipients.length - sent, recipients, reason: null, };
}

/** "Your digest is ready" on the type's other channels (its email channel gets the digest itself). */
export async function announceDigest(digest: NotificationDigest,): Promise<void> {
    if (digest.status !== 'ready') return;
    const title = digestTitle(digest,);
    const body = `${digest.itemCount} item${digest.itemCount === 1 ? '' : 's'}${digest.urgentCount ? `, ${digest.urgentCount} high priority` : ''}. ${digest.headline ?? ''}`.trim();
    await notify(DIGEST_NOTIFICATION_TYPE, {
        subject: title, title, body,
        text: `${title}\n${body}\n${siteUrl()}${digestViewPath(digest.id,)}`,
        url: digestViewPath(digest.id,),
    }, { skipChannels: ['email',], },);
}

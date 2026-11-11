/** Notification digests (Settings → Notifications → Digests). Guide: docs/how-it-works/NOTIFICATION-DIGESTS.md. */
export { getSettings, updateSettings, } from './settings';
export {
    deleteDigest, failStaleDigests, generateDigest, getDigest, listDigests, nextRangeInfo, NOTIFICATION_DIGEST_CRON, sweepRetention,
} from './digests';
export { announceDigest, renderEmailFor, sendDigestEmail, } from './delivery';
export { registerDigestSummarySources, } from './sources';

import { cronRegistry, } from '../cron';
import { NOTIFICATION_DIGEST_CRON, } from './digests';
import { registerDigestSummarySources, } from './sources';

/** Boot: summary sources everywhere; the cron on the primary only (called from the cron init). */
export function initNotificationDigestCron(): void {
    cronRegistry.register(NOTIFICATION_DIGEST_CRON,);
}

registerDigestSummarySources();

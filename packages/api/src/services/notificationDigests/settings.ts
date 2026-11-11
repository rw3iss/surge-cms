/** Notification digest settings (`notification_digest_settings`): schedule, sources, AI, email, retention. */
import {
    DEFAULT_NOTIFICATION_DIGEST_SETTINGS,
    type NotificationDigestSettings,
    type NotificationDigestSettingsBody,
} from '@sitesurge/types';
import { ValidationError, } from '../../core/errors';
import { defaultTimezone, } from '../mailSchedules';
import * as settingsService from '../settings';
import type { AuditContext, } from '../types';

export const SETTINGS_KEY = 'notification_digest_settings';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getSettings(): Promise<NotificationDigestSettings> {
    const raw = await settingsService.get<Partial<NotificationDigestSettings>>(SETTINGS_KEY,).catch(() => null);
    const d = DEFAULT_NOTIFICATION_DIGEST_SETTINGS;
    return {
        // Until saved, the digest follows the site's default time zone.
        digest: { ...d.digest, timezone: await defaultTimezone(), ...(raw?.digest ?? {}), },
        email: { ...d.email, ...(raw?.email ?? {}), },
        retentionDays: raw && 'retentionDays' in raw ? raw.retentionDays ?? null : d.retentionDays,
    };
}

function int(v: unknown, min: number, max: number, label: string,): number {
    const n = Math.round(Number(v,),);
    if (!Number.isFinite(n,) || n < min || n > max) throw new ValidationError(`${label} must be ${min}–${max}.`,);
    return n;
}

function validTimezone(tz: string,): boolean {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz, },);
        return true;
    } catch {
        return false;
    }
}

export function normalizeSettings(n: NotificationDigestSettings,): NotificationDigestSettings {
    const dg = n.digest;
    if (!['daily', 'weekly', 'monthly',].includes(dg.frequency,)) throw new ValidationError('Frequency must be daily, weekly or monthly.',);
    const tz = String(dg.timezone || 'America/New_York',).trim();
    if (!validTimezone(tz,)) throw new ValidationError(`Unknown time zone "${tz}".`,);
    const pool = String(dg.aiPool ?? '',).trim();
    if (pool && !/^[A-Za-z0-9_.-]{1,64}$/.test(pool,)) throw new ValidationError('AI pool: letters, digits, - _ . only.',);
    const formIds = [...new Set((dg.formIds ?? []).map(String,).filter((id,) => UUID_RE.test(id,),),),].slice(0, 200,);
    const types = [...new Set((dg.notificationTypes ?? []).map((t,) => String(t,).trim(),).filter((t,) => /^[a-z0-9_.-]{1,64}$/.test(t,),),),].slice(0, 100,);
    if (!dg.forms && !dg.messages && !dg.notifications) throw new ValidationError('Choose at least one source (forms, messages or notifications).',);
    const recipients = [...new Set((n.email.recipients ?? []).map((a,) => String(a,).trim().toLowerCase(),).filter(Boolean,),),];
    const bad = recipients.find((a,) => !EMAIL_RE.test(a,),);
    if (bad) throw new ValidationError(`Not an email address: ${bad}`,);
    if (recipients.length > 100) throw new ValidationError('At most 100 extra recipients.',);
    let retention: number | null = null;
    if (n.retentionDays !== null && n.retentionDays !== undefined) retention = int(n.retentionDays, 1, 1_000_000, 'Retention (days)',);
    return {
        digest: {
            enabled: Boolean(dg.enabled,),
            frequency: dg.frequency,
            weekday: int(dg.weekday, 0, 6, 'Weekday',),
            monthDay: int(dg.monthDay, 1, 28, 'Day of month',),
            hour: int(dg.hour, 0, 23, 'Hour',),
            timezone: tz,
            forms: Boolean(dg.forms,),
            formIds,
            messages: Boolean(dg.messages,),
            notifications: Boolean(dg.notifications,),
            notificationTypes: types,
            maxItems: int(dg.maxItems, 10, 2000, 'Items per digest',),
            aiPool: pool || 'summaries',
            resummarize: Boolean(dg.resummarize,),
        },
        email: {
            enabled: Boolean(n.email.enabled,),
            recipients,
            recipientMode: n.email.recipientMode === 'override' ? 'override' : 'augment',
        },
        retentionDays: retention,
    };
}

export async function updateSettings(patch: NotificationDigestSettingsBody, ctx: AuditContext,): Promise<NotificationDigestSettings> {
    const cur = await getSettings();
    const next = normalizeSettings({
        digest: { ...cur.digest, ...(patch.digest ?? {}), },
        email: { ...cur.email, ...(patch.email ?? {}), },
        retentionDays: patch.retentionDays === undefined ? cur.retentionDays : patch.retentionDays,
    },);
    await settingsService.set(SETTINGS_KEY, next, ctx,);
    return next;
}

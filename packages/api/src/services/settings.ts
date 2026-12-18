/**
 * Settings service — the `site_settings` JSONB key/value store plus the
 * route-level orchestration that used to live in `routes/settings.ts`:
 * the public-settings projection, the per-key cached JSON getters/setters
 * (homepage hero, site header/footer, branding, appearance), and the
 * feature dependency planner + lazy-install migration applier.
 *
 *   const branding = await cms.settings.get<SiteBranding>('site_branding');
 *   await cms.settings.set('site_branding', updated, ctx);
 *
 * Reads are cached via the shared settings cache helpers; writes
 * invalidate that cache and log an audit row.
 *
 * Actor columns (`updated_by`) bind through `uuidOrNull()` so a write
 * authenticated by an API key (synthetic `api-key:<name>` actor) lands a
 * NULL FK rather than violating the users(id) reference.
 */
// Circular with siteAssets (it reads getPublicSettings); safe, both are only
// called at request time, never during module evaluation.
import type { PageTransitionSettings, SiteSettings, } from '@sitesurge/types';
import { getSystemPage, normalizePageTransition, } from '@sitesurge/types';
import { findSystemPageSlugs, } from '../repositories/pages.repo';
import { config, } from '../config';
import { query, } from '../db';
import { FEATURE_REGISTRY, FeatureKey, featureSettingKey, } from '../features/registry';
import { ValidationError, } from '../middleware/error';
import { uuidOrNull, } from '../utils/uuid';
import { logAudit, } from './audit';
import { cache, } from './cache';
import { stripeCredentials, } from './payment/credentials';
import { purgeSiteAssetsFromEdge, } from './siteAssets';
import type { AuditContext, } from './types';

/** Read a single settings row. Returns `null` when the key isn't
 *  present so callers can distinguish missing from "value is null". */
export async function get<T = unknown,>(key: string,): Promise<T | null> {
    const result = await query<{ value: T; }>(
        `SELECT value FROM site_settings WHERE key = $1`,
        [key,],
    );
    if (result.rows.length === 0) return null;
    return result.rows[0].value;
}

/** Server-side feature check. Reads the `<key>_enabled` row; when the
 *  row is absent, falls back to the registry-declared default. Used by
 *  the `requireFeature` route guard. */
export async function isFeatureEnabledServer(key: FeatureKey,): Promise<boolean> {
    const row = await get<unknown>(featureSettingKey(key,),);
    if (row === null) return FEATURE_REGISTRY[key].defaultEnabled;
    return row === true || row === 'true';
}

/**
 * Every feature key that is currently on.
 *
 * Resolved through `isFeatureEnabledServer` so an absent row falls back to the
 * registry default, exactly as a single check would — a second reading of
 * "is it enabled" is how boot-time wiring drifts from route-time guards.
 */
export async function enabledFeatureKeys(): Promise<FeatureKey[]> {
    const keys = Object.keys(FEATURE_REGISTRY,) as FeatureKey[];
    const flags = await Promise.all(keys.map((k,) => isFeatureEnabledServer(k,)),);
    return keys.filter((_, i,) => flags[i]);
}

/** List every settings row. Useful for boot-time hydration of admin
 *  panels that surface multiple keys at once. */
export async function list(): Promise<Array<{ key: string; value: unknown; }>> {
    const result = await query<{ key: string; value: unknown; }>(
        `SELECT key, value FROM site_settings ORDER BY key ASC`,
    );
    return result.rows;
}

/** Upsert a settings row. Audit-logs the write and invalidates the
 *  shared settings cache so the next public read reloads. */
export async function set<T,>(
    key: string,
    value: T,
    ctx: AuditContext,
): Promise<T> {
    await query(
        `INSERT INTO site_settings (key, value, updated_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET
           value = EXCLUDED.value,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
        [key, JSON.stringify(value,), uuidOrNull(ctx.userId,),],
    );

    // invalidateSettingsCache() runs delPattern('settings:*'), which already
    // busts the per-key `settings:<key>` entry — no separate del needed. If
    // that call is ever removed from this path, restore an explicit per-key
    // bust here.
    await cache.invalidateSettingsCache();

    await logAudit({
        userId: ctx.userId,
        action: 'update',
        entityType: 'settings',
        entityId: key,
        newValues: typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : { value, },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);

    return value;
}

/** Drop a settings row. Returns `true` when something was removed,
 *  `false` when the key didn't exist. */
export async function remove(key: string, ctx: AuditContext,): Promise<boolean> {
    const result = await query(
        `DELETE FROM site_settings WHERE key = $1 RETURNING key`,
        [key,],
    );
    if (result.rows.length === 0) return false;

    // invalidateSettingsCache() (delPattern 'settings:*') already busts the
    // per-key `settings:<key>` entry.
    await cache.invalidateSettingsCache();

    await logAudit({
        userId: ctx.userId,
        action: 'delete',
        entityType: 'settings',
        entityId: key,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);

    return true;
}

// ─── Public settings projection ───────────────────────────────────────

/**
 * Compute the public `features` object.
 *
 * Two kinds of flags:
 *   - **Provider flags** (e.g. patreon) — gated on BOTH an admin
 *     opt-in (`<feature>_enabled` in site_settings) AND a runtime
 *     condition (a connected provider row). Default OFF.
 *   - **Module flags** (posts / campaigns / forms / messages) — gated
 *     only on the admin toggle. Default ON. These hide / show the
 *     corresponding admin sidebar link and public routes.
 *
 * Adding a new feature is a one-place change here + a default in the
 * seeder. The frontend reads `features.<x>.enabled` verbatim.
 */
export async function computePublicFeatures(
    settings: Record<string, unknown>,
): Promise<import('@sitesurge/types').SiteFeatures> {
    /**
     * Is a feature on?
     *
     * The default for a missing row comes from `FEATURE_REGISTRY[key].defaultEnabled`
     * — NOT from a per-feature rule written out here.
     *
     * This used to be two hand-maintained lists: legacy modules read
     * `!== false` (default ON, so an install predating the feature system
     * doesn't suddenly hide its content) and opt-in features read `=== true`.
     * The lists drifted. `wiki` was given the default-ON rule despite a
     * registry default of `false`, so a site that had never installed it
     * reported the feature as enabled. Worse, the toggle then looked broken:
     * the write path reads its "current" state from the SAME registry default,
     * saw `false`, and treated "turn it off" as a no-op — no row written,
     * projection still says on, nothing appears to happen. Uninstalling had
     * the same shape, since it deletes a row that was never there.
     *
     * Deriving from the registry keeps the two in step by construction.
     */
    const featureOn = (key: FeatureKey,): boolean => {
        const row = settings[featureSettingKey(key,)];
        if (row === undefined || row === null) return FEATURE_REGISTRY[key].defaultEnabled;
        // Rows have been written as a bare boolean and, historically, as
        // `{ value: true }`; accept both rather than silently reading an old
        // row as `false`.
        return row === true ||
            row === 'true' ||
            (typeof row === 'object' && (row as { value?: unknown; }).value === true);
    };

    const patreonAdminEnabled = settings.patreon_enabled === true;
    let patreonConnected = false;
    if (patreonAdminEnabled) {
        try {
            const r = await query<{ exists: boolean; }>(
                `SELECT EXISTS(
                    SELECT 1 FROM social_connections
                    WHERE provider = 'patreon' AND is_connected = true AND is_enabled = true
                ) AS exists`,
            );
            patreonConnected = Boolean(r.rows[0]?.exists,);
        } catch {
            // social_connections may not exist yet on a freshly-installed
            // instance whose migrations haven't reached 010 — treat as off.
            patreonConnected = false;
        }
    }

    return {
        // Patreon carries an extra runtime condition: the admin flag alone is
        // not enough, a connection has to actually exist.
        patreon: { enabled: patreonAdminEnabled && patreonConnected, },
        posts: { enabled: featureOn('posts',), },
        wiki: { enabled: featureOn('wiki',), },
        video: { enabled: featureOn('video',), },
        campaigns: { enabled: featureOn('campaigns',), },
        forms: { enabled: featureOn('forms',), },
        messages: { enabled: featureOn('messages',), },
        social: { enabled: featureOn('social',), },
        users: { enabled: featureOn('users',), },
        mailing_lists: { enabled: featureOn('mailing_lists',), },
        shop: { enabled: featureOn('shop',), },
        plugins: { enabled: featureOn('plugins',), },
        contacts: { enabled: featureOn('contacts',), },
        events: { enabled: featureOn('events',), },
        discussions: { enabled: featureOn('discussions',), },
        comments: { enabled: featureOn('comments',), },
        forum: { enabled: featureOn('forum',), },
        gallery: { enabled: featureOn('gallery',), },
        affiliates: { enabled: featureOn('affiliates',), },
    };
}

/**
 * Public settings projection (cached 600s). PUBLIC-SHAPED ONLY: this
 * reads every site_settings row but emits a fixed, curated subset
 * (`SiteSettings`) — no admin-only keys, no updated_by/audit data, no
 * per-role branching. There is no admin bypass, so the single cache
 * entry is safe to serve to everyone (anonymous, member, admin, key).
 */
/**
 * Subscription-required mode, for the SPA's route wall: the switch + the
 * paths of pages marked "Open without a subscription". Read from the rows
 * already loaded (no extra settings query); the page list is one small query.
 */
async function publicMembershipPolicy(settings: Record<string, unknown>,): Promise<NonNullable<SiteSettings['membership']>> {
    const users = (settings[USERS_SETTINGS.key] ?? {}) as { requireSubscription?: boolean; };
    if (users.requireSubscription !== true) return { required: false, openPaths: [], };
    const r = await query<{ slug: string; system_page: string | null; }>(
        `SELECT slug, system_page FROM pages WHERE open_access = true AND status = 'published'`,
    ).catch(() => ({ rows: [] as { slug: string; system_page: string | null; }[], }));
    // A page standing in for a system page is served at that route as well.
    return {
        required: true,
        openPaths: r.rows.flatMap((p,) => {
            const sys = getSystemPage(p.system_page,);
            return sys ? [sys.path, `/${p.slug}`,] : [`/${p.slug}`,];
        },),
    };
}

export async function getPublicSettings(): Promise<SiteSettings> {
    const cacheKey = cache.CACHE_KEYS.settingsPublic;

    const cached = await cache.get<SiteSettings>(cacheKey,);
    if (cached) return cached;

    const result = await query(`SELECT key, value FROM site_settings`,);

    const settings: Record<string, unknown> = {};
    for (const row of result.rows) {
        settings[row.key] = row.value;
    }

    // Compute feature flags. Each flag is the AND of an admin setting
    // and the runtime conditions required for the feature to actually
    // work. The frontend reads `features.<x>.enabled` verbatim and never
    // recomputes.
    const features = await computePublicFeatures(settings,);

    const tagline = (settings.site_tagline as string | undefined)?.trim();

    // Logo and favicon live inside the `site_branding` row, not as
    // top-level keys — that's where Settings → Site Branding writes
    // them. Pull the URL out so the public consumer sees a plain string.
    // The legacy top-level `logo` / `favicon` keys are kept as a fallback
    // for older installs that wrote there directly.
    const branding = (settings.site_branding as
        | { logo?: { url?: string; mediaId?: string; }; favicon?: { url?: string; mediaId?: string; }; }
        | undefined) || {};
    const logoUrl = branding.logo?.url || (settings.logo as string | undefined);
    const faviconUrl = branding.favicon?.url || (settings.favicon as string | undefined);

    const publicSettings: SiteSettings = {
        siteName: (settings.site_name as string) || 'RW',
        siteTagline: tagline || undefined,
        siteDescription: (settings.site_description as string) || '',
        logo: logoUrl,
        favicon: faviconUrl,
        socialLinks: (settings.social_links as Record<string, string>) || {},
        contactEmail: (settings.contact_email as string) || '',
        analytics: settings.analytics as SiteSettings['analytics'],
        theme: settings.theme as SiteSettings['theme'],
        appearance: settings.site_appearance as SiteSettings['appearance'],
        // Authoring defaults (timezone/currency). Public because the admin
        // forms that consume them load through the same projection.
        defaults: (settings.defaults as SiteSettings['defaults']) || {},
        // Editable SEO copy. PUBLIC because the SPA has to compose the same
        // <title> the SSR head already emitted — the client's title overwrites
        // the server's in the rendered DOM, so without these the homepage
        // reverted to the literal word "Home" and discarded whatever the
        // operator wrote in Settings → SEO.
        seo: (settings.seo as SiteSettings['seo']) || {},
        features,
        membership: await publicMembershipPolicy(settings,),
        // "Use as page" assignments (key → slug) so each built-in route knows
        // whether a CMS page replaces it, with no extra request per navigation.
        systemPages: await findSystemPageSlugs().catch(() => ({})),
    };

    // Include Shopify config if configured (storefront tokens are public)
    if (config.shopify.storeDomain && config.shopify.storefrontAccessToken) {
        (publicSettings as any).shopifyDomain = config.shopify.storeDomain;
        (publicSettings as any).shopifyStorefrontToken = config.shopify.storefrontAccessToken;
    }

    // Stripe publishable key (public by design) so donation / subscription forms
    // can load Stripe Elements from the admin-set key without a build-time env.
    const stripePublishable = stripeCredentials().publishableKey;
    if (stripePublishable) {
        publicSettings.stripePublishableKey = stripePublishable;
    }

    await cache.set(cacheKey, publicSettings, 600,);

    return publicSettings;
}

// ─── Admin: full settings map ─────────────────────────────────────────

export interface AdminSettingRow {
    value: unknown;
    updatedAt: Date;
    updatedBy?: string;
}

/** Every settings row with its updated_at / display-name of the last
 *  editor — the admin Settings panel hydrates from this. */
export async function getAllSettings(): Promise<Record<string, AdminSettingRow>> {
    const result = await query(
        `SELECT s.key, s.value, s.updated_at, u.display_name as updated_by_name
         FROM site_settings s
         LEFT JOIN users u ON s.updated_by = u.id`,
    );

    const settings: Record<string, AdminSettingRow> = {};
    for (const row of result.rows) {
        settings[row.key] = {
            // Rows whose credentials are managed by their own masked endpoint
            // must not leak through this generic dump.
            value: REDACT_IN_DUMP.has(row.key,) ? redactSecrets(row.value,) : row.value,
            updatedAt: row.updated_at,
            updatedBy: row.updated_by_name,
        };
    }
    return settings;
}

// ─── Admin: settings update (incl. feature cascade) ───────────────────

export { UninstallError, uninstallFeature, } from './featureUninstall';

// Feature dependency-cascade orchestration lives in ./features/cascade.
// Re-exported here so existing importers keep resolving unchanged:
//   - routes/settings.ts        → settings.updateSettings
//   - middleware/error.ts       → import { FeatureCascadeError } from '../services/settings'
//   - sdk barrel (cms.settings) → export * from '../services/settings'
export { FeatureCascadeError, updateSettings, } from './features/cascade';
export type { UpdateSettingsInput, } from './features/cascade';

// ─── Per-key cached JSON settings ─────────────────────────────────────
// Homepage hero, site header/footer, branding, appearance: each is one
// JSONB row read on every page load, so each gets its own `settings:<x>`
// cache key (600s) and a typed default for fresh installs.

interface KeyedSetting {
    /** site_settings.key */
    key: string;
    /** settings:<cacheKey> */
    cacheKey: string;
    /** entityId for audit logs */
    entityId: string;
    /** value returned when the row is absent */
    fallback: unknown;
}

const HOMEPAGE_HERO: KeyedSetting = {
    key: 'homepage_hero',
    cacheKey: 'settings:homepage_hero',
    entityId: 'homepage_hero',
    fallback: {
        items: [],
        options: {
            autoScroll: false,
            autoScrollInterval: 3000,
            repeat: true,
            customHeight: false,
            height: '50vh',
        },
    },
};

const SITE_HEADER: KeyedSetting = {
    key: 'site_header',
    cacheKey: 'settings:site_header',
    entityId: 'site_header',
    fallback: { items: [], backgroundColor: undefined, padding: undefined, margin: undefined, },
};

const SITE_FOOTER: KeyedSetting = {
    key: 'site_footer',
    cacheKey: 'settings:site_footer',
    entityId: 'site_footer',
    // Footer disabled by default; the renderer treats `enabled: false` as
    // "render nothing", so a brand-new install shows no footer until the
    // admin opts in.
    fallback: { enabled: false, rows: [], },
};

const SITE_BRANDING: KeyedSetting = {
    key: 'site_branding',
    cacheKey: 'settings:site_branding',
    entityId: 'site_branding',
    fallback: { logo: { mediaId: undefined, url: undefined, }, favicon: { mediaId: undefined, url: undefined, }, },
};

const SITE_APPEARANCE: KeyedSetting = {
    key: 'site_appearance',
    cacheKey: 'settings:site_appearance',
    entityId: 'site_appearance',
    // Ship a default "Mobile" breakpoint (≤768px) so the responsive-breakpoint
    // feature is usable out of the box on a fresh install (no site_appearance
    // row). Existing installs are backfilled by migration 080.
    fallback: {
        backgroundColor: '#ffffff',
        fontSize: 16,
        gutterWidth: '',
        breakpoints: [{ id: 'mobile', name: 'Mobile', maxWidth: '768', },],
    },
};

const USERS_SETTINGS: KeyedSetting = {
    key: 'users_settings',
    cacheKey: 'settings:users_settings',
    entityId: 'users_settings',
    // Verification ON by default; empty verification email → the backend
    // renders a built-in styled default body with the verification link.
    fallback: {
        requireEmailVerification: true,
        verificationEmail: { subject: '', blocks: [], },
        // ON by default: an operator running the CRM wants their members in it,
        // and the intake dedupes, so this cannot create duplicates. Inert while
        // the contacts feature is off.
        autoAddContacts: true,
        autoSubscribe: false,
        autoSubscribeListId: null,
    },
};

/**
 * Media storage. Empty is the right fallback — an unconfigured install keeps
 * whatever the environment says, which is how every existing deployment works.
 */
const POSTS_SETTINGS: KeyedSetting = {
    key: 'posts_settings',
    cacheKey: 'settings:posts_settings',
    entityId: 'posts_settings',
    fallback: {},
};

const VIDEO_SETTINGS: KeyedSetting = {
    key: 'video_settings',
    cacheKey: 'settings:video_settings',
    entityId: 'video_settings',
    fallback: {},
};

const MEDIA_STORAGE: KeyedSetting = {
    key: 'media_storage',
    cacheKey: 'settings:media_storage',
    entityId: 'media_storage',
    fallback: {},
};

/**
 * Backup destination. Empty is the right fallback — an unconfigured install
 * keeps the previous behaviour (download through the admin, nothing stored).
 */
const BACKUP_SETTINGS: KeyedSetting = {
    key: 'backup_settings',
    cacheKey: 'settings:backup_settings',
    entityId: 'backup_settings',
    fallback: {},
};

/**
 * Mailing-list sender defaults. Empty is the right fallback — an unconfigured
 * install keeps the previous behaviour (site name + MAIL_LIST_FROM).
 */
const MAILING_LISTS_SETTINGS: KeyedSetting = {
    key: 'mailing_lists_settings',
    cacheKey: 'settings:mailing_lists_settings',
    entityId: 'mailing_lists_settings',
    fallback: {},
};

/**
 * Per-purpose email overrides. An EMPTY object is the right fallback: every
 * purpose already carries its own `defaultEnabled` + default body in the
 * registry, so "not configured" must mean "behave as shipped", not "off".
 */
const MAIL_PURPOSES_KEY: KeyedSetting = {
    key: 'mail_purposes',
    cacheKey: 'settings:mail_purposes',
    entityId: 'mail_purposes',
    fallback: {},
};

/** Read one keyed JSON setting (cached 600s), with a typed fallback. */
async function getKeyed(def: KeyedSetting,): Promise<unknown> {
    const cached = await cache.get(def.cacheKey,);
    if (cached) return cached;

    const result = await query(
        `SELECT value FROM site_settings WHERE key = $1`,
        [def.key,],
    );
    const data = result.rows.length > 0 ? result.rows[0].value : def.fallback;
    await cache.set(def.cacheKey, data, 600,);
    return data;
}

/** Upsert one keyed JSON setting; busts its cache + the global settings
 *  cache and audit-logs. */
/**
 * Field names whose VALUE must never reach the audit log.
 *
 * The audit log records who changed what. For a credential, "what" is the fact
 * that it changed — the value itself turns a change record into a second copy
 * of the secret, in a table that is read by anyone with database access and is
 * included in every backup. `services/payment/credentials.ts` already logs
 * `'set' | 'cleared' | 'unchanged'` for exactly this reason; the keyed-settings
 * path did not, so writing an S3 backup destination put its secret access key
 * into `audit_log.new_values` in plaintext.
 */
const SECRET_FIELD = /secret|password|token|credential|privatekey|apikey/i;

/** Keyed rows holding provider credentials (served masked by their own route). */
const REDACT_IN_DUMP = new Set(['posts_settings',],);

/** Replace secret-looking leaf values with a marker, recursively. */
function redactSecrets(value: unknown,): unknown {
    if (Array.isArray(value,)) return value.map(redactSecrets,);
    if (!value || typeof value !== 'object') return value;
    const out: Record<string, unknown> = {};
    for (const [k, v,] of Object.entries(value as Record<string, unknown>,)) {
        if (SECRET_FIELD.test(k,)) {
            // The CHANGE is the audit-worthy fact, not the value.
            out[k] = typeof v === 'string' && v ? '[redacted]' : '[empty]';
        } else {
            out[k] = redactSecrets(v,);
        }
    }
    return out;
}

async function setKeyed(def: KeyedSetting, value: unknown, ctx: AuditContext,): Promise<unknown> {
    await query(
        `INSERT INTO site_settings (key, value, updated_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = $2, updated_by = $3, updated_at = NOW()`,
        [def.key, JSON.stringify(value,), uuidOrNull(ctx.userId,),],
    );

    // def.cacheKey is a `settings:site_*` entry inside the settings:*
    // namespace, so invalidateSettingsCache() (delPattern 'settings:*')
    // already busts it — no separate per-key del needed.
    await cache.invalidateSettingsCache();

    await logAudit({
        userId: ctx.userId,
        action: 'update',
        entityType: 'settings',
        entityId: def.entityId,
        newValues: redactSecrets(value,) as Record<string, unknown>,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);

    return value;
}

export const getHomepageHero = () => getKeyed(HOMEPAGE_HERO,);
export const setHomepageHero = (value: unknown, ctx: AuditContext,) => setKeyed(HOMEPAGE_HERO, value, ctx,);
export const getSiteHeader = () => getKeyed(SITE_HEADER,);
export const setSiteHeader = (value: unknown, ctx: AuditContext,) => setKeyed(SITE_HEADER, value, ctx,);
export const getSiteFooter = () => getKeyed(SITE_FOOTER,);
export const setSiteFooter = (value: unknown, ctx: AuditContext,) => setKeyed(SITE_FOOTER, value, ctx,);
export const getSiteBranding = () => getKeyed(SITE_BRANDING,);
/** Also refreshes `/logo.png` + `/favicon.ico` — see services/siteAssets. */
export async function setSiteBranding(value: unknown, ctx: AuditContext,): Promise<unknown> {
    const saved = await setKeyed(SITE_BRANDING, value, ctx,);
    // Fire-and-forget: a failed purge must never fail the save.
    void purgeSiteAssetsFromEdge();
    return saved;
}
export const getAppearance = () => getKeyed(SITE_APPEARANCE,);
/** Appearance is stored as sent, except the page transition, which is
 *  normalized (clamped numbers, known enums, a safe easing) — its values are
 *  written into a stylesheet on every public page. */
export const setAppearance = (value: unknown, ctx: AuditContext,) => {
    if (value && typeof value === 'object' && 'pageTransition' in value) {
        const v = value as Record<string, unknown>;
        value = v.pageTransition == null
            ? v
            : { ...v, pageTransition: normalizePageTransition(v.pageTransition as PageTransitionSettings,), };
    }
    return setKeyed(SITE_APPEARANCE, value, ctx,);
};

/** Users-feature settings (email-verification requirement + verification
 *  email). Typed getter — read by the register/login flows and the Users
 *  settings page. Falls back to `{ requireEmailVerification: true, … }`. */
export async function getUsersSettings(): Promise<import('@sitesurge/types').UsersSettings> {
    const raw = await getKeyed(USERS_SETTINGS,) as Partial<import('@sitesurge/types').UsersSettings> | null;
    return {
        requireEmailVerification: raw?.requireEmailVerification !== false,
        verificationEmail: {
            subject: raw?.verificationEmail?.subject ?? '',
            blocks: raw?.verificationEmail?.blocks ?? [],
        },
        autoAddContacts: raw?.autoAddContacts !== false,
        autoSubscribe: raw?.autoSubscribe === true,
        autoSubscribeListId: raw?.autoSubscribeListId ?? null,
        requireSubscription: raw?.requireSubscription === true,
        minimumTierId: raw?.minimumTierId ?? null,
        accessRoles: Array.isArray(raw?.accessRoles,) ? raw!.accessRoles!.filter((r,) => typeof r === 'string',) : [],
    };
}
export const setUsersSettings = (value: unknown, ctx: AuditContext,) => setKeyed(USERS_SETTINGS, value, ctx,);

/**
 * Mailing-list sender defaults (From name / From email / Reply-to).
 *
 * Read by the send worker as the fallback beneath a job's own values, and by
 * the admin forms as placeholder text — so what the form suggests and what
 * actually goes out are the same thing.
 *
 * Every field is optional: an unconfigured install behaves exactly as before.
 */
export async function getMailingListsSettings(): Promise<import('@sitesurge/types').MailingListsSettings> {
    const raw = await getKeyed(MAILING_LISTS_SETTINGS,) as
        | Partial<import('@sitesurge/types').MailingListsSettings>
        | null;
    const clean = (v: string | undefined,) => {
        const t = (v ?? '').trim();
        return t.length > 0 ? t : undefined;
    };
    return {
        defaultFromName: clean(raw?.defaultFromName,),
        defaultFromEmail: clean(raw?.defaultFromEmail,),
        defaultReplyTo: clean(raw?.defaultReplyTo,),
        // ON unless the operator turned it off.
        signupNotifyEnabled: raw?.signupNotifyEnabled !== false,
        signupNotifyTemplateId: clean(raw?.signupNotifyTemplateId ?? undefined,) ?? null,
    };
}
export const setMailingListsSettings = (value: unknown, ctx: AuditContext,) =>
    setKeyed(MAILING_LISTS_SETTINGS, value, ctx,);

/** Default local backup directory. NOT under /tmp: most systems clear /tmp on
 *  reboot, and a backup that vanishes on restart is not a backup. */
const DEFAULT_BACKUP_DIR = '/var/backups/sitesurge';

/**
 * Backup destination settings.
 *
 * ENVIRONMENT WINS over the stored row, for one specific reason: these
 * credentials are how you reach your backups, and they would otherwise live
 * ONLY inside the database those backups exist to recover. Losing the database
 * would lose the way to find its own backups. An operator who sets
 * `BACKUP_S3_*` in `.env` keeps a copy outside the blast radius.
 */
export async function getBackupSettings(): Promise<import('@sitesurge/types').BackupSettings> {
    const raw = await getKeyed(BACKUP_SETTINGS,) as Partial<import('@sitesurge/types').BackupSettings> | null;
    const env = process.env;

    const envBucket = env.BACKUP_S3_BUCKET;
    const destination = (env.BACKUP_DESTINATION as never) ??
        raw?.destination ??
        (envBucket ? 's3' : 'download');

    return {
        destination,
        local: {
            path: env.BACKUP_LOCAL_PATH || raw?.local?.path || DEFAULT_BACKUP_DIR,
        },
        s3: {
            endpoint: env.BACKUP_S3_ENDPOINT || raw?.s3?.endpoint || '',
            region: env.BACKUP_S3_REGION || raw?.s3?.region || 'auto',
            bucket: envBucket || raw?.s3?.bucket || '',
            prefix: env.BACKUP_S3_PREFIX || raw?.s3?.prefix || '',
            accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID || raw?.s3?.accessKeyId || '',
            secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY || raw?.s3?.secretAccessKey || '',
        },
        // Clamped to a year. 0 means keep everything, which is a deliberate
        // choice rather than "unset" — hence the ?? chain rather than `||`.
        retentionDays: Math.min(
            365,
            Math.max(0, Number(env.BACKUP_RETENTION_DAYS ?? raw?.retentionDays ?? 30,) || 0,),
        ),
        schedule: {
            // OFF by default: a schedule that silently started writing to an
            // unconfigured destination would be worse than no schedule.
            enabled: raw?.schedule?.enabled === true,
            frequency: raw?.schedule?.frequency ?? 'daily',
            // 02:00 local — low traffic, and a dump holds locks.
            timeOfDay: raw?.schedule?.timeOfDay || '02:00',
            timezone: raw?.schedule?.timezone || 'UTC',
        },
        nextRunAt: raw?.nextRunAt ?? null,
        lastRunAt: raw?.lastRunAt ?? null,
        lastStatus: raw?.lastStatus ?? null,
        lastError: raw?.lastError ?? null,
        lastLocation: raw?.lastLocation ?? null,
    };
}

export const setBackupSettings = (value: unknown, ctx: AuditContext,) => setKeyed(BACKUP_SETTINGS, value, ctx,);

/**
 * Media storage settings.
 *
 * ENVIRONMENT WINS, same as the backup destination: an existing deployment
 * configured through `.env` must not change behaviour the moment this feature
 * ships, and an operator may legitimately prefer to keep object-store
 * credentials out of the database.
 */
export async function getMediaStorageSettings(): Promise<import('@sitesurge/types').MediaStorageSettings> {
    const raw = await getKeyed(MEDIA_STORAGE,) as Partial<import('@sitesurge/types').MediaStorageSettings> | null;
    const env = process.env;

    return {
        provider: (env.STORAGE_PROVIDER as never) || raw?.provider || 'local',
        localDir: env.UPLOAD_DIR || raw?.localDir || '',
        s3: {
            endpoint: env.S3_ENDPOINT || raw?.s3?.endpoint || '',
            region: env.AWS_REGION || raw?.s3?.region || 'auto',
            bucket: env.S3_BUCKET || raw?.s3?.bucket || '',
            accessKeyId: env.AWS_ACCESS_KEY_ID || raw?.s3?.accessKeyId || '',
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY || raw?.s3?.secretAccessKey || '',
            cdnUrl: env.S3_CDN_URL || raw?.s3?.cdnUrl || '',
        },
    };
}

export const setMediaStorageSettings = (value: unknown, ctx: AuditContext,) => setKeyed(MEDIA_STORAGE, value, ctx,);

/** Raw `posts_settings` row — normalised + masked by services/postSettings. */
export const getPostsSettingsRaw = () => getKeyed(POSTS_SETTINGS,);
export const setPostsSettingsRaw = (value: unknown, ctx: AuditContext,) => setKeyed(POSTS_SETTINGS, value, ctx,);

/** Raw `video_settings` row. Defaults + env overrides are applied by
 *  `services/video/settings.ts` (`getVideoSettings`). */
export const getVideoSettingsRaw = () => getKeyed(VIDEO_SETTINGS,);
export const setVideoSettingsRaw = (value: unknown, ctx: AuditContext,) => setKeyed(VIDEO_SETTINGS, value, ctx,);

/** Per-purpose email overrides (`mail_purposes`): purpose key → { enabled,
 *  subject, blocks, autoSend }. An absent key means "registry defaults", so a
 *  fresh install sends every built-in email without any configuration. */
export const getMailPurposes = () => getKeyed(MAIL_PURPOSES_KEY,);
export const setMailPurposes = (value: unknown, ctx: AuditContext,) => setKeyed(MAIL_PURPOSES_KEY, value, ctx,);

// ─── Admin appearance (operator-only, not cached) ─────────────────────
// Color tokens applied to the admin chrome. Stored at
// site_settings.admin_appearance as one JSON blob so a partial admin
// save can't clobber unrelated rows. Admin-only — no public exposure,
// so no caching.

export async function getAdminAppearance(): Promise<unknown> {
    const result = await query(
        `SELECT value FROM site_settings WHERE key = 'admin_appearance'`,
    );
    return result.rows.length > 0 ? result.rows[0].value : {};
}

export async function setAdminAppearance(value: unknown, ctx: AuditContext,): Promise<unknown> {
    await query(
        `INSERT INTO site_settings (key, value, updated_by)
         VALUES ('admin_appearance', $1, $2)
         ON CONFLICT (key) DO UPDATE SET value = $1, updated_by = $2, updated_at = NOW()`,
        [JSON.stringify(value,), uuidOrNull(ctx.userId,),],
    );
    await cache.invalidateSettingsCache();

    await logAudit({
        userId: ctx.userId,
        action: 'update',
        entityType: 'settings',
        entityId: 'admin_appearance',
        newValues: value as Record<string, unknown>,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);

    return value;
}

// ─── Single-key admin upsert / delete ─────────────────────────────────

/** PUT /:key — upsert an arbitrary settings row by key. */
export async function setRawKey(key: string, value: unknown, ctx: AuditContext,): Promise<{ message: string; }> {
    if (value === undefined) {
        throw new ValidationError('Value is required',);
    }

    await query(
        `INSERT INTO site_settings (key, value, updated_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET
           value = EXCLUDED.value,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
        [key, JSON.stringify(value,), uuidOrNull(ctx.userId,),],
    );

    await cache.invalidateSettingsCache();

    await logAudit({
        userId: ctx.userId,
        action: 'update',
        entityType: 'settings',
        entityId: key,
        newValues: { [key]: value, },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);

    return { message: 'Setting updated', };
}

/** DELETE /:key — drop an arbitrary settings row. */
export async function deleteRawKey(key: string,): Promise<{ message: string; }> {
    await query('DELETE FROM site_settings WHERE key = $1', [key,],);
    await cache.invalidateSettingsCache();
    return { message: 'Setting deleted', };
}

/** Exposed for tests only — the redaction is not part of the public surface. */
export const __testing = { redactSecrets, };

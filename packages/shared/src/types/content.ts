import type { PageTransitionSettings, } from '../utils/pageTransition';
export type ContentAccessLevel = 'public' | 'member' | 'patron';

export type PageStatus = 'draft' | 'published' | 'archived';

export interface Page {
    id: string;
    slug: string;
    title: string;
    /** Alignment of the auto-printed `<h1>` title (when showTitle). */
    titleAlignment?: 'left' | 'center' | 'right';
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    metaKeywords?: string[];
    ogImage?: string;
    status: PageStatus;
    /** Mirror of `systemPage === 'home'` (kept for older clients). */
    isHomepage: boolean;
    /** "Use as page": the built-in screen this page replaces (a `SYSTEM_PAGES` key), else null. */
    systemPage?: string | null;
    /** Save responses only: the page that held `systemPage` before and was set back to None. */
    systemPageReplaced?: { id: string; title: string; } | null;
    showInNav: boolean;
    navOrder: number;
    isPrivate: boolean;
    accessLevel?: ContentAccessLevel;
    /** Subscription-required mode: open to members without a subscription (Users → Settings). */
    openAccess?: boolean;
    blocks: Block[];
    /** When true (default), the public renderer prints the page title
     *  as an `<h1>` above the content blocks. When false, the title
     *  is suppressed and only the blocks render — useful when an
     *  operator wants their first content block (e.g. a hero) to be
     *  the visual headline instead. */
    showTitle: boolean;
    /** When true (default), the page renderer applies the site's Page Padding
     *  (top/bottom) to this page. Turn off to remove vertical padding. */
    applyPagePadding?: boolean;
    /** When true (default), the page renderer applies the site gutter
     *  (left/right padding) to this page. */
    applySiteGutter?: boolean;
    /** Which Site Header color style this page renders the header in:
     *  `default` (regular header bg/text) or `alt` (the alternate colors).
     *  Empty/undefined → `default`. */
    headerStyle?: 'default' | 'alt';
    /** Header position for this page: `static` (in flow) or `float` (overlays
     *  content). Empty/undefined → inherit the site's `headerPosition`. */
    headerPosition?: 'static' | 'float';
    /** Page background. A literal hex or a `swatch:<id>` reference; empty /
     *  undefined inherits the site background from Appearance → Colors. */
    backgroundColor?: string | null;
    /** CSS overrides rendered after the page's own styles. */
    customCss?: string | null;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date;
}

export type BlockType =
    /** Legacy name of `events` (never stored — read as an alias). */
    | 'event'
    /** A list of events (grid / row / column of event cards). */
    | 'events'
    /** In-page forum / live discussion widget (list of threads or one thread, posting, replies). */
    | 'forum'
    | 'rich_text'
    | 'text'
    | 'post'
    | 'post_list'
    | 'form'
    | 'image'
    | 'video'
    | 'gallery'
    | 'social'
    | 'campaign'
    | 'hero'
    | 'html'
    | 'document'
    | 'url_link'
    | 'carousel'
    | 'spacer'
    | 'group'
    | 'group_item'
    | 'entity'
    /** References a reusable block template (a Component) and renders its
     *  subtree in place. A REFERENCE, not a copy: editing the component updates
     *  every block using it. */
    | 'template';

export interface Block {
    id: string;
    pageId: string;
    /** Parent block id; null for top-level blocks. Children of a group/group_item
     *  reference the parent via this field. */
    parentBlockId: string | null;
    type: BlockType;
    title?: string;
    content?: string;
    settings: BlockSettings;
    order: number;
    isVisible: boolean;
    /** Per-block style. Either a hydrated style-template object, a
     *  `{ id }` reference (the unhydrated form), or a bag of inline
     *  CSS-token overrides (`backgroundColor`, `padding`, etc.) the
     *  renderer applies directly. `null` means "explicitly cleared";
     *  `undefined` means "inherit from site defaults". */
    style?: Record<string, unknown> | null;
    createdAt: Date;
    updatedAt: Date;
    /** In-memory tree assembly. Populated by `buildBlockTree()`; not stored. */
    children?: Block[];
}

export interface BlockSettings {
    postId?: string;
    formId?: string;
    campaignId?: string;
    socialPlatform?: SocialPlatform;
    socialPostIds?: string[];
    mediaIds?: string[];
    layout?: 'full' | 'contained' | 'wide';
    backgroundColor?: string;
    textColor?: string;
    padding?: string;
    customClasses?: string;
    /** Payload for an `entity` block (template + data binding). Present only
     *  on blocks of type `entity`; see `@sitesurge/types` EntityBlockSettings. */
    entity?: import('../entities/entityBlock').EntityBlockSettings;
    /** Video / Gallery block: corner radius of the video / each item. Empty = the site radius (Appearance → Border Radius); `0` = square. Resolve with `itemRadiusCss`. */
    itemRadius?: string;
    [key: string]: unknown;
}

/** `pending_review` = a contributor's post waiting for a reviewer (approval-mode `posts:publish`). */
export type PostStatus = 'draft' | 'published' | 'archived' | 'pending_review';

export interface Post {
    id: string;
    /** Contributor review: when it was submitted, and the reviewer's note when returned/approved. */
    submittedAt?: string | null;
    reviewedAt?: string | null;
    reviewNote?: string | null;
    slug: string;
    title: string;
    excerpt?: string;
    content: string;
    featuredImage?: string;
    /** The media item behind `featuredImage` (title, description, credits…). */
    featuredMedia?: MediaRef | null;
    author: string;
    authorId: string;
    status: PostStatus;
    isPrivate: boolean;
    tags: string[];
    categories: string[];
    metaTitle?: string;
    metaDescription?: string;
    publishedAt?: Date;
    publishAt?: string | null;
    /** When true (default), the post renderer applies the site's Post Padding
     *  (primarily top/bottom) to this post. */
    applyPostPadding?: boolean;
    /** When true (default), the post renderer applies the site gutter
     *  (left/right padding) to this post. */
    applySiteGutter?: boolean;
    /** Which Site Header color style this post renders the header in:
     *  `default` | `alt`. Empty/undefined → inherit the site's
     *  `defaultPostHeaderStyle`. */
    headerStyle?: 'default' | 'alt';
    /** Header position for this post: `static` | `float`. Empty/undefined →
     *  inherit the site's `headerPosition`. */
    headerPosition?: 'static' | 'float';
    /** Page background. A literal hex or a `swatch:<id>` reference; empty /
     *  undefined inherits the site background from Appearance → Colors. */
    backgroundColor?: string | null;
    /** CSS overrides rendered after the page's own styles. */
    customCss?: string | null;
    /** How the banner/featured image + title/meta header renders on the post
     *  page: `standalone` (default — image below the title), `hero` (full-width
     *  image with the title/meta overlaid), `hero-full` (like hero but the
     *  banner background spans the ENTIRE page width edge-to-edge while the
     *  title/meta stay in the centered content column), or `thumbnail` (small
     *  image beside the title/meta). Only meaningful when `featuredImage` is
     *  set. */
    bannerLayout?: 'hero' | 'hero-full' | 'standalone' | 'thumbnail';
    /** Vertical anchor of the banner image (background-position / object-position):
     *  `start` (top), `center` (default), or `end` (bottom). */
    bannerImagePosition?: 'start' | 'center' | 'end' | 'custom';
    /** CSS background-position used when `bannerImagePosition` is `custom`. */
    bannerImagePositionCustom?: string | null;
    /** Banner height for every image layout (any CSS height); empty = layout default. */
    bannerHeight?: string | null;
    /** Show "Captured by <credits>" in the header meta row when the banner media has credits. */
    showPhotoCredits?: boolean;
    /** Subscription tier (subscription_plans.id) required to read the post; null = public. */
    requiredTierId?: string | null;
    /** Gated + viewer lacks the tier → left out of listings and 404s. */
    gateHidden?: boolean;
    /** Gated + not hidden → show a sample of the content to non-subscribers. */
    gateShowSample?: boolean;
    /** Share of the article text shown as the sample (1–100, default 25). */
    gateSamplePercent?: number;
    /** How THIS viewer sees the post (set on every public read). */
    gate?: PostGate;
    /** Post type key (`article` default) — see `listPostTypes()`. */
    postType?: string;
    /** Per-type options (e.g. `LivePostSettings` for `live`). */
    typeSettings?: Record<string, unknown> | null;
    /** Live shows: when the stream started / ended (ended = no live room). */
    liveStartedAt?: Date | string | null;
    liveEndedAt?: Date | string | null;
    createdAt: Date;
    updatedAt: Date;
}

/** The tier a gated post requires, as shown to readers. */
export interface PostGateTier {
    id: string;
    name: string;
    slug: string | null;
}

/**
 * A post's visibility for the CURRENT viewer:
 *   public  — no tier required
 *   premium — a tier is required and the viewer has it (or is staff)
 *   locked  — a tier is required and the viewer lacks it; the body is either
 *             a sample (`sample: true`, only the sample blocks are sent) or
 *             absent — never the full content
 */
export interface PostGate {
    state: 'public' | 'premium' | 'locked';
    requiredTier: PostGateTier | null;
    /** Locked viewers get a sample of the content. */
    sample: boolean;
}

export type SocialPlatform =
    | 'patreon'
    | 'youtube'
    | 'instagram'
    | 'facebook'
    | 'twitter'
    | 'tiktok'
    | 'rumble';

export interface SocialPost {
    id: string;
    platform: SocialPlatform;
    externalId: string;
    content?: string;
    mediaUrl?: string;
    thumbnailUrl?: string;
    authorName?: string;
    authorAvatar?: string;
    likes?: number;
    comments?: number;
    shares?: number;
    publishedAt: Date;
    fetchedAt: Date;
    rawData: Record<string, unknown>;
    /** How the row entered the cache. Defaults to 'sync' for provider pulls. */
    source?: 'sync' | 'manual' | 'posse';
    /** Canonical permalink (e.g. the X tweet URL) for re-hydrate / oEmbed. */
    postUrl?: string | null;
    /** Admin-hidden from the public feed without deleting. */
    isHidden?: boolean;
    /** Manual ordering within a platform's feed (lower = earlier). */
    sortOrder?: number;
    /** Content kind for providers that classify (YouTube, Rumble: short | live | video). */
    mediaKind?: 'short' | 'live' | 'video' | null;
    /**
     * Runtime in seconds, for providers that report one (YouTube).
     *
     * Null is the normal case, not an error: no other provider reports a
     * length, live broadcasts have none, and rows synced before the column
     * existed only fill in on their next sync. Render nothing when it is
     * absent — never a placeholder, since "0:00" reads as a real duration.
     */
    durationSeconds?: number | null;
    /** YouTube: `unlisted` when the video is unlisted (seen via "Sign in with Google"); `public` otherwise. */
    privacyStatus?: 'public' | 'unlisted' | null;
}

export interface Media {
    id: string;
    filename: string;
    originalName: string;
    mimeType: string;
    size: number;
    url: string;
    thumbnailUrl?: string;
    alt?: string;
    caption?: string;
    /** Photographer / source / licence line. */
    credits?: string | null;
    uploadedBy: string;
    createdAt: Date;
    updatedAt?: Date | null;
    /** Pixel size (probed for video). */
    width?: number | null;
    height?: number | null;
    durationMs?: number | null;
    /** `processing` while a video encodes; images are always `ready`. */
    status?: import('./video').MediaStatus;
    /** `private` videos play in full only for `media.private:view`. */
    accessLevel?: import('./video').MediaAccessLevel;
    /** Present on encoded videos (list + by-id, staff). */
    video?: import('./video').MediaVideoSummary | null;
}

/**
 * A media item as seen by content that USES it — a post banner, a campaign
 * image. `path` is the URL to render (the same value as `url`; `path` is the
 * name templates use: `{{post.featuredImage.path}}`). When the URL is not in
 * the media library (pasted from elsewhere) only `path`/`url` are set.
 */
export interface MediaRef {
    id: string | null;
    path: string;
    url: string;
    thumbnailUrl: string | null;
    title: string | null;
    /** The library's description (stored as `caption`). */
    description: string | null;
    credits: string | null;
    alt: string | null;
    mimeType: string | null;
}

export interface NavigationItem {
    id: string;
    label: string;
    slug: string;
    isExternal: boolean;
    url?: string;
    order: number;
    isVisible: boolean;
    requiresAuth: boolean;
}

export interface AppearanceSettings {
    /** What Tab inserts in the admin's code editors: '4' | '2' | 'tab'.
     *  One setting so a document is not half tabs and half spaces depending on
     *  which screen it was edited from. Defaults to four spaces. */
    codeTabWidth?: '4' | '2' | 'tab';
    // Colors
    backgroundColor?: string;
    textColor?: string;
    primaryColor?: string;
    /** Text color for buttons (on the primary background). Defaults to white. */
    buttonTextColor?: string;
    linkColor?: string;
    headingColor?: string;
    borderColor?: string;
    // Typography
    fontFamily?: string;
    headingFontFamily?: string;
    fontSize?: number;
    headingWeight?: string;
    lineHeight?: string;
    /**
     * Rich-text rhythm. Applied to h1–h6 / `<p>` inside `.rich-text` content
     * on the site AND inlined into email, so a block reads the same wherever
     * it renders. Empty = the shared default (`TYPOGRAPHY_DEFAULTS`).
     *
     * These are DEFAULTS: a block's own style panel, or an inline style on the
     * element, still wins.
     */
    headingLineHeight?: string;
    /** `margin` shorthand for h1–h6 in rich text. Any CSS value. */
    headingMargin?: string;
    paragraphLineHeight?: string;
    /** `margin` shorthand for `<p>` in rich text. Any CSS value. */
    paragraphMargin?: string;
    /** Base `font-size` for rich-text body copy. Default `1rem` (= Base Font
     *  Size), so enabling it changes nothing until an operator asks. */
    paragraphFontSize?: string;
    // Miscellaneous
    /**
     * Default `border-radius` for BUTTONS across the public site — header and
     * footer button items, the base `.btn`, and the auth forms (sign in,
     * register, forgot/reset password).
     *
     * Separate from `borderRadius`, which is the general surface radius for
     * cards, inputs and panels. Buttons are routinely a different shape from
     * the boxes around them (a pill button on square cards is a normal design),
     * and one value could not express both.
     *
     * Empty = fall back to `borderRadius`, then the built-in 6px.
     */
    buttonBorderRadius?: string;

    // Layout
    gutterWidth?: string;
    borderRadius?: string;
    maxContentWidth?: string;
    blockPadding?: string;
    /** Default vertical padding (top/bottom) applied to pages that opt in
     *  via their `applyPagePadding` flag. Empty/undefined → 0. Kept separate
     *  from the gutter so a page can take left/right gutter without vertical
     *  padding (or vice-versa). Exposed as `--site-page-padding`. */
    pagePadding?: string;
    /** Default padding applied to post pages that opt in via their
     *  `applyPostPadding` flag. Primarily vertical (the gutter overrides
     *  left/right). Empty/undefined → 0. Exposed as `--site-post-padding`. */
    postPadding?: string;
    /** Static height for a post page's Hero / Hero Full banner image. Any valid
     *  CSS length. Empty/undefined → no fixed height (the banner keeps its fluid
     *  min-height). Primarily used per-breakpoint (e.g. a shorter banner on
     *  mobile) to avoid layout shift and center the title. Exposed as
     *  `--site-post-header-banner-height`. */
    postHeaderBannerHeight?: string;
    /** Operator-defined responsive breakpoints. When non-empty, the Content
     *  Block editor exposes a breakpoint dropdown so each block (or block-style
     *  template) can carry per-breakpoint style overrides, rendered as scoped
     *  `@media` rules on the public site + admin preview. */
    breakpoints?: SiteBreakpoint[];
    /**
     * Animation between public pages (Settings → Appearance → Page Transitions).
     * Off unless `enabled`. Read through `normalizePageTransition()`; the CSS is
     * `pageTransitionCss()` (`utils/pageTransition.ts`).
     */
    pageTransition?: PageTransitionSettings;
}

/**
 * A named responsive breakpoint managed in Settings → Appearance. Any subset of
 * the four bounds may be set (open-ended ranges are allowed); width-first —
 * most breakpoints set only `maxWidth` and/or `minWidth`. Numeric-only strings
 * are treated as px (a unit may be included, e.g. `'48rem'`). The media query is
 * the AND of whichever bounds are present.
 */
export interface SiteBreakpoint {
    /** Stable id — the key under which blocks store this breakpoint's overrides. */
    id: string;
    /** Display label shown in the editor dropdown (e.g. "Mobile", "Tablet"). */
    name: string;
    minWidth?: string;
    maxWidth?: string;
    minHeight?: string;
    maxHeight?: string;
    /** Site-wide LAYOUT token overrides applied inside this breakpoint's media
     *  query (rendered on `.layout` in the global appearance stylesheet). Mirrors
     *  the "Default Layout" appearance fields; only set values override. */
    layout?: BreakpointLayout;
}

/** The subset of `AppearanceSettings` layout fields that a breakpoint can
 *  override site-wide (→ `--site-*` custom properties inside its media query). */
export interface BreakpointLayout {
    gutterWidth?: string;
    pagePadding?: string;
    postPadding?: string;
    borderRadius?: string;
    maxContentWidth?: string;
    blockPadding?: string;
    /** Static post Hero/Hero-Full banner height inside this breakpoint's media
     *  query (→ `--site-post-header-banner-height`). Empty → inherit default. */
    postHeaderBannerHeight?: string;
}

export interface SiteSettings {
    siteName: string;
    /**
     * Optional short tagline shown in the footer and other surfaces
     * below the site name. When empty/undefined, callers must hide the
     * rendering — never substitute a default.
     */
    siteTagline?: string;
    siteDescription: string;
    logo?: string;
    favicon?: string;
    socialLinks: Record<SocialPlatform, string>;
    contactEmail: string;
    analytics?: {
        googleAnalyticsId?: string;
        facebookPixelId?: string;
    };
    theme?: {
        primaryColor: string;
        secondaryColor: string;
        accentColor: string;
    };
    appearance?: AppearanceSettings;
    /**
     * Stripe publishable key (public by design). Resolved server-side from the
     * admin-configured key (Shop → Settings → Payments) with env fallback, so
     * donation / subscription forms load Stripe Elements at runtime without a
     * build-time env var. Absent when Stripe isn't configured.
     */
    stripePublishableKey?: string;
    /**
     * Server-computed feature flags. Each flag is the AND of an admin
     * toggle (in `site_settings`) and the runtime conditions required
     * for the feature to actually work (e.g. a connected provider).
     * The frontend only reads these — it does NOT recompute the
     * underlying conditions, so future provider additions only need to
     * touch the backend.
     */
    features?: SiteFeatures;
    /** Site-wide defaults set in Settings → General. Used to pre-fill authoring
     *  forms (e.g. a new event's timezone) rather than hard-coding a guess. */
    defaults?: SiteDefaults;
    /** Editable SEO copy (Settings → SEO). Public so the SPA composes the same
     *  `<title>` the SSR head emitted — see `utils/pageTitle`. */
    seo?: SiteSeoSettings;
    /** Subscription-required mode (Users → Settings). `openPaths` = pages a
     *  member without an active subscription may still open. */
    membership?: { required: boolean; openPaths: string[]; };
    /** "Use as page" assignments of PUBLISHED pages: system page key → page slug. */
    systemPages?: Record<string, string>;
}

/**
 * Operator-written titles for the two routes that have no CMS entity of their
 * own to carry a `metaTitle` — the site root and the post index.
 *
 * "Home" and "News" are terrible titles for the two most important URLs on a
 * site, and neither route has a page row to override them, so they live here.
 */
export interface SiteSeoSettings {
    /** `<title>` for `/`. Falls back to the site name. */
    homeTitle?: string;
    /** `<title>` for `/posts`. */
    postsTitle?: string;
    /** Brand alias for schema.org `alternateName` (e.g. "Surge Philly"). */
    alternateName?: string;
    /** Geographic focus for schema.org `areaServed`. */
    areaServed?: string;
}

/**
 * Each feature carries an `enabled` boolean computed server-side. UI
 * (sidebar nav, public page links, dashboard panel) reads these flags
 * verbatim — never recomputes.
 *
 * Module flags (posts / campaigns / forms / messages) default to
 * `true` on a fresh install — they're core CMS features the operator
 * can turn off if they don't want them in the sidebar. Provider flags
 * (patreon, etc.) default to `false` and require both an admin opt-in
 * AND a connected account before they flip on. The shape is the same
 * for both kinds so consumer code stays uniform.
 */
/** Operator-set defaults surfaced publicly so authoring UIs can pre-fill. */
export interface SiteDefaults {
    /** IANA zone, e.g. `America/New_York`. */
    timezone?: string;
    /** ISO 4217, e.g. `USD`. */
    currency?: string;
}

export interface SiteFeatures {
    patreon: { enabled: boolean; };
    posts: { enabled: boolean; };
    campaigns: { enabled: boolean; };
    forms: { enabled: boolean; };
    messages: { enabled: boolean; };
    /**
     * Social feed hub. When enabled, the admin sidebar exposes the Social
     * area (Posts capture, Compose/cross-post, provider Connections config).
     * Module flag, enabled by default.
     */
    social: { enabled: boolean; };
    /**
     * Custom user registration & login. When enabled, the public
     * login page shows its sign-in form expanded by default and a
     * register/join link, the public /join page accepts new
     * registrations, and the admin sidebar exposes the Users
     * management area. Admins can always sign in regardless — this
     * only gates user-facing registration UI.
     */
    wiki: { enabled: boolean; };
    users: { enabled: boolean; };
    /**
     * Mailing Lists feature module. When enabled, the admin sidebar
     * exposes the Mailing Lists area, the public subscribe endpoint
     * accepts new subscribers, and the SMTP provider abstraction
     * routes outbound transactional mail through the same pipeline
     * the mailing-list sends use. Requires `users`.
     */
    mailing_lists: { enabled: boolean; };
    /**
     * Shop ecommerce feature module. When enabled, the admin sidebar
     * exposes the Shop area (products, categories, collections, orders,
     * reviews, settings) and the public `/shop/*` storefront routes
     * activate. Requires `users`. Disabled by default.
     */
    shop: { enabled: boolean; };
    /**
     * Plugins system. When enabled, the admin sidebar exposes the Plugins
     * area (install / enable / configure external plugins) and the running
     * site loads enabled plugins' public widgets. Disabled by default.
     */
    plugins: { enabled: boolean; };
    /**
     * Contacts (CRM) feature module. When enabled, the admin sidebar exposes
     * a Contacts area (the `contact` entity's data table) under Users, the
     * public /profile page shows contact fields, and new registrations are
     * matched/linked against imported contacts by email. Requires `users`.
     * Disabled by default.
     */
    contacts: { enabled: boolean; };
    /**
     * Events & Calendar feature module. When enabled, the admin sidebar exposes
     * an Events area (calendar + event list), the public `/events` page and
     * event detail pages activate, and subscribers can receive email/desktop
     * notifications. Requires `users`. Disabled by default.
     */
    events: { enabled: boolean; };
    /**
     * Self-hosted video. When enabled, large videos upload straight to object
     * storage and encode to adaptive HLS (with a teaser + downloads); private
     * videos are AES-128 encrypted and play only for permitted viewers.
     * Disabled by default.
     */
    video: { enabled: boolean; };
    /** Hidden base feature: the shared engine behind Comments and the Forum. */
    discussions: { enabled: boolean; };
    /** Comments on posts and events (per item: Enable commenting). Requires `users`. */
    comments: { enabled: boolean; };
    /** A members' forum (/forum + admin Forum section). Requires `users`. */
    forum: { enabled: boolean; };
    gallery: { enabled: boolean; };
    /** Affiliate program (Shop Settings → Affiliate program). Requires `shop`. */
    affiliates: { enabled: boolean; };
}

/** The keys that correspond to a `<x>_enabled` row in `site_settings`. */
export type SiteFeatureKey = keyof SiteFeatures;

// ─── Site Header / Footer item ───

/**
 * A single piece of content inside the header bar or a footer column.
 * The same shape powers both surfaces so the field-level editing UI
 * can be reused (the field set — image / text / link / button / spacer
 * — is the same regardless of where the item lives).
 */
export type SiteLayoutItemType =
    | 'image'
    | 'image_link'
    | 'text'
    | 'text_link'
    | 'button'
    | 'menu'
    | 'gap'
    | 'flex_spacer'
    | 'group';

export interface SiteLayoutItem {
    id: string;
    type: SiteLayoutItemType;
    text?: string;
    url?: string;
    /** External image URL override for image / image_link items. Takes
     *  precedence over a selected media image (`mediaUrl`) when non-empty; clear
     *  it to fall back to the media library selection. */
    imageUrl?: string;
    /** URL of the selected media-library asset (set when picking from the
     *  library). Used as the image source when `imageUrl` is empty. */
    mediaUrl?: string;
    /** Alt text for image / image_link items (accessibility + SEO). */
    altText?: string;
    /** Selected media-library asset id (companion to `mediaUrl`). */
    mediaId?: string;
    openInNewTab?: boolean;
    buttonColor?: string;
    /** Per-item `border-radius` for a BUTTON item. Empty = the site default
     *  (Settings → Appearance → Miscellaneous → Button Border Radius). */
    borderRadius?: string;
    /** Font for this item — a font `customId` from the Font manager. Empty
     *  inherits the header/footer default (or the site font). Only meaningful
     *  for text-rendering items (text / text_link / button / menu). */
    fontFamily?: string;
    fontSize?: string;
    /** CSS font-weight value: numeric strings ('100'..'900') or named
     *  keywords ('normal', 'bold'). Optional — falls through to the
     *  inherited site font weight when unset. */
    fontWeight?: string;
    textColor?: string;
    width?: string;
    alignment?: string;
    verticalAlignment?: string;
    margin?: string;
    padding?: string;
    order: number;
    // ── Group type (`type: 'group'`) — an inline row/column container that
    //    holds its own list of items (any type, incl. nested groups). Lets an
    //    operator build inner rows/columns inside a footer column without new
    //    top-level structure. Ignored by non-group items. ──
    /** Inner layout direction for a group. Defaults to 'row'. */
    direction?: 'row' | 'column';
    /** Spacing between the group's items (any CSS length). */
    gap?: string;
    /** The group's child items (recursive). */
    items?: SiteLayoutItem[];
}

// ─── Site Footer ───

/** A single column inside a footer row. Columns flex-grow proportionally
 * to their `flex` value (default 1 — even split). */
export interface SiteFooterColumn {
    id: string;
    /** flex-grow factor. Defaults to 1 on the renderer if absent. */
    flex?: number;
    /** Inner item layout direction. */
    direction?: 'row' | 'column';
    /** Spacing between items in the column. e.g. "8px". */
    gap?: string;
    padding?: string;
    margin?: string;
    /** main-axis alignment of items inside the column (justify-content). */
    alignment?: 'start' | 'center' | 'end' | 'space-between' | 'space-around';
    /** cross-axis alignment of items (align-items). */
    verticalAlignment?: 'start' | 'center' | 'end' | 'stretch';
    items: SiteLayoutItem[];
}

/** A horizontal row in the footer. Rows stack vertically. */
export interface SiteFooterRow {
    id: string;
    /** When true, the row is constrained to the site's container width
     * via the configured gutter (matches main content alignment). */
    useGutter?: boolean;
    /** Spacing between columns in this row. e.g. "16px". */
    gap?: string;
    padding?: string;
    margin?: string;
    backgroundColor?: string;
    columns: SiteFooterColumn[];
}

export interface SiteFooterSettings {
    /** Master switch — when false, the footer is not rendered at all. */
    enabled: boolean;
    rows: SiteFooterRow[];
    /** Optional global background applied to the outer footer element. */
    backgroundColor?: string;
    /** Default text color for the whole footer. Individual items override it. */
    textColor?: string;
    /** Default font for the whole footer — a font `customId` from the Font
     *  manager. Individual items override it. */
    defaultFont?: string;
    padding?: string;
    margin?: string;
}

// ─── Site colors / swatches ───

/**
 * A named entry in the site's reusable color palette. Anywhere a color
 * value appears in the admin UI (block styles, page backgrounds, header
 * / footer settings, admin-appearance tokens), the user can either
 * enter a raw hex string or pick a swatch — picking a swatch stores the
 * reference `swatch:{id}` instead of the resolved hex, so updating the
 * swatch later cascades to every consumer.
 *
 *   id   — stable identifier. Defaults to a short random string;
 *          users can override with a custom slug (lowercase, digits,
 *          dash, underscore). Must be unique within the swatch list.
 *   hex  — concrete color value: a 3-, 6-, or 8-digit hex string. The
 *          8-digit form (`#rrggbbaa`) carries an alpha channel for
 *          translucent swatches; 3/6-digit are fully opaque.
 *   name — optional human-friendly label shown in pickers next to
 *          the swatch and ID (e.g. "Brand Red", "Background").
 */
export interface SiteSwatch {
    id: string;
    hex: string;
    name?: string;
}

// ─── Revision history ───

export type RevisionEntityType = 'post' | 'page' | 'mail_template' | 'content_block_template';

export interface Revision {
    id: string;
    entityType: RevisionEntityType;
    entityId: string;
    version: number;
    snapshot: Record<string, unknown>;
    authorId: string | null;
    authorName?: string | null;
    summary: string | null;
    createdAt: string;
}

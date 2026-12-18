import { Link, Meta, Title, } from '@solidjs/meta';
import type { AppearanceSettings, NavigationItem, SiteFooterSettings, } from '@sitesurge/types';
import { createEffect, createMemo, createResource, ParentComponent, Show, } from 'solid-js';
import { cms, } from '../../services/cmsClient';
import { swatchCssVars, } from '../../services/colorResolver';
import { fonts as fontsSignal, loadFonts, } from '../../services/fonts';
import { loadSwatches, swatches as swatchesSignal, } from '../../services/siteColors';
import { DEFAULT_SITE_NAME, loadSiteSettings, } from '../../stores/siteSettings';
import { appearanceCssVars, appearanceGlobalCss, pageBackgroundStyle, } from '../../utils/appearanceStyle';
import { activePageBackground, setRouteScope, } from '../../stores/headerStyle';
import { useLocation, useNavigate, } from '@solidjs/router';
import { ContactMatchModal, } from '../auth/ContactMatchModal';
import SubscriptionWall, { isOpenPath, } from '../membership/SubscriptionWall';
import { useAuth, } from '../../stores/auth';
import { Footer, } from './Footer';
import { Header, } from './Header';
import { usePageTransitions, } from './pageTransitions';
import type { SiteHeaderSettings, } from './Header';
import './Layout.scss';

export const Layout: ParentComponent = (props,) => {
    // One place tells the route-scoped store which route we're on. Values set
    // by the PREVIOUS route then read as empty automatically, so a page's
    // background/header style can't bleed onto the next page — no per-route
    // onCleanup to forget (which is exactly how the red background leaked).
    const location = useLocation();
    createEffect(() => setRouteScope(location.pathname,),);

    const [navigation,] = createResource(async () => {
        try {
            return await cms.pages.navigation() as NavigationItem[];
        } catch {
            return [];
        }
    },);

    const [settings,] = createResource(async () => {
        return await loadSiteSettings();
    },);

    // Subscription-required mode: a restricted member (no active subscription,
    // or not yet verified) sees the wall instead of any page that is not open.
    const auth = useAuth();
    const walled = createMemo(() => {
        const access = auth.access;
        const m = settings()?.membership;
        if (!access?.restricted || !m?.required) return null;
        return isOpenPath(location.pathname, m.openPaths ?? [],) ? null : access;
    },);

    // Just approved for a level that is not started ("hide price"): send the
    // member — once per session — to choose billing and pay.
    const navigate = useNavigate();
    createEffect(() => {
        const offer = auth.access?.approvedOffer;
        if (!offer || location.pathname.startsWith('/profile',)) return;
        const key = `sitesurge.offerRedirected.${offer.applicationId}`;
        try {
            if (sessionStorage.getItem(key,)) return;
            sessionStorage.setItem(key, '1',);
        } catch {
            return; // no storage: never risk a redirect loop
        }
        navigate(`/profile?tab=membership&tier=${encodeURIComponent(offer.tierId,)}`,);
    },);

    const [headerSettings,] = createResource(async () => {
        try {
            const data = await cms.settings.getSiteHeader() as SiteHeaderSettings | null;
            if (data?.items?.length) return data;
        } catch {
            // fall through to null
        }
        return null;
    },);

    const [appearance,] = createResource(async () => {
        try {
            return await cms.settings.getAppearance() as AppearanceSettings;
        } catch {
            return null;
        }
    },);

    const [footerSettings,] = createResource<SiteFooterSettings | null>(async () => {
        try {
            return await cms.settings.getSiteFooter() as SiteFooterSettings;
        } catch {
            return null;
        }
    },);

    // Apply font size to <html> so rem units throughout the site respect it
    createEffect(() => {
        const a = appearance();
        if (a?.fontSize) {
            document.documentElement.style.fontSize = `${a.fontSize}px`;
        }
    },);

    // Site swatches feed `--swatch-{id}` CSS custom properties so any
    // `swatch:{id}` color value (used in block styles, header / footer
    // settings, etc) resolves natively in the browser. Editing a
    // swatch updates the var in place and every consumer repaints
    // without component-level subscription.
    void loadSwatches();

    // Operator-uploaded fonts. Each font's binary is fetched once
    // and exposed under its `customId` as a `font-family` token via
    // a single <style> tag in <head>. Anywhere in the public site
    // can then use `font-family: 'fontN'` (block styles, header
    // items, footer items, etc.) and the browser resolves it.
    void loadFonts();
    createEffect(() => {
        const list = fontsSignal();
        if (typeof document === 'undefined') return;
        const tagId = 'site-fonts';
        let tag = document.getElementById(tagId,) as HTMLStyleElement | null;
        if (!tag) {
            tag = document.createElement('style',);
            tag.id = tagId;
            document.head.appendChild(tag,);
        }
        const formatHint = (fmt: string,) => {
            switch (fmt) {
                case 'woff2': return 'woff2';
                case 'woff': return 'woff';
                case 'ttf': return 'truetype';
                case 'otf': return 'opentype';
                case 'eot': return 'embedded-opentype';
                default: return fmt;
            }
        };
        tag.textContent = list.map(f =>
            `@font-face { font-family: '${f.customId}'; src: url('${f.url}') format('${formatHint(f.format,)}'); font-display: swap; }`
        ,).join('\n',);
    },);

    // Mapping from AppearanceSettings → inline `--site-*` vars lives in
    // utils/appearanceStyle.ts so the public site and the admin shell
    // share a single definition. AdminLayout passes 'admin' here for a
    // slightly narrower set (no site-bg/text/font on the root, since
    // admin chrome has its own controlled styling).
    const layoutStyle = createMemo(() => ({
        // excludeLayout: the 6 layout tokens (gutter/paddings/radius/max-width/
        // block-padding) are emitted in the global appearance <style> below on
        // `.layout` instead of inline, so per-breakpoint @media rules can
        // override them. Colors / fonts / bg / text stay inline here.
        ...appearanceCssVars(appearance(), 'public', { excludeLayout: true, },),
        ...swatchCssVars(swatchesSignal(),),
        // A page's own background, painted on the OUTERMOST shell so it covers
        // the full viewport width including the gutters and the area behind a
        // floating header. Overrides the site background from appearance above,
        // which is why it is spread last. `{}` when the route sets none.
        ...pageBackgroundStyle(activePageBackground(),),
    }),);

    // Global appearance stylesheet: the layout tokens + default block padding +
    // per-breakpoint @media overrides, injected once into a <head> <style> (so
    // it applies site-wide and lands early to minimize FOUC). Mirrors the fonts
    // <style> pattern above.
    createEffect(() => {
        if (typeof document === 'undefined') return;
        const css = appearanceGlobalCss(appearance(),);
        const tagId = 'site-appearance-css';
        let tag = document.getElementById(tagId,) as HTMLStyleElement | null;
        if (!tag) {
            tag = document.createElement('style',);
            tag.id = tagId;
            document.head.appendChild(tag,);
        }
        tag.textContent = css;
    },);

    // Same belt-and-braces pattern as AdminLayout: in addition to the
    // inline style binding, write every key imperatively via
    // setProperty so CSS custom properties land even if Solid's
    // object-form style binding skips one. Lets the runtime values be
    // inspected directly on .layout in DevTools too.
    let rootRef: HTMLDivElement | undefined;
    createEffect(() => {
        if (!rootRef) return;
        const style = layoutStyle();
        for (const [key, value,] of Object.entries(style,)) {
            if (key.startsWith('--',)) {
                rootRef.style.setProperty(key, value,);
            } else {
                (rootRef.style as unknown as Record<string, string>)[key] = value;
            }
        }
    },);

    // Animation between pages (Settings → Appearance → Page Transitions). Off
    // unless the operator enables it; see ./pageTransitions.ts.
    let mainRef: HTMLElement | undefined;
    usePageTransitions(() => appearance()?.pageTransition, () => mainRef,);

    const dynamicSiteName = () => settings()?.siteName || DEFAULT_SITE_NAME;

    return (
        <div ref={(el,) => { rootRef = el; }} class="layout" style={layoutStyle()}>
            {/*
              Baseline tags that every page inherits. Only TRULY site-wide tags
              belong here — anything a page-level <SeoHead> might want to
              override must NOT be set here, because solid-meta's <Meta>
              inserts a separate element per component and the FIRST matching
              one wins when querying document.head (HTML spec / browser
              behavior).

              Title is safe to set here: solid-meta's <Title> uses a stack
              where the most recently mounted one wins, and page-level
              SeoHead's <Title> correctly overrides this fallback.

              Description, og:title, og:type, og:image, twitter:title,
              twitter:description, twitter:image → all page-specific, set by
              SeoHead only.
            */}
            <Title>{dynamicSiteName()}</Title>
            <Meta property="og:site_name" content={dynamicSiteName()} />
            <Meta property="og:locale" content="en_US" />
            {/* Operator-configured favicon — overrides the static default in
                index.html so the site shows the branding favicon. */}
            <Show when={settings()?.favicon}>
                <Link rel="icon" href={settings()!.favicon} />
            </Show>

            <Header
                navigation={navigation() || []}
                siteName={dynamicSiteName()}
                logo={settings()?.logo}
                headerSettings={headerSettings()}
                gutterWidth={appearance()?.gutterWidth}
            />

            <main ref={(el,) => { mainRef = el; }} class="layout__main">
                <Show when={walled()} fallback={props.children}>
                    {(access,) => <SubscriptionWall access={access()} />}
                </Show>
            </main>

            {/* One-time CRM contact-match prompt (member side); self-gates on the
                auth store's contactPrompt + the Contacts feature. */}
            <ContactMatchModal />


            <Footer
                siteName={dynamicSiteName()}
                tagline={settings()?.siteTagline}
                socialLinks={settings()?.socialLinks || {}}
                contactEmail={settings()?.contactEmail}
                footer={footerSettings()}
                gutterWidth={appearance()?.gutterWidth}
            />
        </div>
    );
};

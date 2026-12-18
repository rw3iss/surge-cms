/**
 * Page transitions on the PUBLIC site (Settings → Appearance → Page Transitions).
 *
 * Mounted once by the public `Layout` (it persists across route changes, so one
 * `useBeforeLeave` listener sees every navigation). It:
 *   1. injects the transition stylesheet (`pageTransitionCss`, @sitesurge/types)
 *      into `<head>` while the feature is on;
 *   2. holds each navigation back (`preventDefault`), starts the animation, then
 *      lets it through (`retry(true)`) and waits until the new route is on screen.
 *
 * Strategy per navigation:
 *   - `overlap` + View Transitions API → the browser snapshots the old page, the
 *     route swaps inside `startViewTransition`, both snapshots animate together.
 *   - `sequence`, or no View Transitions → `.ss-pt-leave` on `<main>` (exit, half
 *     the duration), swap, `.ss-pt-enter` (enter, the other half).
 *
 * Never animates: a same-path change (`#hash`, `?query`), links into `/admin`,
 * visitors who ask for reduced motion, or a second click while one runs (the
 * running one is finished at once and the new navigation goes straight through).
 */
import {
    normalizePageTransition, pageTransitionCss, pageTransitionTarget,
} from '@sitesurge/types';
import type { PageTransitionSettings, ResolvedPageTransition, } from '@sitesurge/types';
import { useBeforeLeave, useIsRouting, useLocation, } from '@solidjs/router';
import { createEffect, createMemo, onCleanup, } from 'solid-js';

const STYLE_ID = 'site-page-transition-css';
const P = 'ss-pt';
/** Longest we hold a View Transition frozen while the next page loads. */
const VT_WAIT_MS = 1500;
/** Longest the class fallback waits for the next page. */
const SEQ_WAIT_MS = 4000;

type ViewTransitionLike = { finished: Promise<void>; skipTransition: () => void; };
type DocWithVT = Document & { startViewTransition?: (cb: () => Promise<void> | void,) => ViewTransitionLike; };

function reducedMotion(): boolean {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)',).matches;
}

const sleep = (ms: number,) => new Promise<void>((r,) => setTimeout(r, ms,));

export function usePageTransitions(
    settings: () => PageTransitionSettings | null | undefined,
    main: () => HTMLElement | undefined,
): void {
    if (typeof document === 'undefined') return;
    const location = useLocation();
    const isRouting = useIsRouting();
    const resolved = createMemo<ResolvedPageTransition>(() => normalizePageTransition(settings(),),);

    // ─── Stylesheet ───
    createEffect(() => {
        const css = pageTransitionCss(resolved(),);
        let tag = document.getElementById(STYLE_ID,) as HTMLStyleElement | null;
        if (!css) { tag?.remove(); return; }
        if (!tag) {
            tag = document.createElement('style',);
            tag.id = STYLE_ID;
            document.head.appendChild(tag,);
        }
        tag.textContent = css;
    },);

    // ─── Navigation ───
    let running: { cancel: () => void; } | null = null;
    const root = document.documentElement;
    const clearRoot = () => root.classList.remove(`${P}-active`, `${P}-back`,);

    /** Resolves once the router has left `fromPath` and finished loading (or after `max` ms). */
    const routeSettled = (fromPath: string, max: number,) =>
        new Promise<void>((resolve,) => {
            const start = Date.now();
            // setTimeout, not requestAnimationFrame: inside a View Transition the
            // browser holds rendering, and rAF callbacks would not run.
            const tick = () => {
                if ((location.pathname !== fromPath && !isRouting()) || Date.now() - start > max) {
                    // One more turn so Solid's DOM writes for the new route land.
                    setTimeout(resolve, 0,);
                    return;
                }
                setTimeout(tick, 16,);
            };
            tick();
        },);

    /**
     * Back/Forward arrive AFTER the browser changed the URL; the router undoes
     * that (`history.go(-delta)`) before asking us. A retry issued before that
     * undo lands would race it, so a history move waits for the URL to be back
     * on `fromPath` first.
     */
    const historyRestored = (to: string | number, fromPath: string,) =>
        typeof to !== 'number'
            ? Promise.resolve()
            : new Promise<void>((resolve,) => {
                const start = Date.now();
                const tick = () => {
                    if (window.location.pathname === fromPath || Date.now() - start > 600) { setTimeout(resolve, 0,); return; }
                    setTimeout(tick, 10,);
                };
                tick();
            },);

    useBeforeLeave((e,) => {
        const s = resolved();
        if (!s.enabled || e.defaultPrevented || reducedMotion()) return;
        // A second navigation during a transition: finish the first at once and
        // let this one through without an animation.
        if (running) { running.cancel(); return; }
        const target = pageTransitionTarget(e.to, e.from.pathname, window.location.origin,);
        if (!target.animate) return;

        const back = target.back && s.reverseOnBack;
        const fromPath = e.from.pathname;
        const doc = document as DocWithVT;
        e.preventDefault();

        if (s.mode === 'overlap' && typeof doc.startViewTransition === 'function') {
            root.classList.add(`${P}-active`,);
            root.classList.toggle(`${P}-back`, back,);
            let vt: ViewTransitionLike | null = null;
            const cancel = () => { vt?.skipTransition(); };
            running = { cancel, };
            try {
                vt = doc.startViewTransition(async () => {
                    await historyRestored(e.to, fromPath,);
                    e.retry(true,);
                    await routeSettled(fromPath, VT_WAIT_MS,);
                },);
                vt.finished.catch(() => {},).finally(() => { clearRoot(); running = null; },);
            } catch {
                // A browser that refuses: navigate without the animation.
                clearRoot();
                running = null;
                void historyRestored(e.to, fromPath,).then(() => e.retry(true,),);
            }
            return;
        }

        // Class fallback: out, swap, in.
        const el = main();
        if (!el) { void historyRestored(e.to, fromPath,).then(() => e.retry(true,),); return; }
        const half = Math.round(s.durationMs / 2,);
        let cancelled = false;
        let released = false;
        const release = () => { if (!released) { released = true; e.retry(true,); } };
        const cleanup = () => {
            el.classList.remove(`${P}-leave`, `${P}-enter`, `${P}-back`,);
            clearRoot();
            running = null;
        };
        running = {
            cancel: () => { cancelled = true; cleanup(); },
        };
        root.classList.add(`${P}-active`,);
        el.classList.toggle(`${P}-back`, back,);
        el.classList.add(`${P}-leave`,);
        void (async () => {
            await sleep(half,);
            if (cancelled) return; // the newer navigation goes ahead instead
            await historyRestored(e.to, fromPath,);
            release();
            await routeSettled(fromPath, SEQ_WAIT_MS,);
            if (cancelled) return;
            el.classList.remove(`${P}-leave`,);
            el.classList.add(`${P}-enter`,);
            await sleep(half,);
            if (!cancelled) cleanup();
        })();
    },);

    onCleanup(() => {
        running?.cancel();
        clearRoot();
        document.getElementById(STYLE_ID,)?.remove();
    },);
}

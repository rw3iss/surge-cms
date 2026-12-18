/**
 * Page transitions — the animation the PUBLIC site plays when a visitor moves
 * from one page to another (Settings → Appearance → Page Transitions).
 *
 * ONE definition, used by:
 *   - the public site (`components/layout/pageTransitions.ts`), which injects
 *     `pageTransitionCss()` and drives the View Transitions API (or the
 *     class-based fallback);
 *   - the admin preview in the Appearance panel (same CSS, `percent` units);
 *   - the API/MCP, which store the settings inside `site_appearance`.
 *
 * Pure: no DOM, no framework — the output is a CSS string.
 *
 * Two playback strategies share these keyframes:
 *   - **View Transitions** (`document.startViewTransition`, Chrome/Edge 111+,
 *     Safari 18+, Firefox 144+): the browser snapshots the old page, we swap the
 *     route, and both snapshots animate AT THE SAME TIME (true crossfade/push).
 *     Rules: `::view-transition-old/new(<name>)` under `:root.ss-pt-active`.
 *   - **Class fallback** (no View Transitions, or `mode: 'sequence'`): the old
 *     content plays the exit keyframes (`.ss-pt-leave`), the route swaps, the new
 *     content plays the enter keyframes (`.ss-pt-enter`) — half the duration each.
 */
import { isSafeCssValue, } from './cssSafety';

export type PageTransitionEffect = 'fade' | 'blur' | 'slide' | 'zoom' | 'wipe';
/** Which way the NEW page travels in: `left` = it arrives from the right and the old page leaves to the left. */
export type PageTransitionDirection = 'left' | 'right' | 'up' | 'down';
/** `overlap` = both pages animate together (View Transitions); `sequence` = old out, then new in. */
export type PageTransitionMode = 'overlap' | 'sequence';
/** `content` = only `<main>` animates (header and footer stay put); `page` = the whole viewport. */
export type PageTransitionScope = 'content' | 'page';

export interface PageTransitionSettings {
    enabled?: boolean;
    effect?: PageTransitionEffect;
    direction?: PageTransitionDirection;
    /** Total length in milliseconds (100–3000). */
    durationMs?: number;
    /** CSS easing: a keyword, `cubic-bezier(…)`, `steps(…)` or `linear(…)`. */
    easing?: string;
    /** Blur radius in px for the `blur` effect (0–60). */
    blur?: number;
    /** Travel distance in % of the viewport for `slide` (0–100; 100 = a full push). */
    distance?: number;
    /** Scale change in % for `zoom` (0–50). */
    zoom?: number;
    /** Fade the pages while they slide / zoom / wipe. */
    fade?: boolean;
    mode?: PageTransitionMode;
    scope?: PageTransitionScope;
    /** Play the direction in reverse on browser Back. */
    reverseOnBack?: boolean;
}

export type ResolvedPageTransition = Required<PageTransitionSettings>;

export const PAGE_TRANSITION_DEFAULTS: ResolvedPageTransition = {
    enabled: false,
    effect: 'blur',
    direction: 'left',
    durationMs: 450,
    easing: 'ease-in-out',
    blur: 12,
    distance: 30,
    zoom: 6,
    fade: true,
    mode: 'overlap',
    scope: 'content',
    reverseOnBack: true,
};

export const PAGE_TRANSITION_EFFECTS: Array<{ value: PageTransitionEffect; label: string; }> = [
    { value: 'fade', label: 'Fade', },
    { value: 'blur', label: 'Blur', },
    { value: 'slide', label: 'Slide', },
    { value: 'zoom', label: 'Zoom', },
    { value: 'wipe', label: 'Wipe', },
];

export const PAGE_TRANSITION_DIRECTIONS: Array<{ value: PageTransitionDirection; label: string; }> = [
    { value: 'left', label: 'Left (new page from the right)', },
    { value: 'right', label: 'Right (new page from the left)', },
    { value: 'up', label: 'Up (new page from below)', },
    { value: 'down', label: 'Down (new page from above)', },
];

export const PAGE_TRANSITION_EASINGS: Array<{ value: string; label: string; }> = [
    { value: 'ease-in-out', label: 'Ease in-out', },
    { value: 'ease', label: 'Ease', },
    { value: 'ease-out', label: 'Ease out', },
    { value: 'ease-in', label: 'Ease in', },
    { value: 'linear', label: 'Linear', },
    { value: 'cubic-bezier(0.22, 1, 0.36, 1)', label: 'Smooth out (quint)', },
    { value: 'cubic-bezier(0.65, 0, 0.35, 1)', label: 'Smooth in-out (cubic)', },
    { value: 'cubic-bezier(0.34, 1.56, 0.64, 1)', label: 'Overshoot (back)', },
];

const EFFECTS = new Set(PAGE_TRANSITION_EFFECTS.map((e,) => e.value),);
const DIRECTIONS = new Set(PAGE_TRANSITION_DIRECTIONS.map((d,) => d.value),);
const EASING_RE = /^(?:[a-z-]+|(?:cubic-bezier|steps|linear)\([0-9a-z.,%\s-]*\))$/i;

function clampNum(v: unknown, min: number, max: number, fallback: number,): number {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v,) : NaN;
    if (!Number.isFinite(n,)) return fallback;
    return Math.min(max, Math.max(min, n,),);
}

/** A safe easing value, else the default. Anything else could escape the declaration. */
export function safeEasing(v: unknown,): string {
    if (typeof v !== 'string') return PAGE_TRANSITION_DEFAULTS.easing;
    const s = v.trim();
    return s && s.length <= 120 && EASING_RE.test(s,) && isSafeCssValue(s,) ? s : PAGE_TRANSITION_DEFAULTS.easing;
}

/** Fill every field, clamp numbers, refuse unknown enums and unsafe easing. */
export function normalizePageTransition(raw: PageTransitionSettings | null | undefined,): ResolvedPageTransition {
    const r = raw ?? {};
    const d = PAGE_TRANSITION_DEFAULTS;
    return {
        enabled: r.enabled === true,
        effect: r.effect && EFFECTS.has(r.effect,) ? r.effect : d.effect,
        direction: r.direction && DIRECTIONS.has(r.direction,) ? r.direction : d.direction,
        durationMs: Math.round(clampNum(r.durationMs, 100, 3000, d.durationMs,),),
        easing: safeEasing(r.easing,),
        blur: clampNum(r.blur, 0, 60, d.blur,),
        distance: clampNum(r.distance, 0, 100, d.distance,),
        zoom: clampNum(r.zoom, 0, 50, d.zoom,),
        fade: r.fade !== false,
        mode: r.mode === 'sequence' ? 'sequence' : 'overlap',
        scope: r.scope === 'page' ? 'page' : 'content',
        reverseOnBack: r.reverseOnBack !== false,
    };
}

interface Frames { from: string; to: string; }
export interface PageTransitionFrames { old: Frames; new: Frames; }

const OPAQUE = 'opacity: 1;';
const CLEAR = 'opacity: 0;';

/**
 * The keyframes of one transition. `reverse` flips the direction (browser Back).
 * `units`: `viewport` (vw/vh — the real page) or `percent` (of the element — the
 * small admin preview box).
 */
export function pageTransitionFrames(
    s: ResolvedPageTransition,
    opts: { reverse?: boolean; units?: 'viewport' | 'percent'; overlap?: boolean; } = {},
): PageTransitionFrames {
    let dir = s.direction;
    if (opts.reverse) dir = ({ left: 'right', right: 'left', up: 'down', down: 'up', } as const)[dir];
    const horizontal = dir === 'left' || dir === 'right';
    // The NEW page arrives from +1 (right/below) when moving left/up.
    const sign = dir === 'left' || dir === 'up' ? 1 : -1;
    const fade = (frame: string,) => (s.fade ? `${frame} ` : '');

    switch (s.effect) {
        case 'blur':
            return {
                old: { from: `${OPAQUE} filter: blur(0);`, to: `${CLEAR} filter: blur(${s.blur}px);`, },
                new: { from: `${CLEAR} filter: blur(${s.blur}px);`, to: `${OPAQUE} filter: blur(0);`, },
            };
        case 'slide': {
            const unit = opts.units === 'percent' ? '%' : horizontal ? 'vw' : 'vh';
            const t = (n: number,) => (horizontal ? `translate(${n}${unit}, 0)` : `translate(0, ${n}${unit})`);
            const d = s.distance;
            return {
                old: { from: `${fade(OPAQUE,)}transform: ${t(0,)};`, to: `${fade(CLEAR,)}transform: ${t(-sign * d,)};`, },
                new: { from: `${fade(CLEAR,)}transform: ${t(sign * d,)};`, to: `${fade(OPAQUE,)}transform: ${t(0,)};`, },
            };
        }
        case 'zoom': {
            const z = s.zoom / 100;
            return {
                old: { from: `${fade(OPAQUE,)}transform: scale(1);`, to: `${fade(CLEAR,)}transform: scale(${round(1 + z,)});`, },
                new: { from: `${fade(CLEAR,)}transform: scale(${round(1 - z,)});`, to: `${fade(OPAQUE,)}transform: scale(1);`, },
            };
        }
        case 'wipe': {
            // inset(top right bottom left): the new page is revealed from the edge it arrives from.
            const hidden = { left: 'inset(0 0 0 100%)', right: 'inset(0 100% 0 0)', up: 'inset(100% 0 0 0)', down: 'inset(0 0 100% 0)', }[dir];
            const gone = { left: 'inset(0 100% 0 0)', right: 'inset(0 0 0 100%)', up: 'inset(0 0 100% 0)', down: 'inset(100% 0 0 0)', }[dir];
            const full = 'inset(0 0 0 0)';
            return {
                // Overlapping, the old page stays put UNDER the wipe; on its own it wipes away.
                old: opts.overlap
                    ? { from: OPAQUE, to: OPAQUE, }
                    : { from: `${fade(OPAQUE,)}clip-path: ${full};`, to: `${fade(CLEAR,)}clip-path: ${gone};`, },
                new: { from: `${fade(CLEAR,)}clip-path: ${hidden};`, to: `${fade(OPAQUE,)}clip-path: ${full};`, },
            };
        }
        case 'fade':
        default:
            return { old: { from: OPAQUE, to: CLEAR, }, new: { from: CLEAR, to: OPAQUE, }, };
    }
}

function round(n: number,): number {
    return Math.round(n * 1000,) / 1000;
}

/** The View Transition name of the animated region (`root` for the whole page). */
export function pageTransitionName(s: ResolvedPageTransition,): string {
    return s.scope === 'page' ? 'root' : 'ss-page';
}

/**
 * The stylesheet for a transition. Empty when disabled. `prefix` namespaces the
 * keyframes and classes (the admin preview uses its own so it cannot collide
 * with the site's); `viewTransitions: false` leaves out the `::view-transition`
 * rules (the preview has no use for them).
 */
export function pageTransitionCss(
    raw: PageTransitionSettings | ResolvedPageTransition | null | undefined,
    opts: { prefix?: string; units?: 'viewport' | 'percent'; viewTransitions?: boolean; } = {},
): string {
    const s = normalizePageTransition(raw,);
    if (!s.enabled) return '';
    const p = opts.prefix ?? 'ss-pt';
    const units = opts.units ?? 'viewport';
    const ease = s.easing;
    const full = `${s.durationMs}ms`;
    const half = `${Math.round(s.durationMs / 2,)}ms`;
    const out: string[] = [];

    const kf = (name: string, f: Frames,) => `@keyframes ${name} { from { ${f.from} } to { ${f.to} } }`;
    // Overlap frames (View Transitions + the preview's overlap emulation) and
    // sequence frames differ only for `wipe`.
    for (const overlap of [true, false,]) {
        const tag = overlap ? '' : '-seq';
        const fwd = pageTransitionFrames(s, { units, overlap, },);
        const rev = pageTransitionFrames(s, { units, overlap, reverse: true, },);
        out.push(kf(`${p}-old${tag}`, fwd.old,), kf(`${p}-new${tag}`, fwd.new,),);
        out.push(kf(`${p}-old${tag}-rev`, rev.old,), kf(`${p}-new${tag}-rev`, rev.new,),);
    }
    const back = s.reverseOnBack;

    if (opts.viewTransitions !== false) {
        const name = pageTransitionName(s,);
        const r = `:root.${p}-active`;
        if (name !== 'root') {
            // Only <main> carries a name while a transition runs; the rest of the
            // page (header, footer) swaps instantly instead of crossfading.
            out.push(`${r} .layout__main { view-transition-name: ${name}; }`);
            out.push(`${r}::view-transition-old(root), ${r}::view-transition-new(root) { animation: none; }`);
            out.push(`${r}::view-transition-group(${name}) { overflow: clip; }`);
        }
        out.push(`${r}::view-transition-group(${name}) { animation-duration: ${full}; animation-timing-function: ${ease}; }`);
        out.push(`${r}::view-transition-old(${name}) { animation: ${p}-old ${full} ${ease} both; mix-blend-mode: normal; }`);
        out.push(`${r}::view-transition-new(${name}) { animation: ${p}-new ${full} ${ease} both; mix-blend-mode: normal; }`);
        if (back) {
            out.push(`${r}.${p}-back::view-transition-old(${name}) { animation-name: ${p}-old-rev; }`);
            out.push(`${r}.${p}-back::view-transition-new(${name}) { animation-name: ${p}-new-rev; }`);
        }
        // While sliding, the page must not grow a horizontal scrollbar.
        out.push(`${r} body { overflow-x: clip; }`);
    }

    // Class strategy: `leave`/`enter` = the sequence halves; `run-old`/`run-new` =
    // the full-length overlap pair (the admin preview stacks two boxes).
    out.push(`.${p}-leave { animation: ${p}-old-seq ${half} ${ease} both; }`);
    out.push(`.${p}-enter { animation: ${p}-new-seq ${half} ${ease} both; }`);
    out.push(`.${p}-run-old { animation: ${p}-old ${full} ${ease} both; }`);
    out.push(`.${p}-run-new { animation: ${p}-new ${full} ${ease} both; }`);
    if (back) {
        out.push(`.${p}-back .${p}-leave, .${p}-back.${p}-leave { animation-name: ${p}-old-seq-rev; }`);
        out.push(`.${p}-back .${p}-enter, .${p}-back.${p}-enter { animation-name: ${p}-new-seq-rev; }`);
        out.push(`.${p}-back .${p}-run-old { animation-name: ${p}-old-rev; }`);
        out.push(`.${p}-back .${p}-run-new { animation-name: ${p}-new-rev; }`);
    }
    out.push(`@media (prefers-reduced-motion: reduce) { .${p}-leave, .${p}-enter, .${p}-run-old, .${p}-run-new { animation: none !important; } }`);
    return out.join('\n',);
}

/**
 * Should a navigation animate, and is it a Back? `to` is the router's target
 * (a path, or a history delta for Back/Forward). Same-pathname changes (a
 * `#hash` or `?query`) and anything under `/admin` never animate.
 */
export function pageTransitionTarget(
    to: string | number,
    fromPath: string,
    origin = '',
): { animate: boolean; back: boolean; } {
    if (typeof to === 'number') return { animate: to !== 0, back: to < 0, };
    let ref = to.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref,)) {
        // Absolute URL: only this site animates.
        const o = origin.replace(/\/+$/, '',);
        if (ref !== o && !ref.startsWith(`${o}/`,) && !ref.startsWith(`${o}?`,) && !ref.startsWith(`${o}#`,)) return { animate: false, back: false, };
        ref = ref.slice(o.length,) || '/';
    }
    let path = ref.split(/[?#]/,)[0] ?? '';
    if (!path) path = fromPath; // '#x' or '?q' — the same page
    else if (!path.startsWith('/',)) path = fromPath.replace(/[^/]*$/, '',) + path; // relative link
    const norm = (x: string,) => (x.length > 1 ? x.replace(/\/+$/, '',) : x);
    if (norm(path,) === norm(fromPath,)) return { animate: false, back: false, };
    if (path === '/admin' || path.startsWith('/admin/',)) return { animate: false, back: false, };
    return { animate: true, back: false, };
}

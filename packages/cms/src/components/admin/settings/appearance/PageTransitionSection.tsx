/**
 * Settings → Appearance → Page Transitions: the animation the public site plays
 * between pages. Controls on the left, a live preview on the right that runs the
 * SAME generated CSS (`pageTransitionCss`, @sitesurge/types) inside a small box.
 */
import {
    normalizePageTransition, PAGE_TRANSITION_DIRECTIONS, PAGE_TRANSITION_EASINGS, PAGE_TRANSITION_EFFECTS,
    pageTransitionCss, safeEasing,
} from '@sitesurge/types';
import type { PageTransitionSettings, } from '@sitesurge/types';
import { createMemo, createSignal, For, onCleanup, Show, } from 'solid-js';
import { Slider, } from '../../../ui';
import Toggle from '../../common/Toggle';
import { CommitInput, } from '../../forms';
import ThemeField from './ThemeField';

const PREVIEW_PREFIX = 'pt-prev';
const CUSTOM = '__custom';

export default function PageTransitionSection(props: {
    value: PageTransitionSettings | undefined;
    onChange: (next: PageTransitionSettings,) => void;
},) {
    const s = createMemo(() => normalizePageTransition(props.value,),);
    const set = (patch: Partial<PageTransitionSettings>,) => props.onChange({ ...s(), ...patch, },);

    const easingIsPreset = () => PAGE_TRANSITION_EASINGS.some((e,) => e.value === s().easing,);
    const [customEasing, setCustomEasing,] = createSignal(false,);
    const showCustomEasing = () => customEasing() || !easingIsPreset();

    const effect = () => s().effect;
    const usesDirection = () => effect() === 'slide' || effect() === 'wipe';
    const usesFade = () => effect() === 'slide' || effect() === 'zoom' || effect() === 'wipe';

    // ─── Preview ───
    const previewCss = createMemo(() =>
        pageTransitionCss({ ...s(), enabled: true, }, { prefix: PREVIEW_PREFIX, units: 'percent', viewTransitions: false, },)
    );
    const [shown, setShown,] = createSignal(0,);
    const [incoming, setIncoming,] = createSignal<number | null>(null,);
    const [phase, setPhase,] = createSignal<'' | 'overlap' | 'leave' | 'enter'>('',);
    const [back, setBack,] = createSignal(false,);
    let timers: number[] = [];
    const clearTimers = () => { timers.forEach((t,) => clearTimeout(t,)); timers = []; };
    onCleanup(clearTimers,);

    const play = (isBack: boolean,) => {
        clearTimers();
        const next = shown() === 0 ? 1 : 0;
        const dur = s().durationMs;
        setBack(isBack && s().reverseOnBack,);
        if (s().mode === 'overlap') {
            setIncoming(next,);
            setPhase('overlap',);
            timers.push(window.setTimeout(() => { setShown(next,); setIncoming(null,); setPhase('',); }, dur + 30,),);
        } else {
            setPhase('leave',);
            timers.push(window.setTimeout(() => {
                setShown(next,);
                setPhase('enter',);
                timers.push(window.setTimeout(() => setPhase('',), Math.round(dur / 2,) + 30,),);
            }, Math.round(dur / 2,),),);
        }
    };

    const pageClass = (i: number,) => {
        const ph = phase();
        if (ph === 'overlap') return i === incoming() ? `${PREVIEW_PREFIX}-run-new` : `${PREVIEW_PREFIX}-run-old`;
        if (ph === 'leave') return `${PREVIEW_PREFIX}-leave`;
        if (ph === 'enter') return `${PREVIEW_PREFIX}-enter`;
        return '';
    };
    const visiblePages = () => {
        const list = [shown(),];
        if (incoming() !== null) list.push(incoming()!,);
        return list;
    };

    return (
        <div class="theme-section page-transition">
                <h4 class="theme-section__title">Page Transitions</h4>
                <p class="theme-section__description">
                    Animate the public site when a visitor moves between pages. The admin is never animated, and visitors
                    who ask their device for reduced motion see no animation.
                </p>
                <div class="page-transition__body">
                <div class="theme-section__fields">
                    <ThemeField label="Animate page changes" sublabel="Public site only">
                        <Toggle checked={s().enabled} onChange={(v,) => set({ enabled: v, },)} label={s().enabled ? 'On' : 'Off'} />
                    </ThemeField>

                    <ThemeField
                        label="Effect"
                        tooltip="Fade: a plain crossfade. Blur: the pages fade through a blur. Slide: the new page moves in from a side. Zoom: the old page grows away while the new one settles in. Wipe: the new page is revealed from an edge."
                    >
                        <select
                            class="theme-field__input"
                            style={{ width: '200px', }}
                            value={s().effect}
                            onChange={(e,) => set({ effect: e.currentTarget.value as PageTransitionSettings['effect'], },)}
                        >
                            <For each={PAGE_TRANSITION_EFFECTS}>{(o,) => <option value={o.value}>{o.label}</option>}</For>
                        </select>
                    </ThemeField>

                    <Show when={usesDirection()}>
                        <ThemeField label="Direction" sublabel="Where the new page goes">
                            <select
                                class="theme-field__input"
                                style={{ width: '260px', }}
                                value={s().direction}
                                onChange={(e,) => set({ direction: e.currentTarget.value as PageTransitionSettings['direction'], },)}
                            >
                                <For each={PAGE_TRANSITION_DIRECTIONS}>{(o,) => <option value={o.value}>{o.label}</option>}</For>
                            </select>
                        </ThemeField>
                    </Show>

                    <ThemeField label="Duration" sublabel="Whole transition">
                        <Slider value={s().durationMs} min={100} max={2000} step={50} suffix=" ms" ariaLabel="Duration" onCommit={(v,) => set({ durationMs: v, },)} />
                    </ThemeField>

                    <Show when={effect() === 'blur'}>
                        <ThemeField label="Blur amount" sublabel="Strongest blur, mid-change">
                            <Slider value={s().blur} min={1} max={40} suffix=" px" ariaLabel="Blur amount" onCommit={(v,) => set({ blur: v, },)} />
                        </ThemeField>
                    </Show>

                    <Show when={effect() === 'slide'}>
                        <ThemeField label="Distance" sublabel="Of the screen size" tooltip="How far the pages travel. 100% is a full push: the new page pushes the old one off the screen.">
                            <Slider value={s().distance} min={5} max={100} suffix="%" ariaLabel="Distance" onCommit={(v,) => set({ distance: v, },)} />
                        </ThemeField>
                    </Show>

                    <Show when={effect() === 'zoom'}>
                        <ThemeField label="Zoom amount" sublabel="Scale change">
                            <Slider value={s().zoom} min={1} max={30} suffix="%" ariaLabel="Zoom amount" onCommit={(v,) => set({ zoom: v, },)} />
                        </ThemeField>
                    </Show>

                    <Show when={usesFade()}>
                        <ThemeField label="Fade while moving">
                            <Toggle checked={s().fade} onChange={(v,) => set({ fade: v, },)} />
                        </ThemeField>
                    </Show>

                    <ThemeField label="Easing" sublabel="Speed curve" tooltip="How the speed changes over the transition. Custom takes any CSS easing: a keyword, cubic-bezier(…), steps(…) or linear(…).">
                        <div class="page-transition-easing">
                            <select
                                class="theme-field__input"
                                style={{ width: '200px', }}
                                value={showCustomEasing() ? CUSTOM : s().easing}
                                onChange={(e,) => {
                                    const v = e.currentTarget.value;
                                    if (v === CUSTOM) { setCustomEasing(true,); return; }
                                    setCustomEasing(false,);
                                    set({ easing: v, },);
                                }}
                            >
                                <For each={PAGE_TRANSITION_EASINGS}>{(o,) => <option value={o.value}>{o.label}</option>}</For>
                                <option value={CUSTOM}>Custom…</option>
                            </select>
                            <Show when={showCustomEasing()}>
                                <CommitInput
                                    value={s().easing}
                                    placeholder="cubic-bezier(0.2, 0.8, 0.2, 1)"
                                    validate={(v,) => (v.trim() && safeEasing(v,) !== v.trim() ? 'Not a valid CSS easing.' : null)}
                                    onCommit={(v,) => set({ easing: v.trim() || undefined, },)}
                                />
                            </Show>
                        </div>
                    </ThemeField>

                    <ThemeField
                        label="Style"
                        tooltip="Overlap: the old and new page animate at the same time (needs a browser with View Transitions — all current major browsers; older ones fall back to 'Out, then in'). Out, then in: the old page animates away, then the new page animates in, each for half the duration."
                    >
                        <select
                            class="theme-field__input"
                            style={{ width: '200px', }}
                            value={s().mode}
                            onChange={(e,) => set({ mode: e.currentTarget.value as PageTransitionSettings['mode'], },)}
                        >
                            <option value="overlap">Overlap</option>
                            <option value="sequence">Out, then in</option>
                        </select>
                    </ThemeField>

                    <ThemeField label="Animate" tooltip="Page content: only the area between the header and the footer animates; they stay still. Whole page: the header and footer animate too.">
                        <select
                            class="theme-field__input"
                            style={{ width: '200px', }}
                            value={s().scope}
                            onChange={(e,) => set({ scope: e.currentTarget.value as PageTransitionSettings['scope'], },)}
                        >
                            <option value="content">Page content</option>
                            <option value="page">Whole page</option>
                        </select>
                    </ThemeField>

                    <ThemeField label="Reverse on Back" sublabel="Browser Back plays it backward">
                        <Toggle checked={s().reverseOnBack} onChange={(v,) => set({ reverseOnBack: v, },)} />
                    </ThemeField>
                </div>

                <div class="page-transition__preview-col">
                <div class="page-transition__preview-label">Preview</div>
                <p class="theme-section__description">
                    Runs the current settings (also when the switch is off). Save to apply them to the site.
                </p>
                <style>{previewCss()}</style>
                <div class={`page-transition-preview ${back() ? `${PREVIEW_PREFIX}-back` : ''}`}>
                    <For each={visiblePages()}>
                        {(i,) => (
                            <div class={`page-transition-preview__page page-transition-preview__page--${i === 0 ? 'a' : 'b'} ${pageClass(i,)}`}>
                                <div class="page-transition-preview__title">{i === 0 ? 'Home' : 'About'}</div>
                                <div class="page-transition-preview__line" />
                                <div class="page-transition-preview__line page-transition-preview__line--short" />
                                <div class="page-transition-preview__card" />
                            </div>
                        )}
                    </For>
                </div>
                <div class="page-transition-preview__actions">
                    <button type="button" class="ui-button ui-button--secondary ui-button--sm" onClick={() => play(false,)}>
                        Play
                    </button>
                    <button type="button" class="ui-button ui-button--secondary ui-button--sm" onClick={() => play(true,)}>
                        Play Back
                    </button>
                </div>
                </div>
                </div>
        </div>
    );
}

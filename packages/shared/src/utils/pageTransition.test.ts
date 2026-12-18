import { describe, expect, it, } from 'vitest';
import {
    normalizePageTransition, PAGE_TRANSITION_DEFAULTS, pageTransitionCss, pageTransitionFrames, pageTransitionTarget, safeEasing,
} from './pageTransition';

describe('normalizePageTransition', () => {
    it('fills defaults and is off by default', () => {
        expect(normalizePageTransition(undefined,),).toEqual(PAGE_TRANSITION_DEFAULTS,);
        expect(normalizePageTransition({},).enabled,).toBe(false,);
    },);
    it('clamps numbers and refuses unknown values', () => {
        const s = normalizePageTransition({ enabled: true, durationMs: 99999, blur: -5, distance: 400, effect: 'spin' as never, direction: 'diag' as never, },);
        expect(s.durationMs,).toBe(3000,);
        expect(s.blur,).toBe(0,);
        expect(s.distance,).toBe(100,);
        expect(s.effect,).toBe('blur',);
        expect(s.direction,).toBe('left',);
    },);
});

describe('safeEasing', () => {
    it('keeps keywords and bezier curves', () => {
        expect(safeEasing('ease-out',),).toBe('ease-out',);
        expect(safeEasing('cubic-bezier(0.22, 1, 0.36, 1)',),).toBe('cubic-bezier(0.22, 1, 0.36, 1)',);
    },);
    it('refuses anything that could escape the declaration', () => {
        expect(safeEasing('ease; } body { display:none',),).toBe('ease-in-out',);
        expect(safeEasing('url(x)',),).toBe('ease-in-out',);
    },);
});

describe('pageTransitionFrames', () => {
    const base = normalizePageTransition({ enabled: true, effect: 'slide', distance: 40, },);
    it('slides left: new page arrives from the right', () => {
        const f = pageTransitionFrames(base,);
        expect(f.new.from,).toContain('translate(40vw, 0)',);
        expect(f.old.to,).toContain('translate(-40vw, 0)',);
    },);
    it('reverse flips the direction', () => {
        const f = pageTransitionFrames(base, { reverse: true, },);
        expect(f.new.from,).toContain('translate(-40vw, 0)',);
    },);
    it('vertical slides use vh, the preview uses %', () => {
        const up = normalizePageTransition({ ...base, direction: 'up', },);
        expect(pageTransitionFrames(up,).new.from,).toContain('translate(0, 40vh)',);
        expect(pageTransitionFrames(up, { units: 'percent', },).new.from,).toContain('translate(0, 40%)',);
    },);
    it('blur uses the blur radius', () => {
        const f = pageTransitionFrames(normalizePageTransition({ enabled: true, effect: 'blur', blur: 20, },),);
        expect(f.old.to,).toContain('blur(20px)',);
    },);
    it('wipe keeps the old page under the new one when overlapping', () => {
        const s = normalizePageTransition({ enabled: true, effect: 'wipe', },);
        expect(pageTransitionFrames(s, { overlap: true, },).old.to,).not.toContain('clip-path',);
        expect(pageTransitionFrames(s,).old.to,).toContain('clip-path',);
    },);
});

describe('pageTransitionCss', () => {
    it('is empty when disabled', () => {
        expect(pageTransitionCss({ enabled: false, },),).toBe('',);
    },);
    it('names <main> for content scope and animates the whole page for page scope', () => {
        const content = pageTransitionCss({ enabled: true, },);
        expect(content,).toContain('.layout__main { view-transition-name: ss-page; }',);
        expect(content,).toContain('::view-transition-new(ss-page)',);
        const page = pageTransitionCss({ enabled: true, scope: 'page', },);
        expect(page,).toContain('::view-transition-new(root)',);
        expect(page,).not.toContain('view-transition-name',);
    },);
    it('uses the duration, half of it for the sequence classes', () => {
        const css = pageTransitionCss({ enabled: true, durationMs: 600, },);
        expect(css,).toContain('ss-pt-new 600ms',);
        expect(css,).toContain('.ss-pt-enter { animation: ss-pt-new-seq 300ms',);
    },);
    it('honors a prefix and can leave out the view-transition rules', () => {
        const css = pageTransitionCss({ enabled: true, }, { prefix: 'pv', viewTransitions: false, },);
        expect(css,).toContain('.pv-run-new',);
        expect(css,).not.toContain('::view-transition',);
    },);
    it('leaves out back rules when reverseOnBack is off', () => {
        expect(pageTransitionCss({ enabled: true, reverseOnBack: false, },),).not.toContain('-back',);
    },);
});

describe('pageTransitionTarget', () => {
    it('animates a different path', () => {
        expect(pageTransitionTarget('/about', '/',),).toEqual({ animate: true, back: false, },);
    },);
    it('skips hash, query and trailing-slash changes of the same path', () => {
        expect(pageTransitionTarget('/posts?page=2', '/posts',).animate,).toBe(false,);
        expect(pageTransitionTarget('#top', '/posts',).animate,).toBe(false,);
        expect(pageTransitionTarget('/posts/', '/posts',).animate,).toBe(false,);
    },);
    it('skips the admin and other origins', () => {
        expect(pageTransitionTarget('/admin/pages', '/',).animate,).toBe(false,);
        expect(pageTransitionTarget('https://other.example/x', '/', 'https://site.example',).animate,).toBe(false,);
    },);
    it('treats a negative history delta as Back', () => {
        expect(pageTransitionTarget(-1, '/about',),).toEqual({ animate: true, back: true, },);
    },);
});

describe('pageTransitionTarget — absolute URLs on this site', () => {
    it('animates a full URL of the same origin', () => {
        expect(pageTransitionTarget('https://site.example/about', '/', 'https://site.example',).animate,).toBe(true,);
    },);
    it('resolves a relative link', () => {
        expect(pageTransitionTarget('team', '/about/history',).animate,).toBe(true,);
    },);
});

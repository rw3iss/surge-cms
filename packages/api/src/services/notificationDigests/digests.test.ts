import { describe, expect, it, vi, } from 'vitest';

vi.mock('../../db', () => ({ query: vi.fn(async () => ({ rows: [], }),), }),);

import type { NotificationDigest, } from '@sitesurge/types';
import { cleanOverview, excerptOf, fallbackPriorities, groupItems, parseWhen, toItem, } from './digests';
import { absUrl, periodText, renderDigestEmail, } from './email';
import type { DigestSourceItem, } from './sources';

const src = (id: string, groupKey: string, kind: DigestSourceItem['groupKind'], at: string,): DigestSourceItem => ({
    entityType: 'x', entityId: id, field: 'f', text: `text ${id}`, title: `T${id}`, from: null, at, url: `/admin/x/${id}`,
    groupKey, groupKind: kind, groupLabel: groupKey, groupUrl: null,
});

describe('digest grouping', () => {
    it('puts the most important items and groups first', () => {
        const s = [
            src('1', 'type:user_signup', 'notification', '2026-11-01T00:00:00Z',),
            src('2', 'form:tips', 'form', '2026-11-02T00:00:00Z',),
            src('3', 'form:tips', 'form', '2026-11-03T00:00:00Z',),
        ];
        const items = [
            toItem(s[0]!, undefined,),
            toItem(s[1]!, { priority: 5, gist: 'Urgent tip', actions: ['Call'], category: 'Tip', } as never,),
            toItem(s[2]!, undefined,),
        ];
        const g = groupItems(s, items,);
        expect(g.map((x,) => x.key),).toEqual(['form:tips', 'type:user_signup',],);
        expect(g[0]!.items[0]!.gist,).toBe('Urgent tip',);
        expect(fallbackPriorities(items,),).toEqual([{ key: 'x:2', why: 'Call', },],);
        // No summary: a signup is low, a form submission normal.
        expect(items[0]!.priority,).toBe(2,);
        expect(items[2]!.priority,).toBe(3,);
    },);

    it('cleans the overview against the given refs and groups', () => {
        const refs = new Map([['#1', 'x:1',], ['#2', 'x:2',],],);
        const o = cleanOverview({
            headline: 'Two tips', priorities: [{ ref: '#2', why: 'Check' }, { ref: '#9', why: 'nope' }, { ref: '2', why: 'dup' },],
            groups: [{ key: 'form:tips', summary: 'Tips about X; two (#14, #15) look like duplicates' }, { key: 'bogus', summary: 'x' },],
        }, refs, new Set(['form:tips',],),);
        expect(o?.priorities,).toEqual([{ key: 'x:2', why: 'Check', },],);
        expect([...o!.groups.keys(),],).toEqual(['form:tips',],);
        expect(o!.groups.get('form:tips',),).toBe('Tips about X; two look like duplicates',);
    },);
},);

describe('helpers', () => {
    it('excerpts and parses dates', () => {
        expect(excerptOf('a'.repeat(300,), 10,),).toHaveLength(10,);
        expect(parseWhen('2026-11-01', 'From',)?.toISOString(),).toBe('2026-11-01T00:00:00.000Z',);
        expect(() => parseWhen('nope', 'From',),).toThrow();
        expect(absUrl('/admin/x', 'https://site.test',),).toBe('https://site.test/admin/x',);
        expect(absUrl('javascript:alert(1)', 'https://site.test',),).toBeNull();
        expect(periodText('2026-11-01T00:00:00Z', '2026-11-08T00:00:00Z', 'UTC',),).toBe('Nov 1, 2026 – Nov 7, 2026',);
    },);

    it('renders the email with escaped content and the priorities first', () => {
        const item = { key: 'x:1', entityType: 'x', entityId: '1', title: 'T', from: 'Ann', at: '2026-11-02T00:00:00Z', url: '/admin/x/1', excerpt: 'e', gist: '<b>Tip</b> about fraud', actions: ['Call Ann',], priority: 5 as const, category: 'Tip', };
        const d: NotificationDigest = {
            id: 'd1', frequency: 'weekly', trigger: 'schedule', from: '2026-11-01T00:00:00Z', to: '2026-11-08T00:00:00Z', status: 'ready',
            headline: 'One urgent tip', itemCount: 1, urgentCount: 1, createdAt: '', emailedAt: null, emailCount: 0, error: null,
            data: {
                v: 1, from: '2026-11-01T00:00:00Z', to: '2026-11-08T00:00:00Z', total: 1, omitted: 0, headline: 'One urgent tip',
                priorities: [{ key: 'x:1', why: 'Call Ann today', },],
                groups: [{ key: 'form:tips', kind: 'form', label: 'Tips', url: null, count: 1, summary: 'One tip', items: [item,], },],
                ai: { status: 'ok', error: null, provider: 'broker', pool: 'summaries', generated: 1, reused: 0, missing: 0, },
            },
        };
        const html = renderDigestEmail(d, { siteName: 'Site', siteUrl: 'https://site.test', logoUrl: null, } as never, { viewUrl: 'https://site.test/v', settingsUrl: 'https://site.test/s', origin: 'https://site.test', tz: 'UTC', },);
        expect(html,).toContain('&lt;b&gt;Tip&lt;/b&gt; about fraud',);
        expect(html.indexOf('Needs attention',),).toBeLessThan(html.indexOf('One tip',),);
        expect(html,).toContain('https://site.test/admin/x/1',);
        expect(html,).toContain('Call Ann today',);
    },);
},);

/**
 * /api/v1/notification-digests — Settings → Notifications → Digests (staff
 * tier + `notifications.digests:view|manage`). Service: services/notificationDigests.
 */
import { z, } from 'zod';
import type { Response, } from 'express';
import type {
    AssertCompatible,
    NotificationDigestCreateBody,
    NotificationDigestSettingsBody,
    NotificationDigestsQuery,
} from '@sitesurge/types';
import { defineRoute, reply, } from '../api/defineRoute';
import { viewerOf, } from '../services/discussions';
import * as digests from '../services/notificationDigests';
import * as permissions from '../services/permissions';

const VIEW = 'notifications.digests:view';
const MANAGE = 'notifications.digests:manage';

type Viewer = Parameters<typeof viewerOf>[0];
const allow = async (user: Viewer, apiKey: unknown, key: string,): Promise<void> => {
    if (apiKey && !user?.id) return;
    await permissions.requirePermission(viewerOf(user,), key,);
};

const when = z.string().max(40,).regex(/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/,);

const settingsBody = z.object({
    digest: z.object({
        enabled: z.boolean(),
        frequency: z.enum(['daily', 'weekly', 'monthly',],),
        weekday: z.number().int(),
        monthDay: z.number().int(),
        hour: z.number().int(),
        timezone: z.string().max(64,),
        forms: z.boolean(),
        formIds: z.array(z.string().max(64,),).max(200,),
        messages: z.boolean(),
        notifications: z.boolean(),
        notificationTypes: z.array(z.string().max(64,),).max(100,),
        maxItems: z.number().int(),
        aiPool: z.string().max(64,),
        resummarize: z.boolean(),
    },).partial().optional(),
    email: z.object({
        enabled: z.boolean(),
        recipients: z.array(z.string().max(254,),).max(100,),
        recipientMode: z.enum(['augment', 'override',],),
    },).partial().optional(),
    retentionDays: z.number().int().min(1,).nullable().optional(),
},) satisfies z.ZodType<NotificationDigestSettingsBody>;

const listQuery = z.object({
    page: z.coerce.number().int().min(1,).optional(),
    limit: z.coerce.number().int().min(1,).max(100,).optional(),
},);
type _AssertList = AssertCompatible<z.infer<typeof listQuery>, NotificationDigestsQuery>;

const createBody = z.object({
    from: when.optional(),
    to: when.optional(),
    email: z.boolean().optional(),
    resummarize: z.boolean().optional(),
},) satisfies z.ZodType<NotificationDigestCreateBody>;

const idParams = z.object({ id: z.string().uuid(), },);

export const notificationDigestRoutes = [
    defineRoute({
        method: 'get', path: '/settings', auth: 'staff',
        summary: 'Digest settings: schedule, sources, AI pool, email, retention.',
        handler: async ({ user, apiKey, },) => {
            await allow(user, apiKey, VIEW,);
            return digests.getSettings();
        },
    },),
    defineRoute({
        method: 'put', path: '/settings', auth: 'staff',
        summary: 'Update the digest settings (digest / email objects merge field by field).',
        input: { body: settingsBody, },
        handler: async ({ body, user, apiKey, audit, },) => {
            await allow(user, apiKey, MANAGE,);
            return digests.updateSettings(body, audit(),);
        },
    },),
    defineRoute({
        method: 'get', path: '/next-range', auth: 'staff',
        summary: 'The period "Generate now" covers by default (since the previous digest) and how many items it holds.',
        handler: async ({ user, apiKey, },) => {
            await allow(user, apiKey, VIEW,);
            return digests.nextRangeInfo();
        },
    },),
    defineRoute({
        method: 'get', path: '/', auth: 'staff',
        summary: 'Stored notification digests, newest first (paginated).',
        input: { query: listQuery, },
        handler: async ({ query, user, apiKey, },) => {
            await allow(user, apiKey, VIEW,);
            const r = await digests.listDigests(query.page, query.limit,);
            return reply(r.data, { meta: { page: r.page, limit: r.limit, total: r.total, totalPages: Math.max(1, Math.ceil(r.total / r.limit,),), }, },);
        },
    },),
    defineRoute({
        method: 'get', path: '/:id', auth: 'staff',
        summary: 'One digest with its stored snapshot.',
        input: { params: idParams, },
        handler: async ({ params, user, apiKey, },) => {
            await allow(user, apiKey, VIEW,);
            return digests.getDigest(params.id,);
        },
    },),
    defineRoute({
        method: 'post', path: '/', auth: 'staff',
        summary: 'Generate a digest now (default: since the previous digest). Returns at once with status "generating" — poll it.',
        input: { body: createBody, },
        handler: async ({ body, user, apiKey, },) => {
            await allow(user, apiKey, MANAGE,);
            return digests.generateDigest({ ...body, trigger: 'manual', createdBy: user?.id ?? null, wait: false, },);
        },
    },),
    defineRoute({
        method: 'post', path: '/:id/send', auth: 'staff',
        summary: 'Email a stored digest to the configured recipients.',
        input: { params: idParams, },
        handler: async ({ params, user, apiKey, },) => {
            await allow(user, apiKey, MANAGE,);
            return digests.sendDigestEmail(await digests.getDigest(params.id,), { manual: true, },);
        },
    },),
    defineRoute({
        method: 'delete', path: '/:id', auth: 'staff',
        summary: 'Delete a stored digest (the summaries and source records are kept).',
        input: { params: idParams, },
        handler: async ({ params, user, apiKey, },) => {
            await allow(user, apiKey, MANAGE,);
            return digests.deleteDigest(params.id,);
        },
    },),
    defineRoute({
        method: 'get', path: '/:id/email', auth: 'staff', raw: true,
        summary: 'The digest rendered as its email (HTML page).',
        input: { params: idParams, },
        handler: async ({ params, user, res, }: { params: { id: string; }; user?: { id?: string; role?: string; }; res: Response; },) => {
            await permissions.requirePermission(viewerOf(user as never,), VIEW,);
            const html = await digests.renderEmailFor(await digests.getDigest(params.id,),);
            res.setHeader('Content-Type', 'text/html; charset=utf-8',);
            res.setHeader('Cache-Control', 'no-store',);
            res.setHeader('X-Robots-Tag', 'noindex',);
            res.send(html,);
        },
    },),
];

import { Router, } from 'express';
import { buildRouter, registerModule, } from '../api/registry';
import { adminChannelRoutes, } from './adminChannel';
import { apiKeysRoutes, } from './apiKeys';
import { permissionsRoutes, } from './permissions';
import { wikiRoutes, } from './wiki';
import { auditRoutes, } from './audit';
import { authRoutes, } from './auth';
import { blockStylesRoutes, } from './blockStyles';
import { campaignsRoutes, } from './campaigns';
import { connectionsRoutes, } from './connections';
import { contactsRoutes, } from './contacts';
import { eventsRoutes, } from './events';
import { geoRoutes, } from './geo';
import { aiRoutes, } from './ai';
import { socialAnalyticsRoutes, } from './socialAnalytics';
import { notificationDigestRoutes, } from './notificationDigests';
import { discussionsRoutes, } from './discussions';
import { commentsRoutes, } from './comments';
import { forumRoutes, } from './forum';
import { galleryRoutes, } from './gallery';
import { membersRoutes, } from './members';
import { dashboardRoutes, } from './dashboard';
import { devRoutes, } from './dev';
import { componentsRoutes, } from './components';
import { entitiesRoutes, } from './entities';
import { fontsRoutes, } from './fonts';
import { formsRoutes, } from './forms';
import { healthRoutes, } from './health';
import { mailingListsRoutes, listsPublicRoutes, } from './mailingLists';
import { mailSendRoutes, } from './mailSend';
import { mailTemplatesRoutes, } from './mailTemplates';
import { repliesRoutes, } from './replies';
import { mailEventsRoutes, } from './mailEvents';
import { mailArchiveRoutes, } from './mailArchive';
import { exportsRoutes, } from './exports';
import { rolesRoutes, subscriptionTiersRoutes, } from './subscriptions';
import { membershipApplicationsRoutes, } from './membershipApplications';
import { mailSchedulesRoutes, } from './mailSchedules';
import { mediaRoutes, } from './media';
import { videoRoutes, } from './video';
import { messagesRoutes, } from './messages';
import { pagesRoutes, } from './pages';
import { paymentsRoutes, } from './payments';
import { postsRoutes, } from './posts';
import { searchRoutes, } from './search';
import { settingsRoutes, } from './settings';
import { shopRoutes, } from './shop';
import { shopProviderRoutes, } from './shopProviders';
import { shopDiscountRoutes, } from './shopDiscounts';
import { affiliateRoutes, } from './affiliates';
import { contributionRoutes, } from './contributions';
import { partnerRoutes, } from './partners';
import { notificationRoutes, } from './notifications';
import { pluginsRoutes, } from './plugins';
import { sitemapRoutes, } from './sitemap';
import { socialRoutes, } from './social';
import { usersRoutes, } from './users';
import { utilsRoutes, } from './utils';

const router = Router();

router.use('/admin-channel', registerModule('admin-channel', adminChannelRoutes, { mountPath: '/api/v1/admin-channel', },),);
router.use('/auth', registerModule('auth', authRoutes, { mountPath: '/api/v1/auth', },),);
router.use('/block-styles', registerModule('block-styles', blockStylesRoutes, { mountPath: '/api/v1/block-styles', },),);
router.use('/pages', registerModule('pages', pagesRoutes, { mountPath: '/api/v1/pages', },),);
router.use('/posts', registerModule('posts', postsRoutes, { mountPath: '/api/v1/posts', },),);
router.use('/campaigns', registerModule('campaigns', campaignsRoutes, { mountPath: '/api/v1/campaigns', },),);
router.use('/connections', registerModule('connections', connectionsRoutes, { mountPath: '/api/v1/connections', },),);
router.use('/payments', registerModule('payments', paymentsRoutes, { mountPath: '/api/v1/payments', },),);
router.use('/forms', registerModule('forms', formsRoutes, { mountPath: '/api/v1/forms', },),);
router.use('/users', registerModule('users', usersRoutes, { mountPath: '/api/v1/users', },),);
router.use('/messages', registerModule('messages', messagesRoutes, { mountPath: '/api/v1/messages', },),);
router.use('/media', registerModule('media', mediaRoutes, { mountPath: '/api/v1/media', },),);
router.use('/video', registerModule('video', videoRoutes, { mountPath: '/api/v1/video', feature: 'video', },),);
router.use('/social', registerModule('social', socialRoutes, { mountPath: '/api/v1/social', },),);
router.use('/settings', registerModule('settings', settingsRoutes, { mountPath: '/api/v1/settings', },),);
router.use('/search', registerModule('search', searchRoutes, { mountPath: '/api/v1/search', },),);
router.use('/utils', registerModule('utils', utilsRoutes, { mountPath: '/api/v1/utils', },),);
router.use('/health', registerModule('health', healthRoutes, { mountPath: '/api/v1/health', },),);
// Legacy alias: /api/v1/sitemap/sitemap.xml + /api/v1/sitemap/admin/...
// The canonical mount (and manifest registration) lives in app.ts at the
// site root + /api/v1; this is a plain router so we don't double-register.
router.use('/sitemap', buildRouter(sitemapRoutes,),);
router.use('/api-keys', registerModule('api-keys', apiKeysRoutes, { mountPath: '/api/v1/api-keys', },),);
router.use('/permissions', registerModule('permissions', permissionsRoutes, { mountPath: '/api/v1/permissions', },),);
router.use('/wiki', registerModule('wiki', wikiRoutes, { mountPath: '/api/v1/wiki', feature: 'wiki', },),);
router.use('/audit', registerModule('audit', auditRoutes, { mountPath: '/api/v1/audit', },),);
router.use('/dashboard', registerModule('dashboard', dashboardRoutes, { mountPath: '/api/v1/dashboard', },),);
router.use('/dev', registerModule('dev', devRoutes, { mountPath: '/api/v1/dev', },),);
router.use('/components', registerModule('components', componentsRoutes, { mountPath: '/api/v1/components', },),);
router.use('/entities', registerModule('entities', entitiesRoutes, { mountPath: '/api/v1/entities', },),);
router.use('/fonts', registerModule('fonts', fontsRoutes, { mountPath: '/api/v1/fonts', },),);
router.use('/mailing-lists', registerModule('mailing-lists', mailingListsRoutes, { mountPath: '/api/v1/mailing-lists', },),);
router.use('/mail-templates', registerModule('mail-templates', mailTemplatesRoutes, { mountPath: '/api/v1/mail-templates', },),);
router.use('/replies', registerModule('replies', repliesRoutes, { mountPath: '/api/v1/replies', },),);
router.use('/mail-events', registerModule('mail-events', mailEventsRoutes, { mountPath: '/api/v1/mail-events', },),);
router.use('/roles', registerModule('roles', rolesRoutes, { mountPath: '/api/v1/roles', },),);
router.use('/subscription-tiers', registerModule('subscription-tiers', subscriptionTiersRoutes, { mountPath: '/api/v1/subscription-tiers', },),);
router.use('/membership-applications', registerModule('membership-applications', membershipApplicationsRoutes, { mountPath: '/api/v1/membership-applications', },),);
router.use('/exports', registerModule('exports', exportsRoutes, { mountPath: '/api/v1/exports', },),);
router.use('/mail-archive', registerModule('mail-archive', mailArchiveRoutes, { mountPath: '/api/v1/mail-archive', feature: 'mailing_lists', },),);
router.use('/mail', registerModule('mail', mailSendRoutes, { mountPath: '/api/v1/mail', },),);
router.use('/mail-schedules', registerModule('mail-schedules', mailSchedulesRoutes, { mountPath: '/api/v1/mail-schedules', feature: 'mailing_lists', },),);
router.use('/lists', registerModule('lists', listsPublicRoutes, { mountPath: '/api/v1/lists', },),);
router.use('/shop/providers', registerModule('shop-providers', shopProviderRoutes, { mountPath: '/api/v1/shop/providers', feature: 'shop', },),);
router.use('/shop/discounts', registerModule('shop-discounts', shopDiscountRoutes, { mountPath: '/api/v1/shop/discounts', feature: 'shop', },),);
router.use('/shop', registerModule('shop', shopRoutes, { mountPath: '/api/v1/shop', feature: 'shop', },),);
// Affiliate program (requires shop) — every route 404s while the feature is off.
router.use('/affiliates', registerModule('affiliates', affiliateRoutes, { mountPath: '/api/v1/affiliates', feature: 'affiliates', },),);
// Contributor payouts (Posts → Settings → Contributions) + the shared Partner Program page.
router.use('/contributions', registerModule('contributions', contributionRoutes, { mountPath: '/api/v1/contributions', feature: 'posts', },),);
router.use('/partners', registerModule('partners', partnerRoutes, { mountPath: '/api/v1/partners', },),);
// In-app notifications (own) + notification channel admin (options, SMS, test).
router.use('/notifications', registerModule('notifications', notificationRoutes, { mountPath: '/api/v1/notifications', },),);
router.use('/plugins', registerModule('plugins', pluginsRoutes, { mountPath: '/api/v1/plugins', feature: 'plugins', },),);
router.use('/contacts', registerModule('contacts', contactsRoutes, { mountPath: '/api/v1/contacts', feature: 'contacts', },),);
// Map pickers: address search + reverse lookup (OpenStreetMap, proxied + cached).
router.use('/geo', registerModule('geo', geoRoutes, { mountPath: '/api/v1/geo', },),);
router.use('/ai', registerModule('ai', aiRoutes, { mountPath: '/api/v1/ai', },),);
router.use('/notification-digests', registerModule('notification-digests', notificationDigestRoutes, { mountPath: '/api/v1/notification-digests', },),);
router.use('/social-analytics', registerModule('social-analytics', socialAnalyticsRoutes, { mountPath: '/api/v1/social-analytics', feature: 'social', },),);
// `feature: 'events'` makes every route here 404 while the module is disabled.
router.use('/events', registerModule('events', eventsRoutes, { mountPath: '/api/v1/events', feature: 'events', },),);
// Discussions: the engine (comment CRUD/moderation, used by Comments AND the
// Forum), the Comments feature's per-item switches, the Forum, and the core
// public member pages. Plan: docs/plans/completed/2026-10-10-comments-and-forum.md
router.use('/discussions', registerModule('discussions', discussionsRoutes, { mountPath: '/api/v1/discussions', feature: 'discussions', },),);
router.use('/comments', registerModule('comments', commentsRoutes, { mountPath: '/api/v1/comments', feature: 'comments', },),);
router.use('/forum', registerModule('forum', forumRoutes, { mountPath: '/api/v1/forum', feature: 'forum', },),);
router.use('/gallery', registerModule('gallery', galleryRoutes, { mountPath: '/api/v1/gallery', feature: 'gallery', },),);
router.use('/members', registerModule('members', membersRoutes, { mountPath: '/api/v1/members', },),);

export default router;

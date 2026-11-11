// packages/cms-client/src/modules/index.ts (grows per batch)
import type { CmsClientCore, } from '../core/client';
import { PostsModule, } from './posts';
import { PagesModule, } from './pages';
import { CampaignsModule, } from './campaigns';
import { FormsModule, } from './forms';
import { MediaModule, } from './media';
import { UsersModule, } from './users';
import { MessagesModule, } from './messages';
import { SocialModule, } from './social';
import { SearchModule, } from './search';
import { UtilsModule, } from './utils';
import { AuditModule, } from './audit';
import { DashboardModule, } from './dashboard';
import { AuthModule, } from './auth';
import { ApiKeysModule, } from './apiKeys';
import { PermissionsModule, } from './permissions';
import { WikiModule, } from './wiki';
import { UiSettingsModule, } from './ui';
import { DiscussionsModule, } from './discussions';
import { CommentsModule, } from './comments';
import { ForumModule, } from './forum';
import { GalleryModule, } from './gallery';
import { MembersModule, } from './members';
import { ConnectionsModule, } from './connections';
import { BlockStylesModule, } from './blockStyles';
import { FontsModule, } from './fonts';
import { DevModule, } from './dev';
import { HealthModule, } from './health';
import { SetupModule, } from './setup';
import { MailingListsModule, } from './mailingLists';
import { MailTemplatesModule, } from './mailTemplates';
import { RepliesModule, } from './replies';
import { MailArchiveModule, } from './mailArchive';
import { ExportsModule, } from './exports';
import { RolesModule, SubscriptionTiersModule, } from './subscriptions';
import { MembershipApplicationsModule, } from './membershipApplications';
import { AffiliatesModule, } from './affiliates';
import { ContributionsModule, } from './contributions';
import { PartnersModule, } from './partners';
import { NotificationsModule, } from './notifications';
import { GeoModule, } from './geo';
import { AiModule, } from './ai';
import { SocialAnalyticsModule, } from './socialAnalytics';
import { NotificationDigestsModule, } from './notificationDigests';
import { MailSendModule, } from './mailSend';
import { PaymentsModule, } from './payments';
import { SettingsModule, } from './settings';
import { ShopModule, } from './shop';
import { ShopProvidersModule, } from './shopProviders';
import { PluginsModule, } from './plugins';
import { FeedModule, } from './feed';
import { SitemapModule, } from './sitemap';
import { ComponentsModule, } from './components';
import { ContentBlockTemplatesModule, EntitiesModule, EntityTypesModule, } from './entities';
import { AdminChannelModule, } from './adminChannel';
import { ContactsModule, } from './contacts';
import { EventsModule, } from './events';

export interface CmsModules {
    posts: PostsModule;
    pages: PagesModule;
    campaigns: CampaignsModule;
    forms: FormsModule;
    media: MediaModule;
    users: UsersModule;
    messages: MessagesModule;
    social: SocialModule;
    search: SearchModule;
    utils: UtilsModule;
    audit: AuditModule;
    dashboard: DashboardModule;
    auth: AuthModule;
    apiKeys: ApiKeysModule;
    permissions: PermissionsModule;
    wiki: WikiModule;
    /** Browser-local UI preferences (localStorage): `cms.ui.get/set/merge/remove`. */
    ui: UiSettingsModule;
    /** Comment engine (Comments + Forum): CRUD, reactions, reports, moderation. */
    discussions: DiscussionsModule;
    /** Comments feature: per-item switches + settings. */
    comments: CommentsModule;
    forum: ForumModule;
    gallery: GalleryModule;
    /** Public member pages. */
    members: MembersModule;
    connections: ConnectionsModule;
    blockStyles: BlockStylesModule;
    fonts: FontsModule;
    dev: DevModule;
    health: HealthModule;
    setup: SetupModule;
    mailingLists: MailingListsModule;
    mailTemplates: MailTemplatesModule;
    replies: RepliesModule;
    mailArchive: MailArchiveModule;
    exports: ExportsModule;
    roles: RolesModule;
    subscriptionTiers: SubscriptionTiersModule;
    membershipApplications: MembershipApplicationsModule;
    affiliates: AffiliatesModule;
    contributions: ContributionsModule;
    partners: PartnersModule;
    notifications: NotificationsModule;
    geo: GeoModule;
    ai: AiModule;
    socialAnalytics: SocialAnalyticsModule;
    notificationDigests: NotificationDigestsModule;
    mailSend: MailSendModule;
    payments: PaymentsModule;
    settings: SettingsModule;
    shop: ShopModule;
    shopProviders: ShopProvidersModule;
    plugins: PluginsModule;
    feed: FeedModule;
    sitemap: SitemapModule;
    components: ComponentsModule;
    entities: EntitiesModule;
    entityTypes: EntityTypesModule;
    contentBlockTemplates: ContentBlockTemplatesModule;
    adminChannel: AdminChannelModule;
    contacts: ContactsModule;
    events: EventsModule;
}

export function assembleModules(core: CmsClientCore,): CmsClientCore & CmsModules {
    // Cast localized to assembly: each namespace is attached to the core
    // instance, which is then surfaced as `CmsClientCore & CmsModules`.
    const c = core as CmsClientCore & Partial<CmsModules>;
    c.posts = new PostsModule(core,);
    c.pages = new PagesModule(core,);
    c.campaigns = new CampaignsModule(core,);
    c.forms = new FormsModule(core,);
    c.media = new MediaModule(core,);
    c.users = new UsersModule(core,);
    c.messages = new MessagesModule(core,);
    c.social = new SocialModule(core,);
    c.search = new SearchModule(core,);
    c.utils = new UtilsModule(core,);
    c.audit = new AuditModule(core,);
    c.dashboard = new DashboardModule(core,);
    // `core.auth` is typed AuthRuntime; AuthModule implements it and wraps
    // the underlying AuthManager, so replacing the public `auth` handle with
    // the module type-checks directly (no cast). Any core call to a member
    // AuthModule failed to forward would now be a compile error.
    c.auth = new AuthModule(core,);
    c.apiKeys = new ApiKeysModule(core,);
    c.permissions = new PermissionsModule(core,);
    c.wiki = new WikiModule(core,);
    c.ui = new UiSettingsModule(core,);
    c.discussions = new DiscussionsModule(core,);
    c.comments = new CommentsModule(core,);
    c.forum = new ForumModule(core,);
    c.gallery = new GalleryModule(core,);
    c.members = new MembersModule(core,);
    c.connections = new ConnectionsModule(core,);
    c.blockStyles = new BlockStylesModule(core,);
    c.fonts = new FontsModule(core,);
    c.dev = new DevModule(core,);
    c.health = new HealthModule(core,);
    c.setup = new SetupModule(core,);
    c.mailingLists = new MailingListsModule(core,);
    c.mailTemplates = new MailTemplatesModule(core,);
    c.replies = new RepliesModule(core,);
    c.mailArchive = new MailArchiveModule(core,);
    c.exports = new ExportsModule(core,);
    c.roles = new RolesModule(core,);
    c.subscriptionTiers = new SubscriptionTiersModule(core,);
    c.membershipApplications = new MembershipApplicationsModule(core,);
    c.affiliates = new AffiliatesModule(core,);
    c.contributions = new ContributionsModule(core,);
    c.partners = new PartnersModule(core,);
    c.notifications = new NotificationsModule(core,);
    c.geo = new GeoModule(core,);
    c.ai = new AiModule(core,);
    c.socialAnalytics = new SocialAnalyticsModule(core,);
    c.notificationDigests = new NotificationDigestsModule(core,);
    c.mailSend = new MailSendModule(core,);
    c.payments = new PaymentsModule(core,);
    c.settings = new SettingsModule(core,);
    c.shop = new ShopModule(core,);
    c.shopProviders = new ShopProvidersModule(core,);
    c.plugins = new PluginsModule(core,);
    c.feed = new FeedModule(core,);
    c.sitemap = new SitemapModule(core,);
    c.components = new ComponentsModule(core,);
    c.entities = new EntitiesModule(core,);
    c.entityTypes = new EntityTypesModule(core,);
    c.contentBlockTemplates = new ContentBlockTemplatesModule(core,);
    c.adminChannel = new AdminChannelModule(core,);
    c.contacts = new ContactsModule(core,);
    c.events = new EventsModule(core,);
    return c as CmsClientCore & CmsModules;
}

export { ROUTE_COVERAGE, INTENTIONALLY_UNEXPOSED, } from './coverage';

export {
    PostsModule, PagesModule, CampaignsModule, FormsModule, MediaModule,
    UsersModule, MessagesModule, SocialModule, SearchModule, UtilsModule, AuditModule, DashboardModule,
    AuthModule, ApiKeysModule, ConnectionsModule, BlockStylesModule, FontsModule,
    DevModule, HealthModule, SetupModule,
    MailingListsModule, MailTemplatesModule, RepliesModule, MailArchiveModule, ExportsModule, RolesModule, SubscriptionTiersModule, MembershipApplicationsModule, AffiliatesModule, ContributionsModule, PartnersModule, NotificationsModule, GeoModule, SocialAnalyticsModule, NotificationDigestsModule, MailSendModule, PaymentsModule,
    SettingsModule, ShopModule, PluginsModule, FeedModule, SitemapModule,
    ComponentsModule,
    EntitiesModule, EntityTypesModule, ContentBlockTemplatesModule,
    AdminChannelModule, ContactsModule,
};

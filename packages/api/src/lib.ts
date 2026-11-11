/**
 * Public programmatic API for `@sitesurge/server`.
 *
 * Embed the Surge CMS backend in your own Node app:
 *
 *   import { createApp, startServer, runMigrations } from '@sitesurge/server';
 *
 *   // (a) just run it (boots DB/Redis/crons, applies migrations, listens):
 *   await startServer();
 *
 *   // (b) or mount the Express app yourself + add custom routes:
 *   const app = createApp('running');
 *   app.use('/webhooks/custom', myRouter);
 *   app.listen(3001);
 *
 * The CLI/runnable entry (`dist/index.js`, used by the systemd unit and the
 * Docker image) is a thin wrapper that just calls `startServer()`.
 */
import fs from 'fs/promises';
import path from 'path';
import { createServer, type Server, } from 'http';
import { createApp, } from './app';
import { config, getConfig, loadConfig, } from './config';
import { closePool, initPool, } from './db/client';
import { runMigrations, } from './db/migrator';
import { cache, } from './services/cache';
import { cronRegistry, } from './services/cron';
import { verifyEmailConfig, } from './services/email';
import { getInstallationState, } from './services/installation';
import { initPrintifyCron, } from './services/printify/cron';
import { initFulfilmentSyncCron, } from './services/shop/fulfilmentSync';
import { initScheduledPublisher, } from './services/scheduledPublisher';
import { initMerchandiseAnnounce, } from './services/shop/merchandiseAnnounceCron';
import { initAffiliatePayouts, } from './services/affiliates/cron';
import { initContributorPayouts, } from './services/contributions/cron';
import { initNotificationSweep, } from './services/notifications/cron';
import { initNotificationDigestCron, } from './services/notificationDigests';
import { initBackupCron, } from './services/backup/cron';
import { initMailScheduleCron, } from './services/mail/scheduleCron';
import { initEventReminderCron, } from './services/events/reminderCron';
import { initSocialCrons, } from './services/socialCrons';
import { logger, } from './utils/logger';
import { assertNoCycles, } from './features/registry';
import { initCluster, processLabel, stopCluster, } from './cluster';

// ─── Re-exported surface for embedders / tooling (e.g. @sitesurge/cli) ─────
export { createApp, type AppMode, } from './app';
export { loadConfig, getConfig, config, } from './config';
export { initPool, closePool, getPool, } from './db/client';
export { runMigrations, } from './db/migrator';
export { runSeed, } from './db/seeder';
export { getInstallationState, } from './services/installation';
export { runInstallation, } from './services/setup/installer';
export { generateJwtSecret, } from './services/setup/orchestrator';
export { postgresTester, } from './services/setup/testers/postgresTester';
export { redisTester, } from './services/setup/testers/redisTester';
export type { InstallInput, } from './services/setup/types';

/**
 * Warm up DB/Redis/crons and apply pending migrations. Called by
 * `startServer` when the instance is already installed ('running' mode).
 *
 * `runOnceOnlyWork` is false in a forked cluster worker. Everything a worker
 * needs to SERVE a request (pool, caches, permissions, entity metadata, plugins)
 * still runs in every process; only the things that must happen exactly once
 * per machine are skipped — schema migrations, core-entity seeding, cron
 * scheduling, and resuming interrupted mail jobs. Running those N times would
 * race the schema and send every scheduled email once per worker.
 */
async function bootRunningMode(
    { runOnceOnlyWork = true, }: { runOnceOnlyWork?: boolean; } = {},
): Promise<void> {
    logger.info('Connecting to database...',);
    initPool();
    logger.info('Database connected',);

    // Apply any pending migrations. Idempotent; feature-tagged migrations are
    // skipped when their feature is disabled, so new feature-scoped migrations
    // land on the next restart once the feature is enabled — no manual CLI step.
    if (runOnceOnlyWork) {
        try {
            const result = await runMigrations();
            if (result.appliedCount > 0) {
                logger.info(`Boot-time migrations applied: ${result.appliedFilenames.join(', ',)}`,);
            }
        } catch (err) {
            logger.error('Boot-time migrations failed', { error: err, },);
            // Don't crash — surface the error and continue serving /health.
        }
    }

    // Register permissions for the core plus every ENABLED feature, so a
    // feature turned on since the last boot has its permissions in the admin.
    // Idempotent, and it never overwrites an operator's edited rule (see
    // registerPermissions).
    try {
        const { registerPermissions, } = await import('./services/permissions/index.js');
        const { permissionsForFeatures, } = await import('./services/permissions/catalog.js');
        const { enabledFeatureKeys, } = await import('./services/settings.js');
        const enabled = await enabledFeatureKeys().catch(() => [] as string[]);
        const { registered, } = await registerPermissions(permissionsForFeatures(enabled,),);
        logger.info(`Registered ${registered} permission(s).`,);
    } catch (err) {
        // A permission catalog that fails to register must not stop the server:
        // every check falls back to its default, which is today's role behaviour.
        logger.warn('Permission registration skipped', { error: err, },);
    }

    // Register the core entity types (idempotent) + warm the EntityManager
    // metadata cache so the generic entity system + template registry resolve.
    try {
        const { seedCoreEntityTypes, } = await import('./entities/coreDescriptors.js');
        const entityManager = await import('./entities/entityManager.js');
        await seedCoreEntityTypes();
        await entityManager.load();
        // Feature-provided entity data layers (e.g. Shop → product media/tags).
        const { isFeatureEnabledServer, } = await import('./services/settings.js');
        // Events → `event` records (tiers, access, next occurrence). Registered
        // whatever the feature state: the type only exists while events is on.
        await import('./services/events/entityProvider.js');
        if (await isFeatureEnabledServer('shop',)) {
            const { registerEntityDataProvider, } = await import('./entities/dataProviders.js');
            const { productEntityProvider, } = await import('./services/shop/productEntityProvider.js');
            registerEntityDataProvider('product', productEntityProvider,);
        }
    } catch (err) {
        logger.warn('Entity registry init skipped', { error: err, },);
    }

    logger.info('Connecting to Redis...',);
    const redisHealthy = await cache.healthCheck();
    if (redisHealthy) logger.info('Redis connected',);
    else logger.warn('Redis connection failed - caching will be disabled',);

    const emailConfigured = await verifyEmailConfig();
    if (!emailConfigured) logger.warn('Email not configured — emails will not be sent',);

    // Warm the Stripe credentials cache (DB-configured keys → env fallback) so
    // the sync `stripeCredentials()` call sites resolve the admin-set keys.
    try {
        const { refreshStripeCredentials, } = await import('./services/payment/credentials.js');
        await refreshStripeCredentials();
    } catch (err) {
        logger.warn(`Stripe credentials warm-up failed (using env fallback): ${(err as Error).message}`,);
    }

    const avatarDir = path.resolve(config.dataDir, 'avatars',);
    await fs.mkdir(avatarDir, { recursive: true, },);
    logger.info(`Data directory: ${path.resolve(config.dataDir,)}`,);

    // Crons: PRIMARY ONLY. Each registered job is a timer, so a forked worker
    // that also scheduled them would publish the same post, sync the same
    // catalogue and send the same merchandise announcement once per process.
    // Nothing else depends on registration, so a worker simply skips it.
    if (runOnceOnlyWork) {
        await initSocialCrons();
        initScheduledPublisher();
        // No-op unless the shop feature is on and auto-send is enabled; the handler
        // checks both, so registration is unconditional and cheap.
        initMerchandiseAnnounce();
        initAffiliatePayouts();
        // Contributor payouts on their schedule (no-op unless enabled in Posts → Settings → Contributions).
        initContributorPayouts();
        initNotificationSweep();
        // Notification digests (Settings → Notifications → Digests): due check hourly.
        initNotificationDigestCron();
        initBackupCron();
        // Sweeps due mailing-list schedules. No-ops when the feature is off.
        initMailScheduleCron();
        // Event reminders. No-ops when the events feature is off.
        initEventReminderCron();
        initPrintifyCron();
        // Order reconcile for the other pull-tracking suppliers. No-op when the shop is off.
        initFulfilmentSyncCron();
        // Original-retention + abandoned-upload sweeps. No-ops when video is off.
        try {
            const { initVideoCrons, } = await import('./services/video/retention.js');
            initVideoCrons();
        } catch (err) {
            logger.warn('Video crons not registered', { error: err, },);
        }
        // Comment/forum counter reconcile. No-op when discussions is off.
        try {
            const { initDiscussionsCron, } = await import('./services/discussions/index.js');
            initDiscussionsCron();
        } catch (err) {
            logger.warn('Discussions cron not registered', { error: err, },);
        }
        // Live-show recordings the host never finished (complete or abort).
        try {
            const { initLiveRecordingCron, } = await import('./services/liveRecordings.js');
            initLiveRecordingCron();
        } catch (err) {
            logger.warn('Live recording cron not registered', { error: err, },);
        }
        // Hand-assigned memberships past their end date (Users → user → Membership).
        try {
            const { initMembershipCrons, } = await import('./services/subscriptionTiers.js');
            initMembershipCrons();
        } catch (err) {
            logger.warn('Membership cron not registered', { error: err, },);
        }
        cronRegistry.startAll();
        logger.info(
            config.cronEnabled
                ? 'Cron jobs started'
                : 'Cron jobs DISABLED (CRON_ENABLED=false) — this instance schedules nothing',
        );
    } else {
        logger.info('Cron jobs not scheduled in this process (cluster worker)',);
    }

    // Load enabled plugins (only when the plugins feature is on — else the
    // `plugins` table doesn't exist yet). Isolated: a bad plugin never crashes boot.
    try {
        const { isFeatureEnabledServer, } = await import('./services/settings.js');
        if (await isFeatureEnabledServer('plugins',)) {
            const { bootPlugins, } = await import('./services/plugins.js');
            await bootPlugins();
        }
    } catch (err) {
        logger.warn('Plugin boot skipped', { error: err, },);
    }

    // Seed the CSP's Google-tag allowances from the saved Analytics ID so the
    // gtag snippet (injected by the SSR) isn't blocked on the first request.
    try {
        const { syncAnalyticsCsp, } = await import('./services/analyticsCsp.js');
        await syncAnalyticsCsp();
    } catch (err) {
        logger.warn('Analytics CSP init skipped', { error: err, },);
    }

    // Resolve the storage provider from the effective media storage settings
    // (env, then Settings → Media → Storage) — every process, since each one
    // serves uploads and its own CSP carries the storage origins.
    try {
        const { refreshStorageProvider, } = await import('./services/storage/index.js');
        await refreshStorageProvider();
    } catch (err) {
        logger.warn('Storage provider init skipped', { error: err, },);
    }

    // Live-show provider origins (WHIP/WHEP hosts) into the CSP — every
    // process, since each one serves pages with its own CSP header.
    try {
        const { syncLiveCsp, } = await import('./services/liveShows.js');
        await syncLiveCsp();
        // A settings save reaches only the worker that handled it; the others
        // would keep serving pages whose CSP blocks the provider (viewers'
        // WHEP fetch refused) until their own next publish/playback call. A
        // cheap periodic re-sync (cached settings read, no-op when unchanged)
        // converges every process within a minute.
        setInterval(() => void syncLiveCsp(), 60_000,).unref();
    } catch (err) {
        logger.warn('Live provider CSP init skipped', { error: err, },);
    }

    // Resume send jobs left 'running' by a previous crash — PRIMARY ONLY.
    //
    // The worker claims recipients atomically (FOR UPDATE SKIP LOCKED), so N
    // resumers would not double-send; they would just compete for the same rows
    // and open N times the SMTP connections for no benefit. One is enough.
    // Video encoder — PRIMARY ONLY (one encode at a time per host; the job
    // lease makes a second encoder host safe later). Idles when the feature is off.
    if (runOnceOnlyWork) {
        try {
            const { startVideoWorker, } = await import('./services/video/worker.js');
            startVideoWorker();
        } catch (err) {
            logger.warn('Video worker not started', { error: err, },);
        }
    }

    if (runOnceOnlyWork) {
        try {
            const { resumeRunningJobs, } = await import('./services/mail/sendWorker.js');
            void resumeRunningJobs();
        } catch (err) {
            logger.warn('Could not start send-job resumer', { error: err, },);
        }
    }
}

/**
 * Boot the Surge CMS server: load config, decide setup-vs-running mode, warm up
 * dependencies, listen, and install graceful-shutdown handlers. Resolves with
 * the underlying `http.Server`. Tolerant by design — a fresh/misconfigured
 * instance still starts (in 'setup' mode) so the wizard is reachable at /setup.
 */
export async function startServer(): Promise<Server> {
    // Fail-fast if the FEATURE_REGISTRY has a dependency cycle (static config).
    assertNoCycles();

    loadConfig();

    // Fork before touching the database. Workers share the listening socket via
    // the primary, which is the only way to use a second core — one Node
    // process runs JavaScript on one thread.
    const role = initCluster(getConfig().clusterWorkers,);
    const isClusterPrimary = role === 'primary';

    const state = await getInstallationState(true,);
    const mode = state.needsSetup ? 'setup' : 'running';
    logger.info(`Boot mode: ${mode} [${processLabel()}]`, { stage: state.stage, blockers: state.blockers, },);

    // Migrations, seeding, cron scheduling and resuming interrupted mail jobs
    // must happen exactly ONCE. Running them in every worker would race the
    // schema and send every scheduled email N times.
    //
    // A forked worker still needs its caches and connection pools warmed, so it
    // runs the same boot with the once-only work skipped.
    if (mode === 'running') {
        try {
            await bootRunningMode({ runOnceOnlyWork: role !== 'worker', },);
        } catch (error) {
            logger.error('Running-mode boot failed; falling back to setup mode', {
                error: (error as Error).message,
            },);
        }
    }

    const cfg = getConfig();

    // The cluster primary must NOT listen. `node:cluster` shares a socket by
    // having the primary own the handle and pass accepted connections down; a
    // primary that also binds the port for itself wins every connection and the
    // workers sit idle. It supervises and runs the crons instead.
    if (isClusterPrimary) {
        logger.info(`Supervising ${cfg.clusterWorkers} worker(s); this process does not serve requests`,);
        installShutdown(null,);
        // Callers expect a Server. This one is deliberately not listening —
        // the workers are.
        return createServer();
    }

    const app = createApp(mode,);
    const server = app.listen(cfg.port, () => {
        logger.info(`Server running on port ${cfg.port}`,);
        logger.info(`Environment: ${cfg.env}`,);
        if (mode === 'setup') {
            logger.info(`Setup wizard: http://localhost:${cfg.port}/setup`,);
        } else {
            logger.info(`API URL: http://localhost:${cfg.port}/api/${cfg.apiVersion}`,);
        }
    },);

    // Admin Channel WebSocket (staff presence) — only once the instance is
    // running (the upgrade handshake needs the DB for auth). Non-fatal.
    if (mode === 'running') {
        try {
            const { attachAdminChannel, } = await import('./services/adminChannel/server.js');
            attachAdminChannel(server,);
        } catch (err) {
            logger.warn('Admin Channel attach skipped', { error: (err as Error).message, },);
        }
        // Live rooms (live-show posts) — same shared upgrade dispatcher.
        try {
            const { attachLiveRooms, } = await import('./services/liveRooms/server.js');
            attachLiveRooms(server,);
        } catch (err) {
            logger.warn('Live rooms attach skipped', { error: (err as Error).message, },);
        }
    }

    installShutdown(server,);

    return server;
}

/**
 * Install signal handlers that close down cleanly.
 *
 * `server` is null in the cluster primary, which supervises rather than
 * listens — it still has crons, a pool and a Redis connection to release, so it
 * needs the same teardown minus the socket handling.
 */
function installShutdown(server: Server | null,): void {
    const openSockets = new Set<import('net').Socket>();
    server?.on('connection', (socket,) => {
        openSockets.add(socket,);
        socket.on('close', () => openSockets.delete(socket,),);
    },);

    let shuttingDown = false;
    const FORCE_EXIT_MS = 3000;

    const shutdown = async (signal: string,): Promise<void> => {
        if (shuttingDown) {
            logger.warn(`Received ${signal} during shutdown — forcing exit`,);
            process.exit(1,);
        }
        shuttingDown = true;
        logger.info(`Received ${signal}, shutting down... [${processLabel()}]`,);

        // Tell the primary to stop treating worker exits as crashes and pass
        // the signal down. Without this its `exit` handler forks a replacement
        // for each worker as it dies and the service never stops.
        stopCluster(signal as NodeJS.Signals,);

        const forceExitTimer = setTimeout(() => {
            logger.error(`Shutdown took longer than ${FORCE_EXIT_MS}ms — forcing exit`,);
            process.exit(1,);
        }, FORCE_EXIT_MS,);
        forceExitTimer.unref();

        try {
            server?.close();
            if (server && typeof (server as unknown as { closeAllConnections?: () => void; }).closeAllConnections === 'function') {
                (server as unknown as { closeAllConnections: () => void; }).closeAllConnections();
            }
            for (const socket of openSockets) socket.destroy();
            openSockets.clear();
            cronRegistry.stopAll();
            // Give a running encode back to the queue (kills ffmpeg, releases
            // the lease) so the next boot resumes it at once.
            try {
                const { stopVideoWorker, } = await import('./services/video/worker.js');
                await stopVideoWorker();
            } catch { /* non-fatal */ }
            // Write out any revision snapshot still inside its settle window,
            // BEFORE the pool closes — otherwise an edit made seconds before a
            // deploy leaves no history entry.
            try {
                const { flushAll, } = await import('./services/revisions.js');
                await flushAll();
            } catch { /* non-fatal: never block shutdown on history */ }
            // Drop this process's presence slice, or its users linger on the
            // roster until the key's TTL expires — which on a rolling restart
            // shows staff who have already gone.
            try {
                const { shutdownPeers, } = await import('./services/adminChannel/peers.js');
                await shutdownPeers();
            } catch { /* presence is a convenience; never block shutdown */ }
            try {
                const { shutdownLiveRooms, } = await import('./services/liveRooms/server.js');
                await shutdownLiveRooms();
            } catch { /* never block shutdown */ }
            await Promise.allSettled([closePool(), cache.close(),],);
            logger.info('Shutdown complete',);
            clearTimeout(forceExitTimer,);
            process.exit(0,);
        } catch (error) {
            logger.error('Error during shutdown', { error, },);
            clearTimeout(forceExitTimer,);
            process.exit(1,);
        }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM',),);
    process.on('SIGINT', () => shutdown('SIGINT',),);
    process.on('SIGHUP', () => shutdown('SIGHUP',),);

    process.on('uncaughtException', (error,) => {
        logger.error('Uncaught exception', { error, },);
        process.exit(1,);
    },);

    process.on('unhandledRejection', (reason,) => {
        logger.error('Unhandled rejection', { reason, },);
    },);
}

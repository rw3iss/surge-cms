import { useSearchParams, } from '@solidjs/router';
import { Component, createResource, createSignal, For, type JSX, onMount, Show, } from 'solid-js';
import { cms, } from '../../../services/cmsClient';
import Toggle from '../common/Toggle';
import FacebookPagePicker from './FacebookPagePicker';
import Tooltip from '../common/Tooltip';
import { CommitInput, FormField, } from '../forms';

/** A credential field that shows a masked read view + "Change" once saved,
 *  and an editable password input otherwise. Keeps the four X OAuth 1.0a
 *  fields (and the others) consistent. */
function SecretField(props: {
    label: string;
    tooltip?: JSX.Element;
    value: () => string;
    setValue: (v: string,) => void;
    hasSaved: boolean;
    masked: string;
    changing: () => boolean;
    setChanging: (v: boolean,) => void;
    placeholder: string;
    help?: string;
},): JSX.Element {
    return (
        <FormField label={props.label} tooltip={props.tooltip}>
            <Show
                when={props.hasSaved && !props.changing()}
                fallback={
                    <input
                        type="password"
                        value={props.value()}
                        onInput={(e,) => props.setValue(e.currentTarget.value,)}
                        placeholder={props.placeholder}
                    />
                }
            >
                <div class="secret-readview">
                    <code class="secret-readview__value">{props.masked}</code>
                    <button
                        type="button"
                        class="ui-button ui-button--sm ui-button--secondary"
                        onClick={() => props.setChanging(true,)}
                    >
                        Change
                    </button>
                </div>
            </Show>
            <Show when={props.help}>
                <span class="form-help">{props.help}</span>
            </Show>
        </FormField>
    );
}

/**
 * Provider connections manager. Relocated from Settings → Connections into the
 * Social hub's Configuration tab. Owns per-provider credential setup, OAuth,
 * enable/auto-publish settings, and the X free/api mode utility.
 */
/** `frank` → `@frank`; `@frank` stays `@frank` (YouTube handles already carry
 *  the @, so blindly prefixing showed `@@frank`). */
function atHandle(name: string | null | undefined,): string {
    const n = (name ?? '').trim();
    return n.startsWith('@',) ? n : `@${n}`;
}

const PROVIDERS = [
    { id: 'instagram', name: 'Instagram', icon: 'IG', oauth: true, },
    { id: 'facebook', name: 'Facebook', icon: 'FB', oauth: false, },
    // TikTok: Login Kit sign-in (basic analytics) + an optional Business API sign-in (upgraded analytics).
    { id: 'tiktok', name: 'TikTok', icon: 'TT', oauth: true, },
    { id: 'patreon', name: 'Patreon', icon: 'PA', oauth: false, },
    { id: 'youtube', name: 'YouTube', icon: 'YT', oauth: false, },
    { id: 'twitter', name: 'Twitter/X', icon: 'TW', oauth: false, },
    // No API sign-in: a public channel URL + an optional owner Live Stream API URL.
    { id: 'rumble', name: 'Rumble', icon: 'RB', oauth: false, },
    // Analytics only: no feed sync, so no Sync now / auto-sync controls.
    { id: 'threads', name: 'Threads', icon: 'TH', oauth: true, analyticsOnly: true, },
];

const ConnectionsPanel: Component = () => {
    const [searchParams, setSearchParams,] = useSearchParams<{ oauth_success: string, oauth_error: string, }>();  // eslint-disable-line
    const [connections, { refetch, },] = createResource(async () => {
        try {
            return await cms.connections.list() as any[];
        } catch {
            return [] as any[];
        }
    },);
    const [editingProvider, setEditingProvider,] = createSignal<string | null>(null,);

    // Inline editor state
    const [enabled, setEnabled,] = createSignal(true,);
    const [autoPublish, setAutoPublish,] = createSignal(false,);
    const [autoPublishCount, setAutoPublishCount,] = createSignal<number | null>(null,);
    const [publishAll, setPublishAll,] = createSignal(false,);
    const [accessToken, setAccessToken,] = createSignal('',);
    const [accessSecret, setAccessSecret,] = createSignal('',);
    const [apiKey, setApiKey,] = createSignal('',);
    /** YouTube channel id — public, so a plain input rather than a SecretField. */
    const [channelId, setChannelId,] = createSignal('',);
    /** Rumble channel (URL, @name or name — resolved on save) + the owner's secret Live Stream API URL. */
    const [rumbleChannel, setRumbleChannel,] = createSignal('',);
    const [rumbleLiveUrl, setRumbleLiveUrl,] = createSignal('',);
    const [changingRumbleLive, setChangingRumbleLive,] = createSignal(false,);
    const [apiSecret, setApiSecret,] = createSignal('',);
    const [appId, setAppId,] = createSignal('',);
    const [appSecret, setAppSecret,] = createSignal('',);
    /** TikTok API for Business app (upgraded analytics) — a second app + sign-in on the TikTok card. */
    const [ttBizAppId, setTtBizAppId,] = createSignal('',);
    const [ttBizAppSecret, setTtBizAppSecret,] = createSignal('',);
    const [ttBizAuthUrl, setTtBizAuthUrl,] = createSignal('',);
    const [twitterMode, setTwitterMode,] = createSignal<'free' | 'api'>('free',);
    /** X analytics (paid reads): opt-in + monthly spend cap in USD ('' = server default). */
    const [xAnalytics, setXAnalytics,] = createSignal(false,);
    const [xAnalyticsCap, setXAnalyticsCap,] = createSignal('',);
    /** The measured X account owns the developer app → own-timeline reads bill at the owned-read rate. */
    const [xOwnedApp, setXOwnedApp,] = createSignal(false,);
    // "Change" toggles a saved-secret read view back to an editable input.
    const [changingApiKey, setChangingApiKey,] = createSignal(false,);
    const [changingApiSecret, setChangingApiSecret,] = createSignal(false,);
    const [changingAccessToken, setChangingAccessToken,] = createSignal(false,);
    const [changingAccessSecret, setChangingAccessSecret,] = createSignal(false,);
    const [connError, setConnError,] = createSignal('',);
    const [connSuccess, setConnSuccess,] = createSignal('',);
    const [oauthLoading, setOauthLoading,] = createSignal(false,);
    const [syncing, setSyncing,] = createSignal<string | null>(null,);

    // Handle OAuth callback params (works on whatever route this mounts).
    onMount(() => {
        if (searchParams.oauth_success) {
            setConnSuccess(`${searchParams.oauth_success} connected successfully!`,);
            refetch();
            setSearchParams({ oauth_success: undefined, },);
        }
        if (searchParams.oauth_error) {
            setConnError(decodeURIComponent(searchParams.oauth_error ?? '',),);
            setSearchParams({ oauth_error: undefined, },);
        }
    },);

    const getConnection = (providerId: string,) => connections()?.find((c: any,) => c.provider === providerId);
    const isOAuthProvider = (providerId: string,) => PROVIDERS.find((p,) => p.id === providerId)?.oauth;

    const startEditing = (providerId: string,) => {
        const conn = getConnection(providerId,);
        setEnabled(conn?.isEnabled !== false,);
        setAutoPublish(conn?.autoPublish || false,);
        setAutoPublishCount(conn?.autoPublishCount || null,);
        setPublishAll(!conn?.autoPublishCount,);
        setAccessToken('',);
        setAccessSecret('',);
        setApiKey('',);
        setApiSecret('',);
        setAppId(conn?.credentials?.appId || '',);
        setAppSecret('',);
        setTtBizAppId(String(conn?.credentials?.businessAppId ?? '',),);
        setTtBizAppSecret('',);
        setTtBizAuthUrl(String(conn?.credentials?.businessAuthUrl ?? '',),);
        setTwitterMode(conn?.settings?.twitterMode === 'api' ? 'api' : 'free',);
        setXAnalytics(conn?.settings?.analytics?.enabled === true,);
        setXAnalyticsCap(conn?.settings?.analytics?.monthlyCapUsd != null ? String(conn.settings.analytics.monthlyCapUsd,) : '',);
        setXOwnedApp(conn?.settings?.analytics?.ownedApp === true,);
        setChangingApiKey(false,);
        setChangingApiSecret(false,);
        setChangingAccessToken(false,);
        setChangingAccessSecret(false,);
        setRumbleChannel('',);
        setRumbleLiveUrl('',);
        setChangingRumbleLive(false,);
        setConnError('',);
        setConnSuccess('',);
        setEditingProvider(providerId,);
    };

    const cancelEditing = () => setEditingProvider(null,);

    // ─── YouTube "Sign in with Google" ───
    /** Signed in with Google (has a refresh token) — the uploads include unlisted videos. */
    const googleSignedIn = (conn: any,) => Boolean(conn?.credentials?.hasRefreshToken,);
    const googleChannels = (conn: any,): Array<{ id: string; title: string; handle: string | null; }> =>
        (conn?.credentials?.oauthChannels as Array<{ id: string; title: string; handle: string | null; }> | undefined) ?? [];
    const youtubeCallbackUrl = () => `${window.location.origin}/api/v1/connections/youtube/oauth/callback`;

    // ─── TikTok: Login Kit (basic) + API for Business (upgraded analytics) ───
    const tiktokCallbackUrl = (key: 'tiktok' | 'tiktok_business',) => `${window.location.origin}/api/v1/connections/${key}/oauth/callback`;
    /** The Business app fields typed on the card (empty secret = keep the saved one). */
    const tiktokBusinessCredentials = (): Record<string, unknown> => ({
        businessAppId: ttBizAppId().trim(),
        businessAuthUrl: ttBizAuthUrl().trim(),
        ...(ttBizAppSecret().trim() ? { businessAppSecret: ttBizAppSecret().trim(), } : {}),
    });
    const tiktokBusinessConnected = (conn: any,) => Boolean(conn?.credentials?.hasBusinessAccessToken && conn?.credentials?.businessId,);
    /** Save the Business app, then start its sign-in. */
    const authorizeTikTokBusiness = async () => {
        const conn = getConnection('tiktok',);
        if (!ttBizAppId().trim() || !(ttBizAppSecret().trim() || conn?.credentials?.hasBusinessAppSecret)) {
            setConnError('Enter the TikTok for Business App ID and Secret first.',);
            return;
        }
        try {
            const credentials = tiktokBusinessCredentials();
            if (conn) await cms.connections.update('tiktok', { credentials, } as any,);
            else await cms.connections.upsert({ provider: 'tiktok', enabled: true, credentials, } as any,);
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Could not save the Business app',);
            return;
        }
        await handleOAuthConnect('tiktok_business',);
    };
    const disconnectTikTokBusiness = async () => {
        if (!confirm('Remove the TikTok Business API sign-in? Basic TikTok stats keep collecting.',)) return;
        try {
            await cms.connections.oauthDisconnect('tiktok_business',);
            setConnSuccess('TikTok Business API sign-in removed.',);
            refetch();
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Could not remove the sign-in',);
        }
    };

    /** Save the Google client id/secret, then go to Google's sign-in. */
    const signInWithGoogle = async () => {
        setConnError('',);
        const conn = getConnection('youtube',);
        if (!appId().trim() || (!appSecret().trim() && !conn?.credentials?.hasAppSecret)) {
            setConnError('Enter the Google OAuth Client ID and Client Secret first.',);
            return;
        }
        try {
            const credentials: Record<string, unknown> = { appId: appId().trim(), };
            if (appSecret().trim()) credentials.appSecret = appSecret().trim();
            if (conn) await cms.connections.update('youtube', { credentials, } as any,);
            else await cms.connections.upsert({ provider: 'youtube', enabled: true, credentials, } as any,);
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Could not save the Google client',);
            return;
        }
        await handleOAuthConnect('youtube',);
    };

    const disconnectGoogle = async () => {
        if (!window.confirm('Remove the Google sign-in? Unlisted videos will no longer sync. A saved API key keeps working for public videos.')) return;
        setConnError('',);
        try {
            await cms.connections.oauthDisconnect('youtube',);
            setConnSuccess('Google sign-in removed.',);
            setChannelId('',);
            refetch();
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Could not remove the sign-in',);
        }
    };

    const handleSaveConnection = async () => {
        const provider = editingProvider();
        if (!provider) return;
        setConnError('',);
        setConnSuccess('',);

        const credentials: Record<string, unknown> = {};

        // A cleared App ID must reach the server: the save MERGES over the stored
        // credentials, so an omitted key keeps the old value. Clearing the id also
        // drops its secret (a secret without its app is useless).
        const hadAppId = Boolean(getConnection(provider,)?.credentials?.appId,);
        const clearApp = hadAppId && !appId().trim();
        if (isOAuthProvider(provider,)) {
            if (appId().trim()) credentials.appId = appId().trim();
            if (appSecret().trim()) credentials.appSecret = appSecret().trim();
            if (clearApp) Object.assign(credentials, { appId: '', appSecret: '', },);
            if (provider === 'tiktok') Object.assign(credentials, tiktokBusinessCredentials(),);
        } else {
            if (accessToken()) credentials.accessToken = accessToken();
            if (accessSecret()) credentials.accessSecret = accessSecret();
            if (apiKey()) credentials.apiKey = apiKey();
            if (channelId().trim()) credentials.channelId = channelId().trim();
            // YouTube: the optional Google OAuth client ("Sign in with Google").
            if (provider === 'youtube') {
                if (appId().trim()) credentials.appId = appId().trim();
                if (appSecret().trim()) credentials.appSecret = appSecret().trim();
                if (clearApp) Object.assign(credentials, { appId: '', appSecret: '', },);
            }
            if (apiSecret()) credentials.apiSecret = apiSecret();
            if (provider === 'rumble') {
                if (rumbleChannel().trim()) credentials.channelUrl = rumbleChannel().trim();
                // Typed → replace; "Change" then left empty → remove.
                if (rumbleLiveUrl().trim()) credentials.liveApiUrl = rumbleLiveUrl().trim();
                else if (changingRumbleLive()) credentials.liveApiUrl = '';
            }
        }

        const data: Record<string, unknown> = {
            provider,
            enabled: enabled(),
            autoPublish: autoPublish(),
            autoPublishCount: publishAll() ? null : (autoPublishCount() || null),
            credentials,
        };
        // X free/api mode lives in the connection settings blob.
        // X analytics opt-in rides there too (the spend counter is a separate key the collector owns).
        if (provider === 'twitter') {
            const cap = Number.parseFloat(xAnalyticsCap(),);
            data.settings = {
                twitterMode: twitterMode(),
                analytics: { enabled: xAnalytics(), ownedApp: xOwnedApp(), ...(Number.isFinite(cap,) && cap >= 0 ? { monthlyCapUsd: cap, } : {}), },
            };
        }

        const conn = getConnection(provider,);
        try {
            if (conn) {
                await cms.connections.update(provider, data as any,);
            } else {
                await cms.connections.upsert(data as any,);
            }
            setConnSuccess('Connection saved.',);
            setEditingProvider(null,);
            // Drop the local draft so the field falls back to what the server
            // stored. It matters for YouTube: type "@frank.scales", and the
            // server saves the resolved UC… id — keeping the draft would show
            // the handle and hide the resolution that just happened.
            setChannelId('',);
            setRumbleChannel('',);
            refetch();
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Failed to save',);
        }
    };

    const handleOAuthConnect = async (provider: string,) => {
        setOauthLoading(true,);
        setConnError('',);

        try {
            const response = await cms.connections.oauthAuthorize(provider,) as { authUrl?: string; };
            if (response?.authUrl) {
                window.location.href = response.authUrl;
            } else {
                setConnError('Failed to start OAuth flow',);
                setOauthLoading(false,);
            }
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Failed to start OAuth flow',);
            setOauthLoading(false,);
        }
    };

    const handleDisconnect = async (provider: string,) => {
        const providerName = PROVIDERS.find((p,) => p.id === provider)?.name || provider;
        if (!confirm(`Disconnect ${providerName}? This will remove the access token and stop auto-refresh.`,)) return;

        try {
            await cms.connections.remove(provider,);
            setConnSuccess(`${providerName} disconnected.`,);
            refetch();
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Failed to disconnect',);
        }
    };

    const handleSyncNow = async (provider: string,) => {
        setSyncing(provider,);
        setConnError('',);
        setConnSuccess('',);
        try {
            const res = await cms.social.sync({ platform: provider as any, },) as { results?: Record<string, number>; };
            const count = res.results?.[provider] ?? 0;
            setConnSuccess(`Synced ${count} post(s) from ${provider}.`,);
            refetch();
        } catch (e) {
            setConnError(e instanceof Error ? e.message : 'Sync failed',);
        } finally {
            setSyncing(null,);
        }
    };

    const formatExpiry = (iso: string | null,) => {
        if (!iso) return null;
        const date = new Date(iso,);
        const days = Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24),);
        if (days < 0) return 'Expired';
        if (days === 0) return 'Expires today';
        return `Expires in ${days} days`;
    };

    return (
        <div class="connections-list">
            <Show when={connSuccess()}>
                <div class="alert alert--success" style={{ 'margin-bottom': '1rem', }}>{connSuccess()}</div>
            </Show>
            <Show when={connError() && !editingProvider()}>
                <div class="alert alert--error" style={{ 'margin-bottom': '1rem', }}>{connError()}</div>
            </Show>
            <For each={PROVIDERS}>
                {(provider,) => {
                    const conn = () => getConnection(provider.id,);
                    const isEditing = () => editingProvider() === provider.id;
                    const isConnected = () => conn()?.isConnected;
                    return (
                        <div
                            class={`connection-card ${isConnected() ? 'connection-card--connected' : ''} ${
                                isEditing() ? 'connection-card--editing' : ''
                            }`}
                        >
                            <div class="connection-card__row">
                                <div class="connection-card__icon">{provider.icon}</div>
                                <div class="connection-card__info">
                                    <div class="connection-card__name">{provider.name}</div>
                                    <div class="connection-card__status">
                                        <Show
                                            when={isConnected()}
                                            fallback={<span class="badge badge--muted">Not connected</span>}
                                        >
                                            <span class="badge badge--success">Connected</span>
                                            <Show when={conn()?.displayName}>
                                                <span class="connection-card__account">{atHandle(conn()?.displayName,)}</span>
                                            </Show>
                                            <Show when={conn()?.credentials?.tokenExpiresAt}>
                                                <span class="connection-card__expiry">
                                                    {formatExpiry(conn()?.credentials?.tokenExpiresAt,)}
                                                </span>
                                            </Show>
                                            <Show when={conn()?.autoPublish}>
                                                <span class="connection-card__auto-publish">
                                                    Auto-sync (every 15 min): {conn()?.autoPublishCount ?
                                                        `last ${conn()?.autoPublishCount}` :
                                                        'all'}
                                                </span>
                                            </Show>
                                        </Show>
                                    </div>
                                </div>
                                <div class="connection-card__actions">
                                    <Show when={!isEditing()}>
                                        <button
                                            class="ui-button ui-button--sm ui-button--secondary"
                                            onClick={() => startEditing(provider.id,)}
                                        >
                                            {conn() ? 'Edit' : 'Setup'}
                                        </button>
                                        <Show when={isConnected()}>
                                            <Show when={!provider.analyticsOnly}>
                                            <button
                                                class="ui-button ui-button--sm"
                                                disabled={syncing() === provider.id}
                                                onClick={() => handleSyncNow(provider.id,)}
                                            >
                                                {syncing() === provider.id ? 'Syncing…' : 'Sync now'}
                                            </button>
                                            </Show>
                                            <button
                                                class="ui-button ui-button--sm ui-button--danger"
                                                onClick={() => handleDisconnect(provider.id,)}
                                            >
                                                Disconnect
                                            </button>
                                        </Show>
                                    </Show>
                                </div>
                            </div>

                            <Show when={isEditing()}>
                                <div class="connection-card__editor">
                                    <Show when={connError()}>
                                        <div class="alert alert--error">{connError()}</div>
                                    </Show>

                                    {/* OAuth providers: App ID + Secret + Authorize button */}
                                    <Show when={provider.oauth} fallback={
                                        <>
                                            <Show when={provider.id === 'twitter'}>
                                                <FormField
                                                    label="Feed mode"
                                                    hint="Free (default): no X API plan needed — add posts by pasting their URLs on the Posts tab (rendered via oEmbed). No composing/publishing to X. API: requires a PAID X API plan — composing posts and auto-syncing your recent posts both consume X API credits. Paid auto-sync reads a Bearer token from the server's TWITTER_BEARER_TOKEN env var."
                                                    class="form-field--block"
                                                >
                                                    <select
                                                        value={twitterMode()}
                                                        onChange={(e,) => setTwitterMode(e.currentTarget.value as 'free' | 'api',)}
                                                    >
                                                        <option value="free">Free (compose / manual capture)</option>
                                                        <option value="api">API (paid Basic tier auto-sync)</option>
                                                    </select>
                                                </FormField>
                                                <Show when={twitterMode() === 'api'}>
                                                        <Toggle
                                                            checked={xAnalytics()}
                                                            onChange={setXAnalytics}
                                                            label="Collect analytics (paid)"
                                                        />
                                                        <FormField
                                                            label="Monthly cap (USD)"
                                                            tooltip="Every X API read costs credits. Paid reads stop for the month once the estimated spend would pass this cap (pasted posts keep the free re-read). Estimate: $0.01 per account read, $0.005 per post read — $0.001 per own-timeline post when the app is owned by this account. Each post is read daily for 30 days, then weekly. Empty = $10."
                                                            hint={(() => {
                                                                const s = conn()?.settings?.analyticsSpend;
                                                                const month = new Date().toISOString().slice(0, 7,);
                                                                return s?.month === month ? `≈$${Number(s.spentUsd || 0,).toFixed(2,)} spent this month` : undefined;
                                                            })()}
                                                        >
                                                            <CommitInput
                                                                type="number"
                                                                min={0}
                                                                step="0.5"
                                                                value={xAnalyticsCap()}
                                                                placeholder="10"
                                                                disabled={!xAnalytics()}
                                                                onCommit={setXAnalyticsCap}
                                                            />
                                                        </FormField>
                                                        <Toggle
                                                            checked={xOwnedApp()}
                                                            onChange={setXOwnedApp}
                                                            disabled={!xAnalytics()}
                                                            label="This account owns the X developer app (owned-read rate)"
                                                        />
                                                </Show>
                                            </Show>
                                            <Show when={provider.id === 'youtube'}>
                                                <div class="connection-card__google">
                                                    <Show
                                                        when={googleSignedIn(conn(),)}
                                                        fallback={
                                                            <>
                                                                <h4>Sign in with Google</h4>
                                                                <p class="form-help">
                                                                    An API key sees only public videos. Signing in as the channel (or a manager of it)
                                                                    also lists its <strong>unlisted</strong> videos. Sign in once — the connection renews itself.
                                                                </p>
                                                                <FormField label="Google OAuth Client ID">
                                                                    <input type="text" value={appId()} onInput={(e,) => setAppId(e.currentTarget.value,)} placeholder="….apps.googleusercontent.com" />
                                                                </FormField>
                                                                <FormField label="Google OAuth Client Secret">
                                                                    <input
                                                                        type="password"
                                                                        value={appSecret()}
                                                                        onInput={(e,) => setAppSecret(e.currentTarget.value,)}
                                                                        placeholder={conn()?.credentials?.hasAppSecret ? 'Secret saved (enter new to replace)' : 'GOCSPX-…'}
                                                                    />
                                                                </FormField>
                                                                <p class="form-help">
                                                                    In Google Cloud → Credentials, add this Authorized redirect URI: <code>{youtubeCallbackUrl()}</code>.
                                                                    Set the OAuth consent screen to "In production", or the sign-in expires after 7 days.
                                                                </p>
                                                                <button
                                                                    type="button"
                                                                    class="ui-button ui-button--sm ui-button--primary"
                                                                    disabled={oauthLoading()}
                                                                    onClick={() => void signInWithGoogle()}
                                                                >
                                                                    {oauthLoading() ? 'Redirecting…' : 'Sign in with Google'}
                                                                </button>
                                                            </>
                                                        }
                                                    >
                                                        <div class={`alert ${conn()?.credentials?.oauthError ? 'alert--error' : 'alert--success'}`}>
                                                            <Show
                                                                when={conn()?.credentials?.oauthError}
                                                                fallback={<>Signed in with Google — unlisted videos are included.</>}
                                                            >
                                                                The Google sign-in stopped working ({String(conn()?.credentials?.oauthError,)}). Reconnect below;
                                                                until then a saved API key is used for public videos.
                                                            </Show>
                                                        </div>
                                                        <FormField label="Channel" hint="The channel to sync — one of the channels this Google account can read.">
                                                            <select
                                                                value={channelId() || String(conn()?.credentials?.channelId ?? '',)}
                                                                onChange={(e,) => setChannelId(e.currentTarget.value,)}
                                                            >
                                                                <For each={googleChannels(conn(),)}>
                                                                    {(c,) => <option value={c.id}>{c.title}{c.handle ? ` (${c.handle})` : ''}</option>}
                                                                </For>
                                                            </select>
                                                        </FormField>
                                                        <div class="u-flex-row" style={{ gap: '0.5rem', 'margin-bottom': '1rem', }}>
                                                            <button type="button" class="ui-button ui-button--sm ui-button--secondary" disabled={oauthLoading()} onClick={() => void handleOAuthConnect('youtube',)}>
                                                                {oauthLoading() ? 'Redirecting…' : 'Reconnect'}
                                                            </button>
                                                            <button type="button" class="ui-button ui-button--sm ui-button--danger" onClick={() => void disconnectGoogle()}>
                                                                Disconnect Google
                                                            </button>
                                                        </div>
                                                    </Show>
                                                </div>
                                            </Show>
                                            <Show when={provider.id === 'rumble'}>
                                                <p class="form-help">
                                                    Rumble has no official API. With the channel alone, its public channel pages are read
                                                    (no sign-in): followers and every recent video with views, likes, comments and reposts.
                                                    Add your <strong>Live Stream API URL</strong> for paid subscribers, follower history and
                                                    live-stream stats (viewers, chat, Rants).
                                                </p>
                                                <FormField
                                                    label="Channel"
                                                    hint="Channel URL (https://rumble.com/c/name), @name or name. It is looked up and saved as the channel URL."
                                                >
                                                    <input
                                                        type="text"
                                                        value={rumbleChannel() || String(conn()?.credentials?.channelUrl ?? '',)}
                                                        onInput={(e,) => setRumbleChannel(e.currentTarget.value,)}
                                                        placeholder="https://rumble.com/c/yourchannel"
                                                    />
                                                </FormField>
                                                <SecretField
                                                    label="Live Stream API URL (optional)"
                                                    tooltip={
                                                        <span>
                                                            Signed in to Rumble as the channel owner, open{' '}
                                                            <a href="https://rumble.com/account/livestream-api" target="_blank" rel="noopener noreferrer">
                                                                rumble.com/account/livestream-api
                                                            </a>
                                                            , create a key and copy the whole URL. It works like a password: anyone with it can read your
                                                            follower and subscriber lists, so it is stored as a secret and never shown again.
                                                        </span>
                                                    }
                                                    value={rumbleLiveUrl}
                                                    setValue={setRumbleLiveUrl}
                                                    hasSaved={Boolean(conn()?.credentials?.hasLiveApiUrl,)}
                                                    masked="https://rumble.com/-livestream-api/••••••••"
                                                    changing={changingRumbleLive}
                                                    setChanging={setChangingRumbleLive}
                                                    placeholder="https://rumble.com/-livestream-api/get-data?key=…"
                                                    help={changingRumbleLive() && conn()?.credentials?.hasLiveApiUrl
                                                        ? 'Paste a new URL, or leave empty and Save to remove it.'
                                                        : undefined}
                                                />
                                            </Show>
                                            <Show
                                                when={provider.id === 'twitter'}
                                                fallback={
                                                    <Show when={provider.id !== 'rumble' && !(provider.id === 'youtube' && googleSignedIn(conn(),))}>
                                                    <>
                                                        <Show when={provider.id === 'youtube'}>
                                                            <h4 class="connection-card__subhead">Or use an API key (public videos only)</h4>
                                                        </Show>
                                                        <SecretField
                                                            label="Access Token"
                                                            value={accessToken}
                                                            setValue={setAccessToken}
                                                            hasSaved={Boolean(conn()?.credentials?.hasAccessToken,)}
                                                            masked={String(conn()?.credentials?.accessToken ?? '',)}
                                                            changing={changingAccessToken}
                                                            setChanging={setChangingAccessToken}
                                                            placeholder="Paste access token"
                                                            help={`API access token for ${provider.name}`}
                                                        />
                                                        <SecretField
                                                            label={provider.id === 'youtube'
                                                                ? 'API Key'
                                                                : 'API Key (optional)'}
                                                            value={apiKey}
                                                            setValue={setApiKey}
                                                            hasSaved={Boolean(conn()?.credentials?.hasApiKey,)}
                                                            masked={String(conn()?.credentials?.apiKey ?? '',)}
                                                            changing={changingApiKey}
                                                            setChanging={setChangingApiKey}
                                                            placeholder="API key if required"
                                                            help={provider.id === 'youtube'
                                                                ? 'A YouTube Data API v3 key is enough to read a channel — no OAuth needed.'
                                                                : undefined}
                                                        />
                                                        {/* Reading a channel needs the key AND the channel id;
                                                            without the id there is nothing to sync. */}
                                                        <Show when={provider.id === 'youtube'}>
                                                            <FormField
                                                                label="Channel ID"
                                                                hint="Channel id, @handle, or channel URL. A handle is looked up and replaced with the channel id when you save."
                                                            >
                                                                <input
                                                                    type="text"
                                                                    value={channelId()
                                                                        || String(conn()?.credentials?.channelId ?? '',)}
                                                                    onInput={(e,) => setChannelId(e.currentTarget.value,)}
                                                                    placeholder="UC… or @handle"
                                                                />
                                                            </FormField>
                                                        </Show>
                                                        <Show when={provider.id === 'facebook' && conn()?.credentials?.hasAccessToken}>
                                                            <FacebookPagePicker onSaved={(msg,) => { setConnSuccess(msg,); void refetch(); }} />
                                                        </Show>
                                                    </>
                                                    </Show>
                                                }
                                            >
                                                {/* X/Twitter OAuth 1.0a — two related pairs, grouped: consumer
                                                    (API Key + Secret) then user token (Access Token + Secret). */}
                                                <SecretField
                                                    label="API Key"
                                                    value={apiKey}
                                                    setValue={setApiKey}
                                                    hasSaved={Boolean(conn()?.credentials?.hasApiKey,)}
                                                    masked={String(conn()?.credentials?.apiKey ?? '',)}
                                                    changing={changingApiKey}
                                                    setChanging={setChangingApiKey}
                                                    placeholder="Consumer / API Key"
                                                />
                                                <SecretField
                                                    label="API Key Secret"
                                                    value={apiSecret}
                                                    setValue={setApiSecret}
                                                    hasSaved={Boolean(conn()?.credentials?.hasApiSecret,)}
                                                    masked="••••••••••"
                                                    changing={changingApiSecret}
                                                    setChanging={setChangingApiSecret}
                                                    placeholder="Consumer / API Key Secret"
                                                />
                                                <SecretField
                                                    label="Access Token"
                                                    tooltip={
                                                        <span>
                                                            Your X app's user Access Token, from{' '}
                                                            <a
                                                                href="https://developer.x.com"
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                            >
                                                                developer.x.com
                                                            </a>{' '}
                                                            → set the app to <strong>Read and Write</strong> → the{' '}
                                                            <strong>Keys &amp; tokens</strong> tab. All four are needed
                                                            to compose (API Key, API Key Secret, Access Token, Access
                                                            Token Secret) — and note X requires a <strong>paid API
                                                            plan</strong> to actually post; the free plan can't publish.
                                                        </span>
                                                    }
                                                    value={accessToken}
                                                    setValue={setAccessToken}
                                                    hasSaved={Boolean(conn()?.credentials?.hasAccessToken,)}
                                                    masked={String(conn()?.credentials?.accessToken ?? '',)}
                                                    changing={changingAccessToken}
                                                    setChanging={setChangingAccessToken}
                                                    placeholder="Paste access token"
                                                />
                                                <SecretField
                                                    label="Access Token Secret"
                                                    value={accessSecret}
                                                    setValue={setAccessSecret}
                                                    hasSaved={Boolean(conn()?.credentials?.hasAccessSecret,)}
                                                    masked="••••••••••"
                                                    changing={changingAccessSecret}
                                                    setChanging={setChangingAccessSecret}
                                                    placeholder="Access Token Secret"
                                                />
                                            </Show>
                                        </>
                                    }>
                                        <Show when={provider.id === 'threads'}>
                                            <p class="form-help">
                                                Analytics only — Threads posts are not added to the public feed. In your Meta app, add the
                                                <strong> Threads API</strong> use case with the <code>threads_basic</code> and{' '}
                                                <code>threads_manage_insights</code> permissions, add this redirect callback URL:{' '}
                                                <code>{`${window.location.origin}/api/v1/connections/threads/oauth/callback`}</code>,
                                                and use the <strong>Threads</strong> app ID and secret (Use cases → Threads API → Settings).
                                            </p>
                                        </Show>
                                        <Show when={provider.id === 'tiktok'}>
                                            <p class="form-help">
                                                <strong>Basic analytics</strong> (followers, likes, every video's views, likes, comments, shares).
                                                At <a href="https://developers.tiktok.com/apps" target="_blank" rel="noopener">developers.tiktok.com</a> create an app,
                                                add <strong>Login Kit</strong> (Web) and the scopes <code>user.info.basic</code>, <code>user.info.profile</code>,{' '}
                                                <code>user.info.stats</code>, <code>video.list</code>, set this redirect URI:{' '}
                                                <code>{tiktokCallbackUrl('tiktok',)}</code>, submit it for review, then paste its Client key and Client secret.
                                            </p>
                                            <FormField label="Client key">
                                                <input
                                                    type="text"
                                                    value={appId()}
                                                    onInput={(e,) => setAppId(e.currentTarget.value,)}
                                                    placeholder="TikTok client key"
                                                />
                                            </FormField>
                                            <FormField label="Client secret">
                                                <input
                                                    type="password"
                                                    value={appSecret()}
                                                    onInput={(e,) => setAppSecret(e.currentTarget.value,)}
                                                    placeholder={conn()?.credentials?.hasAppSecret ? 'Secret saved (enter new to replace)' : 'TikTok client secret'}
                                                />
                                            </FormField>
                                            <Show when={conn()?.credentials?.hasAccessToken}>
                                                <div class={`alert ${conn()?.credentials?.oauthError ? 'alert--error' : 'alert--success'}`}>
                                                    <Show
                                                        when={conn()?.credentials?.oauthError}
                                                        fallback={<>Signed in as {atHandle(conn()?.displayName,)}. The token renews itself on each collection.</>}
                                                    >
                                                        The TikTok sign-in stopped working ({String(conn()?.credentials?.oauthError,)}). Click Reconnect below.
                                                    </Show>
                                                </div>
                                            </Show>

                                            <h4 class="connection-card__subhead">Business API — upgraded analytics (optional)</h4>
                                            <p class="form-help">
                                                Adds watch time, completion rate, reach, profile views, follower history, follower age / gender / country / city,
                                                active hours and traffic sources. Switch the account to a <strong>Business Account</strong> in the TikTok app,
                                                then at <a href="https://business-api.tiktok.com/portal/apps" target="_blank" rel="noopener">business-api.tiktok.com</a> create
                                                a developer app with the <strong>TikTok Accounts</strong> permission (<code>user.insights</code>, <code>video.insights</code>,{' '}
                                                <code>video.list</code>, <code>user.info.*</code>, <code>user.account.type</code>), set its TikTok account holder redirect
                                                URL to <code>{tiktokCallbackUrl('tiktok_business',)}</code>, and paste its App ID and Secret.
                                            </p>
                                            <FormField label="Business App ID">
                                                <input type="text" value={ttBizAppId()} onInput={(e,) => setTtBizAppId(e.currentTarget.value,)} placeholder="TikTok for Business app ID" />
                                            </FormField>
                                            <FormField label="Business App Secret">
                                                <input
                                                    type="password"
                                                    value={ttBizAppSecret()}
                                                    onInput={(e,) => setTtBizAppSecret(e.currentTarget.value,)}
                                                    placeholder={conn()?.credentials?.hasBusinessAppSecret ? 'Secret saved (enter new to replace)' : 'TikTok for Business app secret'}
                                                />
                                            </FormField>
                                            <FormField
                                                label="Authorization URL (optional)"
                                                hint="The app's &quot;TikTok account holder authorization URL&quot; (My Apps → App Detail → Basic Information). Leave empty to use the standard TikTok sign-in URL."
                                            >
                                                <input type="url" value={ttBizAuthUrl()} onInput={(e,) => setTtBizAuthUrl(e.currentTarget.value,)} placeholder="https://www.tiktok.com/v2/auth/authorize?..." />
                                            </FormField>
                                            <Show when={tiktokBusinessConnected(conn(),)}>
                                                <div class={`alert ${conn()?.credentials?.businessOauthError ? 'alert--error' : 'alert--success'}`}>
                                                    <Show
                                                        when={conn()?.credentials?.businessOauthError}
                                                        fallback={<>Business API connected{conn()?.credentials?.businessUsername ? ` as @${String(conn()?.credentials?.businessUsername,)}` : ''}.</>}
                                                    >
                                                        The Business API sign-in stopped working ({String(conn()?.credentials?.businessOauthError,)}). Authorize it again.
                                                    </Show>
                                                </div>
                                            </Show>
                                            <div class="u-flex-row" style={{ gap: '0.5rem', 'margin-bottom': '1rem', }}>
                                                <button type="button" class="ui-button ui-button--sm ui-button--secondary" disabled={oauthLoading()} onClick={() => void authorizeTikTokBusiness()}>
                                                    {oauthLoading() ? 'Redirecting…' : tiktokBusinessConnected(conn(),) ? 'Reconnect Business API' : 'Authorize Business API'}
                                                </button>
                                                <Show when={tiktokBusinessConnected(conn(),)}>
                                                    <button type="button" class="ui-button ui-button--sm ui-button--danger" onClick={() => void disconnectTikTokBusiness()}>
                                                        Remove Business API
                                                    </button>
                                                </Show>
                                            </div>
                                        </Show>
                                        <Show when={provider.id !== 'tiktok'}>
                                        <FormField label="App ID" hint="From your Meta Developer App at developers.facebook.com">
                                            <input
                                                type="text"
                                                value={appId()}
                                                onInput={(e,) => setAppId(e.currentTarget.value,)}
                                                placeholder="Meta App ID"
                                            />
                                        </FormField>
                                        <FormField label="App Secret">
                                            <input
                                                type="password"
                                                value={appSecret()}
                                                onInput={(e,) => setAppSecret(e.currentTarget.value,)}
                                                placeholder={conn()?.credentials?.hasAppSecret ?
                                                    'Secret saved (enter new to replace)' :
                                                    'Meta App Secret'}
                                            />
                                        </FormField>
                                        </Show>
                                        <Show when={isConnected() && provider.id !== 'tiktok'}>
                                            <div class="alert alert--success" style={{ 'margin-bottom': '1rem', }}>
                                                Connected as {atHandle(conn()?.displayName,)}.
                                                Token auto-refreshes every 7 days.
                                                <Show when={conn()?.credentials?.tokenExpiresAt}>
                                                    {' '}{formatExpiry(conn()?.credentials?.tokenExpiresAt,)}.
                                                </Show>
                                            </div>
                                        </Show>
                                        <Show when={!isConnected()}>
                                            <div class="form-help" style={{ 'margin-bottom': '0.75rem', }}>
                                                Save your App ID and Secret first, then click "Authorize" to
                                                connect your {provider.name} account via OAuth.
                                            </div>
                                        </Show>
                                    </Show>

                                    <div class="connection-card__switches">
                                    <div class="form-group">
                                        <Toggle checked={enabled()} onChange={setEnabled} label="Enabled" />
                                    </div>
                                    <Show when={!provider.analyticsOnly}>
                                    <div class="form-group">
                                        <span class="u-flex-row" style={{ 'align-items': 'center', gap: '6px', }}>
                                            <Toggle checked={autoPublish()} onChange={setAutoPublish} label="Sync posts automatically" />
                                            <Tooltip
                                                header="Sync posts automatically"
                                                content="Pull this provider's new posts into the feed every 15 minutes via its read API (up to the count below), so Social blocks in feed mode stay current. Leave off to curate the feed yourself — Sync posts still pulls on demand. Note: X in Free mode ignores this — use Compose / manual capture."
                                            />
                                        </span>
                                    </div>
                                    <Show when={autoPublish()}>
                                        <div class="form-group" style={{ 'padding-left': '1.5rem', }}>
                                            <Toggle
                                                checked={publishAll()}
                                                onChange={(next,) => {
                                                    setPublishAll(next,);
                                                    if (next) setAutoPublishCount(null,);
                                                }}
                                                label="Publish all posts"
                                            />
                                            <Show when={!publishAll()}>
                                                <div style={{ 'margin-top': '0.5rem', }}>
                                                    <label>Number of recent posts</label>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        max="100"
                                                        value={autoPublishCount() || ''}
                                                        onInput={(e,) =>
                                                            setAutoPublishCount(
                                                                parseInt(e.currentTarget.value,) || null,
                                                            )}
                                                        style={{ width: '100px', }}
                                                    />
                                                </div>
                                            </Show>
                                        </div>
                                    </Show>
                                    </Show>
                                    </div>
                                    <div class="form-actions u-flex-row">
                                        <button class="ui-button ui-button--primary ui-button--sm" onClick={handleSaveConnection}>
                                            Save
                                        </button>
                                        <Show when={provider.oauth && (conn()?.credentials?.hasAppSecret || appSecret())}>
                                            <button
                                                class="ui-button ui-button--sm"
                                                style={{ background: '#1877f2', color: '#fff', }}
                                                onClick={() => handleOAuthConnect(provider.id,)}
                                                disabled={oauthLoading()}
                                            >
                                                {oauthLoading() ? 'Redirecting...' :
                                                    provider.id === 'tiktok'
                                                    ? (conn()?.credentials?.hasAccessToken ? 'Reconnect TikTok' : 'Authorize with TikTok')
                                                    : isConnected() ? 'Reconnect' : `Authorize ${provider.name}`}
                                            </button>
                                        </Show>
                                        <button class="ui-button ui-button--secondary ui-button--sm" onClick={cancelEditing}>
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            </Show>
                        </div>
                    );
                }}
            </For>
        </div>
    );
};

export default ConnectionsPanel;

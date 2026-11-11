/**
 * Settings → Notifications: a second tab bar —
 *   Notifications   the channels per notification type (NotificationChannels)
 *   Digests         stored notification digests; `&digest=<id>` opens one
 *   Digest settings schedule, sources, AI, email, retention
 * The view lives in the URL (`?tab=notifications&view=digests&digest=…`), so
 * every view is linkable (the digest email links straight to its digest).
 */
import { useSearchParams, } from '@solidjs/router';
import { type Component, For, lazy, Match, Switch, } from 'solid-js';
import { StableSuspense, } from '../../../components/common/StableSuspense';
import NotificationChannels from './notifications/NotificationChannels';
import './notifications/notificationDigests.scss';

const DigestsList = lazy(() => import('./notifications/NotificationDigestsList'));
const DigestView = lazy(() => import('./notifications/NotificationDigestView'));
const DigestSettings = lazy(() => import('./notifications/NotificationDigestSettings'));

type View = 'channels' | 'digests' | 'digest-settings';

const VIEWS: Array<{ id: View; label: string; }> = [
    { id: 'channels', label: 'Notifications', },
    { id: 'digests', label: 'Digests', },
    { id: 'digest-settings', label: 'Digest settings', },
];

const NotificationsPanel: Component = () => {
    const [params, setParams,] = useSearchParams<{ view?: string; digest?: string; }>();
    const view = (): View => (VIEWS.some((v,) => v.id === params.view) ? params.view as View : 'channels');
    const go = (v: View, digest?: string,) => setParams({ view: v === 'channels' ? undefined : v, digest, },);

    return (
        <div class="notifications-panel">
            <nav class="analytics-nav analytics-nav--static notifications-subnav" aria-label="Notifications">
                <div class="analytics-nav__links">
                    <For each={VIEWS}>
                        {(v,) => (
                            <button
                                type="button"
                                class={`analytics-nav__link${view() === v.id ? ' is-active' : ''}`}
                                aria-current={view() === v.id ? 'page' : undefined}
                                onClick={() => go(v.id,)}
                            >
                                {v.label}
                            </button>
                        )}
                    </For>
                </div>
            </nav>

            <StableSuspense fallback={<p class="form-help-muted">Loading…</p>}>
                <Switch>
                    <Match when={view() === 'channels'}><NotificationChannels /></Match>
                    <Match when={view() === 'digests' && params.digest}>
                        <DigestView id={params.digest!} onBack={() => go('digests',)} onDeleted={() => go('digests',)} />
                    </Match>
                    <Match when={view() === 'digests'}>
                        <DigestsList onOpen={(id,) => go('digests', id,)} onSettings={() => go('digest-settings',)} />
                    </Match>
                    <Match when={view() === 'digest-settings'}><DigestSettings /></Match>
                </Switch>
            </StableSuspense>
        </div>
    );
};

export default NotificationsPanel;

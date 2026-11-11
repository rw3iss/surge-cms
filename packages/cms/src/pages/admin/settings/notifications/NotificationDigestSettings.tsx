/**
 * Settings → Notifications → Digest settings: when digests are made, what they
 * read (forms, contact messages, other notifications), the AI pool, who gets
 * the email and how long digests are kept. One `notification_digest_settings`
 * row (services/notificationDigests/settings.ts).
 */
import {
    DEFAULT_NOTIFICATION_DIGEST_SETTINGS,
    NOTIFICATION_TYPES,
    type NotificationDigestSettings,
} from '@sitesurge/types';
import { type Component, createResource, createSignal, For, Show, } from 'solid-js';
import CollapsibleSection from '../../../../components/admin/common/CollapsibleSection';
import Toggle from '../../../../components/admin/common/Toggle';
import { CommitInput, FormField, } from '../../../../components/admin/forms';
import { useToast, } from '../../../../components/common/toast';
import { cms, } from '../../../../services/cmsClient';
import { isFeatureEnabled, } from '../../../../stores/siteSettings';
import { invalidRecipients, parseRecipients, WEEKDAYS, } from './digestFormat';

type Settings = NotificationDigestSettings;
const clone = (s: Settings,): Settings => JSON.parse(JSON.stringify(s,),) as Settings;
const UNLISTED = new Set(['notification_digest', 'social_analytics_digest',],);

const NotificationDigestSettingsView: Component = () => {
    const toast = useToast();
    const [s, setS,] = createSignal<Settings>(clone(DEFAULT_NOTIFICATION_DIGEST_SETTINGS,),);
    const [saved, setSaved,] = createSignal(JSON.stringify(DEFAULT_NOTIFICATION_DIGEST_SETTINGS,),);
    const [saving, setSaving,] = createSignal(false,);
    const [error, setError,] = createSignal('',);
    const [loaded,] = createResource(async () => {
        const v = await cms.notificationDigests.settings();
        setS(clone(v,),);
        setSaved(JSON.stringify(v,),);
        return v;
    },);
    const [forms,] = createResource(async () => {
        try {
            return (await cms.forms.list({ all: 'true', limit: 100, },)).data;
        } catch {
            return [];
        }
    },);

    const dirty = () => JSON.stringify(s(),) !== saved();
    const setDigest = (p: Partial<Settings['digest']>,) => setS((c,) => ({ ...c, digest: { ...c.digest, ...p, }, }));
    const setEmail = (p: Partial<Settings['email']>,) => setS((c,) => ({ ...c, email: { ...c.email, ...p, }, }));
    const toggleIn = (list: string[], id: string, on: boolean,) => (on ? [...new Set([...list, id,],),] : list.filter((x,) => x !== id));
    const types = () => NOTIFICATION_TYPES.filter((t,) => !UNLISTED.has(t.key,) && (!t.feature || isFeatureEnabled(t.feature,)));
    const badRecipients = () => invalidRecipients(s().email.recipients,);

    const save = async () => {
        if (badRecipients().length) {
            setError(`Not an email address: ${badRecipients().join(', ',)}`,);
            return;
        }
        setSaving(true,);
        setError('',);
        try {
            const v = await cms.notificationDigests.updateSettings({ digest: s().digest, email: s().email, retentionDays: s().retentionDays, },);
            setS(clone(v,),);
            setSaved(JSON.stringify(v,),);
            toast.success('Digest settings saved',);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save the settings.',);
        } finally {
            setSaving(false,);
        }
    };

    const hours = Array.from({ length: 24, }, (_, h,) => h);
    const days = Array.from({ length: 28, }, (_, i,) => i + 1);

    return (
        <section class="notif-digest-settings">
            <div class="admin-header">
                <h2 class="settings-subheading">Digest settings</h2>
                <div class="admin-header__actions">
                    <button type="button" class="ui-button ui-button--secondary ui-button--sm" disabled={!dirty() || saving()} onClick={() => { setS(clone(JSON.parse(saved(),),),); setError('',); }}>
                        Revert
                    </button>
                    <button type="button" class="ui-button ui-button--primary" disabled={!dirty() || saving() || loaded.loading} onClick={() => void save()}>
                        {saving() ? 'Saving…' : 'Save digest settings'}
                    </button>
                </div>
            </div>
            <p class="form-help-muted">
                A notification digest gathers every form submission, contact message and other notification since the previous digest,
                has the AI summarize each one into cliff notes (gist, what to do, priority), and puts the most important first.
            </p>
            <Show when={error()}><div class="alert alert--error">{error()}</div></Show>
            <Show when={loaded.error}><div class="alert alert--error">Could not load the settings: {(loaded.error as Error)?.message}</div></Show>

            <Show when={loaded()} fallback={<Show when={!loaded.error}><p class="form-help-muted">Loading…</p></Show>}>
                <CollapsibleSection title="Schedule" description="When a digest is made. Each one covers everything since the previous digest." defaultOpen>
                    <Toggle
                        checked={s().digest.enabled}
                        onChange={(v,) => setDigest({ enabled: v, },)}
                        label="Make digests on a schedule"
                        hint={s().digest.enabled ? undefined : 'Off — you can still generate one on the Digests tab.'}
                    />
                    <div class="admin-form-row">
                        <FormField label="Frequency">
                            <select value={s().digest.frequency} onChange={(e,) => setDigest({ frequency: e.currentTarget.value as Settings['digest']['frequency'], },)}>
                                <option value="daily">Daily</option>
                                <option value="weekly">Weekly</option>
                                <option value="monthly">Monthly</option>
                            </select>
                        </FormField>
                        <Show when={s().digest.frequency === 'weekly'}>
                            <FormField label="Day">
                                <select value={String(s().digest.weekday,)} onChange={(e,) => setDigest({ weekday: Number(e.currentTarget.value,), },)}>
                                    <For each={WEEKDAYS}>{(d, i,) => <option value={i()}>{d}</option>}</For>
                                </select>
                            </FormField>
                        </Show>
                        <Show when={s().digest.frequency === 'monthly'}>
                            <FormField label="Day of month" hint="1–28, so every month has it.">
                                <select value={String(s().digest.monthDay,)} onChange={(e,) => setDigest({ monthDay: Number(e.currentTarget.value,), },)}>
                                    <For each={days}>{(d,) => <option value={d}>{d}</option>}</For>
                                </select>
                            </FormField>
                        </Show>
                        <FormField label="Time">
                            <select value={String(s().digest.hour,)} onChange={(e,) => setDigest({ hour: Number(e.currentTarget.value,), },)}>
                                <For each={hours}>{(h,) => <option value={h}>{`${h}:00`}</option>}</For>
                            </select>
                        </FormField>
                        <FormField label="Time zone" hint="IANA name, e.g. America/New_York.">
                            <CommitInput value={s().digest.timezone} placeholder="America/New_York" onCommit={(v,) => setDigest({ timezone: v.trim() || 'America/New_York', },)} />
                        </FormField>
                    </div>
                </CollapsibleSection>

                <CollapsibleSection title="Sources" description="What a digest reads." defaultOpen>
                    <Toggle
                        checked={s().digest.forms}
                        onChange={(v,) => setDigest({ forms: v, },)}
                        label="Form submissions"
                        hint="Saved submissions (e.g. tips). A form that does not save submissions still appears through its Form submission notification."
                    />
                    <Show when={s().digest.forms}>
                        <FormField label="Forms" hint="None selected = every form.">
                            <div class="notif-digest-settings__toggles">
                                <Show when={(forms() ?? []).length} fallback={<span class="form-help-muted">{forms.loading ? 'Loading forms…' : 'No forms.'}</span>}>
                                    <For each={forms() ?? []}>
                                        {(f,) => (
                                            <Toggle
                                                size="sm"
                                                checked={s().digest.formIds.includes(f.id,)}
                                                onChange={(v,) => setDigest({ formIds: toggleIn(s().digest.formIds, f.id, v,), },)}
                                                label={f.title}
                                            />
                                        )}
                                    </For>
                                </Show>
                            </div>
                        </FormField>
                    </Show>
                    <div>
                        <Toggle checked={s().digest.messages} onChange={(v,) => setDigest({ messages: v, },)} label="Contact messages" hint="Spam is left out." />
                    </div>
                    <div>
                        <Toggle
                            checked={s().digest.notifications}
                            onChange={(v,) => setDigest({ notifications: v, },)}
                            label="Other notifications"
                            hint="Every notification the site sends (new members, orders, comments, reports, …), grouped by type — whether or not anyone receives it."
                        />
                    </div>
                    <Show when={s().digest.notifications}>
                        <FormField label="Notification types" hint="None selected = every type.">
                            <div class="notif-digest-settings__toggles">
                                <For each={types()}>
                                    {(t,) => (
                                        <Toggle
                                            size="sm"
                                            checked={s().digest.notificationTypes.includes(t.key,)}
                                            onChange={(v,) => setDigest({ notificationTypes: toggleIn(s().digest.notificationTypes, t.key, v,), },)}
                                            label={t.label}
                                        />
                                    )}
                                </For>
                            </div>
                        </FormField>
                    </Show>
                </CollapsibleSection>

                <CollapsibleSection title="AI summaries" description="Each item is summarized once and the summary is kept; later digests reuse it." defaultOpen>
                    <div class="admin-form-row">
                        <FormField label="AI pool" hint="The claude-broker pool for the summaries. Without a session there: the analytics pool, the default pool, then the Anthropic API.">
                            <CommitInput value={s().digest.aiPool} placeholder="summaries" onCommit={(v,) => setDigest({ aiPool: v.trim() || 'summaries', },)} />
                        </FormField>
                        <FormField label="Items per digest" hint="The newest are kept (10–2000).">
                            <CommitInput
                                type="number"
                                min={10}
                                max={2000}
                                value={s().digest.maxItems}
                                onCommit={(v,) => setDigest({ maxItems: Math.min(2000, Math.max(10, Math.round(Number(v,) || 300,),),), },)}
                            />
                        </FormField>
                    </div>
                    <Toggle
                        checked={s().digest.resummarize}
                        onChange={(v,) => setDigest({ resummarize: v, },)}
                        label="Summarize every item again"
                        hint="Off (recommended): an item summarized before keeps its summary unless its text changed. On: every digest makes new summaries."
                    />
                </CollapsibleSection>

                <CollapsibleSection title="Email" description="Who gets each scheduled digest by email (an empty digest is not emailed)." defaultOpen>
                    <Toggle checked={s().email.enabled} onChange={(v,) => setEmail({ enabled: v, },)} label="Email each scheduled digest" />
                    <div class="admin-form-row">
                        <FormField label="Recipients" hint="Comma-separated email addresses.">
                            <CommitInput
                                value={s().email.recipients.join(', ',)}
                                placeholder="editor@example.com"
                                onCommit={(v,) => setEmail({ recipients: parseRecipients(v,), },)}
                            />
                        </FormField>
                        <FormField label="Also send to">
                            <select value={s().email.recipientMode} onChange={(e,) => setEmail({ recipientMode: e.currentTarget.value as Settings['email']['recipientMode'], },)}>
                                <option value="augment">These + the "Notification digest" type's email recipients</option>
                                <option value="override">Only these addresses</option>
                            </select>
                        </FormField>
                    </div>
                    <p class="form-help-muted">The "Notification digest" type on the Notifications tab also sends a "digest ready" in-app / desktop / SMS notice.</p>
                </CollapsibleSection>

                <CollapsibleSection title="Retention" description="How long digests are kept. Stored summaries stay.">
                    <div class="admin-form-row">
                        <FormField label="Keep digests for (days)" hint="Empty = forever.">
                            <CommitInput
                                type="number"
                                min={1}
                                value={s().retentionDays ?? ''}
                                onCommit={(v,) => setS((c,) => ({ ...c, retentionDays: String(v,).trim() ? Math.max(1, Math.round(Number(v,),),) : null, }))}
                            />
                        </FormField>
                    </div>
                </CollapsibleSection>
            </Show>
        </section>
    );
};

export default NotificationDigestSettingsView;

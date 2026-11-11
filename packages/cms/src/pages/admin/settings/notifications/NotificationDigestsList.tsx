/**
 * Settings → Notifications → Digests: every stored notification digest,
 * newest first — open one, email it again, delete it, or generate a new one
 * (by default for everything since the previous digest).
 */
import type { NotificationDigestNextRangeResponse, NotificationDigestSummary, } from '@sitesurge/types';
import { type Component, createEffect, createResource, createSignal, For, onCleanup, Show, } from 'solid-js';
import ConfirmModal from '../../../../components/admin/common/ConfirmModal';
import ModalShell from '../../../../components/admin/common/ModalShell';
import Pagination from '../../../../components/admin/common/Pagination';
import Toggle from '../../../../components/admin/common/Toggle';
import { CommitInput, FormField, } from '../../../../components/admin/forms';
import { useToast, } from '../../../../components/common/toast';
import { cms, } from '../../../../services/cmsClient';
import { localDay, rangeLabel, sendResultMessage, when, } from './digestFormat';

const LIMIT = 20;

export const DigestStatus: Component<{ status: NotificationDigestSummary['status']; }> = (p,) => (
    <span class={`digest-status digest-status--${p.status}`}>
        {p.status === 'ready' ? 'Ready' : p.status === 'failed' ? 'Failed' : 'Generating…'}
    </span>
);

/** Local `yyyy-mm-dd` → the ISO instant of that local midnight (`end` = the next midnight). */
const dayToIso = (day: string, end = false,) => {
    const d = new Date(`${day}T00:00:00`,);
    if (end) d.setDate(d.getDate() + 1,);
    return d.toISOString();
};

const GenerateModal: Component<{ onClose: () => void; onDone: (id: string,) => void; defaultResummarize: boolean; }> = (props,) => {
    const toast = useToast();
    const [next,] = createResource<NotificationDigestNextRangeResponse>(() => cms.notificationDigests.nextRange(),);
    const [custom, setCustom,] = createSignal(false,);
    const [from, setFrom,] = createSignal(localDay(new Date(Date.now() - 7 * 86_400_000,),),);
    const [to, setTo,] = createSignal(localDay(new Date(),),);
    const [resummarize, setResummarize,] = createSignal(props.defaultResummarize,);
    const [email, setEmail,] = createSignal(false,);
    const [busy, setBusy,] = createSignal(false,);
    const [error, setError,] = createSignal('',);

    // The custom range starts from the default period, so changing one end keeps the other sensible.
    createEffect(() => {
        const n = next();
        if (!n) return;
        setFrom(localDay(new Date(n.from,),),);
        setTo(localDay(new Date(n.to,),),);
    },);

    /** "7 days" / "5 hours" / "12 minutes" — the default period's length. */
    const span = () => {
        const n = next();
        if (!n) return '';
        const ms = Date.parse(n.to,) - Date.parse(n.from,);
        const unit = (v: number, w: string,) => `${v} ${w}${v === 1 ? '' : 's'}`;
        if (ms >= 86_400_000) return unit(Math.round(ms / 86_400_000,), 'day',);
        if (ms >= 3_600_000) return unit(Math.round(ms / 3_600_000,), 'hour',);
        return unit(Math.max(1, Math.round(ms / 60_000,),), 'minute',);
    };

    const run = async () => {
        if (custom() && (!/^\d{4}-\d{2}-\d{2}$/.test(from(),) || !/^\d{4}-\d{2}-\d{2}$/.test(to(),) || from() > to())) {
            setError('Choose a valid period (from ≤ to).',);
            return;
        }
        setBusy(true,);
        setError('',);
        try {
            const d = await cms.notificationDigests.generate({
                ...(custom() ? { from: dayToIso(from(),), to: dayToIso(to(), true,), } : {}),
                email: email(),
                resummarize: resummarize(),
            },);
            toast.info('Generating the digest…',);
            props.onDone(d.id,);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not generate the digest.',);
        } finally {
            setBusy(false,);
        }
    };

    return (
        <ModalShell open onClose={props.onClose} size="sm" showClose ariaLabel="Generate a notification digest">
            <div class="digests-generate">
                <h2 class="digests-generate__title">Generate a digest</h2>
                <Show when={next()} fallback={<p class="form-help-muted">{next.error ? (next.error as Error).message : 'Checking what is new…'}</p>}>
                    {(n,) => (
                        <p class="notif-digests__explain">
                            By default the digest covers the <strong>last {span()}</strong>
                            {n().previousId ? ' — everything since the previous digest' : ' — no digest yet, so one period of the schedule'}:
                            {' '}<strong>{rangeLabel(n().from, n().to,)}</strong>. That is {n().counts.forms} form submission{n().counts.forms === 1 ? '' : 's'},
                            {' '}{n().counts.messages} contact message{n().counts.messages === 1 ? '' : 's'} and {n().counts.notifications} other
                            notification{n().counts.notifications === 1 ? '' : 's'}. Each one is summarized by the AI into cliff notes; the most
                            important come first.
                        </p>
                    )}
                </Show>
                <Toggle checked={custom()} onChange={setCustom} label="Choose the dates instead" />
                <Show when={custom()}>
                    <div class="admin-form-row">
                        <FormField label="From"><CommitInput type="date" value={from()} onCommit={setFrom} /></FormField>
                        <FormField label="To (included)"><CommitInput type="date" value={to()} onCommit={setTo} /></FormField>
                    </div>
                </Show>
                <Toggle
                    checked={resummarize()}
                    onChange={setResummarize}
                    label="Summarize every item again"
                    hint="Off: items summarized before (e.g. by an earlier digest) reuse their summary. On: new summaries replace them."
                />
                <Toggle checked={email()} onChange={setEmail} label="Also email it to the digest recipients" />
                <Show when={error()}><div class="alert alert--error">{error()}</div></Show>
                <div class="form-actions">
                    <button type="button" class="ui-button ui-button--secondary" onClick={props.onClose} disabled={busy()}>Cancel</button>
                    <button type="button" class="ui-button ui-button--primary" onClick={run} disabled={busy() || (!next() && !custom())}>
                        {busy() ? 'Starting…' : 'Generate'}
                    </button>
                </div>
            </div>
        </ModalShell>
    );
};

const NotificationDigestsList: Component<{ onOpen: (id: string,) => void; onSettings: () => void; }> = (props,) => {
    const toast = useToast();
    const [page, setPage,] = createSignal(1,);
    const [list, { refetch, },] = createResource(page, (p,) => cms.notificationDigests.list({ page: p, limit: LIMIT, },),);
    const [settings,] = createResource(() => cms.notificationDigests.settings().catch(() => null),);
    let poll: ReturnType<typeof setTimeout> | undefined;
    createEffect(() => {
        const l = list();
        clearTimeout(poll,);
        if (l && l.data.some((d,) => d.status === 'generating')) poll = setTimeout(() => refetch(), 5000,);
    },);
    onCleanup(() => clearTimeout(poll,),);
    const [generating, setGenerating,] = createSignal(false,);
    const [toDelete, setToDelete,] = createSignal<NotificationDigestSummary | null>(null,);
    const [deleting, setDeleting,] = createSignal(false,);
    const [sendingId, setSendingId,] = createSignal<string | null>(null,);

    const send = async (d: NotificationDigestSummary,) => {
        setSendingId(d.id,);
        try {
            const m = sendResultMessage(await cms.notificationDigests.send(d.id,),);
            toast[m.kind](m.text,);
            refetch();
        } catch (e) {
            toast.error(`Could not email it: ${(e as Error).message}`,);
        } finally {
            setSendingId(null,);
        }
    };

    const remove = async () => {
        const d = toDelete();
        if (!d) return;
        setDeleting(true,);
        try {
            await cms.notificationDigests.remove(d.id,);
            toast.success('Digest deleted',);
            setToDelete(null,);
            refetch();
        } catch (e) {
            toast.error(`Could not delete it: ${(e as Error).message}`,);
        } finally {
            setDeleting(false,);
        }
    };

    return (
        <section class="notif-digests">
            <div class="notif-digests__bar">
                <Show when={settings()} fallback={<span />}>
                    {(s,) => (
                        <p class="form-help-muted">
                            {s().digest.enabled ? <>Scheduled digests are on ({s().digest.frequency}). </> : <>Scheduled digests are off. </>}
                            <button type="button" class="notif-digests__link" onClick={props.onSettings}>Digest settings →</button>
                        </p>
                    )}
                </Show>
                <button type="button" class="ui-button ui-button--primary ui-button--sm" onClick={() => setGenerating(true,)}>Generate now</button>
            </div>

            <Show when={list()} fallback={<Show when={list.error} fallback={<p class="form-help-muted">Loading…</p>}><div class="alert alert--error">{(list.error as Error)?.message}</div></Show>}>
                {(l,) => (
                    <Show
                        when={l().data.length}
                        fallback={
                            <div class="empty-state digests-page__empty">
                                <h3>No digests yet</h3>
                                <p>
                                    A notification digest is a short "what needs your eye" report: every form submission, contact message and
                                    other notification since the previous digest, each summarized by the AI into cliff notes, the most important first.
                                </p>
                                <p>Press <strong>Generate now</strong> for one right away, or set the schedule in Digest settings.</p>
                            </div>
                        }
                    >
                        <div class="digests-page__table-wrap">
                            <table class="admin-table digests-table">
                                <thead>
                                    <tr>
                                        <th>Period</th>
                                        <th>Type</th>
                                        <th>Status</th>
                                        <th>Items</th>
                                        <th>Headline</th>
                                        <th>Emailed</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    <For each={l().data}>
                                        {(d,) => (
                                            <tr>
                                                <td class="digests-table__period">
                                                    <a href={`?tab=notifications&view=digests&digest=${d.id}`} onClick={(e,) => { e.preventDefault(); props.onOpen(d.id,); }}>
                                                        {rangeLabel(d.from, d.to,)}
                                                    </a>
                                                    <div class="form-help-muted">{when(d.createdAt,)}</div>
                                                </td>
                                                <td>{d.trigger === 'schedule' ? `Scheduled · ${d.frequency}` : 'By hand'}</td>
                                                <td>
                                                    <DigestStatus status={d.status} />
                                                    <Show when={d.status === 'failed' && d.error}><div class="form-help-muted digests-table__error" title={d.error!}>{d.error}</div></Show>
                                                </td>
                                                <td>
                                                    {d.itemCount}
                                                    <Show when={d.urgentCount}><span class="notif-digests__urgent" title="High priority items">{d.urgentCount} high</span></Show>
                                                </td>
                                                <td><div class="digests-table__headline">{d.headline || <span class="form-help-muted">—</span>}</div></td>
                                                <td>
                                                    <Show when={d.emailedAt} fallback={<span class="form-help-muted">—</span>}>
                                                        {d.emailCount} · <span class="form-help-muted">{when(d.emailedAt,)}</span>
                                                    </Show>
                                                </td>
                                                <td class="digests-table__actions">
                                                    <button type="button" class="ui-button ui-button--secondary ui-button--sm" onClick={() => props.onOpen(d.id,)}>View</button>
                                                    <button type="button" class="ui-button ui-button--secondary ui-button--sm" disabled={d.status !== 'ready' || sendingId() === d.id} onClick={() => send(d,)}>
                                                        {sendingId() === d.id ? 'Sending…' : 'Email'}
                                                    </button>
                                                    <button type="button" class="ui-button ui-button--danger ui-button--sm" onClick={() => setToDelete(d,)}>Delete</button>
                                                </td>
                                            </tr>
                                        )}
                                    </For>
                                </tbody>
                            </table>
                        </div>
                        <Pagination page={page()} totalPages={l().meta.totalPages ?? 1} total={l().meta.total} limit={LIMIT} onPageChange={setPage} />
                    </Show>
                )}
            </Show>

            <Show when={generating()}>
                <GenerateModal
                    defaultResummarize={settings()?.digest.resummarize ?? false}
                    onClose={() => setGenerating(false,)}
                    onDone={(id,) => {
                        setGenerating(false,);
                        props.onOpen(id,);
                    }}
                />
            </Show>

            <ConfirmModal
                open={Boolean(toDelete(),)}
                title="Delete this digest?"
                message={toDelete() ? `The digest for ${rangeLabel(toDelete()!.from, toDelete()!.to,)} is deleted. The submissions, messages, notifications and their stored summaries are kept.` : ''}
                confirmLabel="Delete"
                busyLabel="Deleting…"
                loading={deleting()}
                danger
                onConfirm={remove}
                onCancel={() => setToDelete(null,)}
            />
        </section>
    );
};

export default NotificationDigestsList;

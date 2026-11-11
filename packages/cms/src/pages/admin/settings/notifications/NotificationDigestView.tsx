/**
 * One notification digest, rendered from its stored snapshot: the headline,
 * "Needs attention" (the AI's priorities), then every group (a form, the
 * contact messages, a notification type) with its items' cliff notes — the
 * most important first — and a link to each full record.
 */
import type { NotificationDigest, NotificationDigestData, NotificationDigestGroup, NotificationDigestItem, } from '@sitesurge/types';
import { A, } from '@solidjs/router';
import { type Component, createEffect, createMemo, createResource, createSignal, For, onCleanup, Show, } from 'solid-js';
import ConfirmModal from '../../../../components/admin/common/ConfirmModal';
import Toggle from '../../../../components/admin/common/Toggle';
import { useToast, } from '../../../../components/common/toast';
import { cms, } from '../../../../services/cmsClient';
import { priorityLabel, rangeLabel, sendResultMessage, when, } from './digestFormat';
import { DigestStatus, } from './NotificationDigestsList';

const fmtDay = (iso: string,) => new Date(iso,).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', },);

const PriorityPill: Component<{ p: number; }> = (props,) => (
    <span class={`notif-priority notif-priority--${props.p}`}>{priorityLabel(props.p,)}</span>
);

/** An admin link: same-site paths open in the SPA, anything else in a new tab. */
const ItemLink: Component<{ url: string | null; label?: string; }> = (p,) => (
    <Show when={p.url}>
        {(u,) => (u().startsWith('/',)
            ? <A href={u()} class="notif-item__open">{p.label ?? 'Open'}</A>
            : <a href={u()} class="notif-item__open" target="_blank" rel="noopener noreferrer">{p.label ?? 'Open'}</a>)}
    </Show>
);

const Item: Component<{ item: NotificationDigestItem; why?: string; }> = (p,) => (
    <li class={`notif-item notif-item--p${p.item.priority}`}>
        <div class="notif-item__line">
            <Show when={p.item.priority >= 4}><PriorityPill p={p.item.priority} /></Show>
            <span class={p.item.gist ? 'notif-item__gist' : 'notif-item__gist notif-item__gist--raw'} title={p.item.excerpt}>
                {p.item.gist ?? p.item.excerpt}
            </span>
        </div>
        <Show when={p.why || p.item.actions.length}>
            <ul class="notif-item__actions">
                <For each={p.why ? [p.why,] : p.item.actions}>{(a,) => <li>→ {a}</li>}</For>
            </ul>
        </Show>
        <div class="notif-item__meta">
            <Show when={p.item.category}><span class="notif-item__cat">{p.item.category}</span></Show>
            <Show when={p.item.from}><span>{p.item.from}</span></Show>
            <span>{fmtDay(p.item.at,)}</span>
            <ItemLink url={p.item.url} />
        </div>
    </li>
);

const Group: Component<{ group: NotificationDigestGroup; open: boolean; onToggle: () => void; onlyHigh: boolean; }> = (p,) => {
    const items = () => (p.onlyHigh ? p.group.items.filter((i,) => i.priority >= 4) : p.group.items);
    const high = () => p.group.items.filter((i,) => i.priority >= 4).length;
    return (
        <Show when={items().length}>
            <section class={`digest-card notif-group${p.open ? ' is-open' : ''}`}>
                <header class="digest-card__head">
                    <button type="button" class="digest-card__toggle" aria-expanded={p.open} onClick={p.onToggle}>
                        <span class="digest-card__title">{p.group.label} <span class="notif-group__count">{p.group.count}</span></span>
                        <span class="digest-card__chevron" aria-hidden="true">▸</span>
                    </button>
                    <div class="digest-card__aside">
                        <Show when={high()}><span class="notif-digests__urgent">{high()} high</span></Show>
                        <ItemLink url={p.group.url} label="View all" />
                    </div>
                </header>
                <Show when={p.group.summary}><p class="notif-group__summary">{p.group.summary}</p></Show>
                <Show when={p.open}>
                    <ul class="notif-group__items">
                        <For each={items()}>{(i,) => <Item item={i} />}</For>
                    </ul>
                </Show>
            </section>
        </Show>
    );
};

const DigestBody: Component<{ data: NotificationDigestData; }> = (props,) => {
    const byKey = createMemo(() => new Map(props.data.groups.flatMap((g,) => g.items).map((i,) => [i.key, i,]),),);
    const priorities = () => props.data.priorities.map((p,) => ({ why: p.why, item: byKey().get(p.key,), })).filter((x,) => x.item);
    const [onlyHigh, setOnlyHigh,] = createSignal(false,);
    const [open, setOpen,] = createSignal<Record<string, boolean>>({},);
    const isOpen = (k: string,) => open()[k] !== false;
    const setAll = (v: boolean,) => setOpen(Object.fromEntries(props.data.groups.map((g,) => [g.key, v,]),),);
    return (
        <>
            <Show when={priorities().length}>
                <section class="digest-card notif-attention is-open">
                    <header class="digest-card__head"><span class="digest-card__title">Needs attention</span></header>
                    <ul class="notif-group__items">
                        <For each={priorities()}>{(x,) => <Item item={x.item!} why={x.why} />}</For>
                    </ul>
                </section>
            </Show>
            <Show when={props.data.groups.length} fallback={<p class="form-help-muted">Nothing new in this period.</p>}>
                <div class="notif-digest__tools">
                    <Toggle checked={onlyHigh()} onChange={setOnlyHigh} label="Only high priority" size="sm" />
                    <span class="notif-digest__tools-spacer" />
                    <button type="button" class="ui-button ui-button--ghost ui-button--sm" onClick={() => setAll(true,)}>Expand all</button>
                    <button type="button" class="ui-button ui-button--ghost ui-button--sm" onClick={() => setAll(false,)}>Collapse all</button>
                </div>
                <For each={props.data.groups}>
                    {(g,) => <Group group={g} open={isOpen(g.key,)} onlyHigh={onlyHigh()} onToggle={() => setOpen((c,) => ({ ...c, [g.key]: !isOpen(g.key,), }))} />}
                </For>
            </Show>
        </>
    );
};

const NotificationDigestView: Component<{ id: string; onBack: () => void; onDeleted: () => void; }> = (props,) => {
    const toast = useToast();
    const [digest, { refetch, mutate, },] = createResource(() => props.id, (id,) => cms.notificationDigests.digest(id,),);
    let poll: ReturnType<typeof setTimeout> | undefined;
    createEffect(() => {
        const d = digest();
        clearTimeout(poll,);
        if (!d || d.status !== 'generating') return;
        poll = setTimeout(async () => {
            try {
                mutate(await cms.notificationDigests.digest(d.id,),);
            } catch { /* transient — the next tick tries again */ }
        }, 3000,);
    },);
    onCleanup(() => clearTimeout(poll,),);
    const [sending, setSending,] = createSignal(false,);
    const [confirmDelete, setConfirmDelete,] = createSignal(false,);
    const [deleting, setDeleting,] = createSignal(false,);

    const send = async () => {
        setSending(true,);
        try {
            const m = sendResultMessage(await cms.notificationDigests.send(props.id,),);
            toast[m.kind](m.text,);
            refetch();
        } catch (e) {
            toast.error(`Could not email it: ${(e as Error).message}`,);
        } finally {
            setSending(false,);
        }
    };

    const remove = async () => {
        setDeleting(true,);
        try {
            await cms.notificationDigests.remove(props.id,);
            toast.success('Digest deleted',);
            props.onDeleted();
        } catch (e) {
            toast.error(`Could not delete it: ${(e as Error).message}`,);
            setDeleting(false,);
        }
    };

    const aiNote = (d: NotificationDigest,) => {
        const a = d.data?.ai;
        if (!a || a.status === 'skipped') return null;
        const parts = [`${a.generated} summarized now`, `${a.reused} reused`,];
        if (a.missing) parts.push(`${a.missing} without a summary`,);
        return `${parts.join(' · ',)}${a.provider ? ` · ${a.provider}${a.pool ? ` (${a.pool})` : ''}` : ''}`;
    };

    return (
        <section class="digest-view notif-digest">
            <div class="digest-view__toolbar notif-digest__toolbar">
                <button type="button" class="ui-button ui-button--ghost ui-button--sm" onClick={props.onBack}>← All digests</button>
                <span class="notif-digest__tools-spacer" />
                <button type="button" class="ui-button ui-button--secondary ui-button--sm" onClick={() => window.open(cms.notificationDigests.emailUrl(props.id,), '_blank', 'noopener',)}>
                    Open email version
                </button>
                <button type="button" class="ui-button ui-button--secondary ui-button--sm" disabled={sending() || digest()?.status !== 'ready'} onClick={send}>
                    {sending() ? 'Sending…' : 'Email it'}
                </button>
                <button type="button" class="ui-button ui-button--danger ui-button--sm" onClick={() => setConfirmDelete(true,)}>Delete</button>
            </div>

            <Show when={digest()} fallback={<Show when={digest.error} fallback={<p class="form-help-muted">Loading the digest…</p>}><div class="alert alert--error">{(digest.error as Error)?.message}</div></Show>}>
                {(d,) => (
                    <article class="digest-doc">
                        <header class="digest-doc__head">
                            <div class="digest-doc__eyebrow">Notification digest</div>
                            <h2 class="digest-doc__title">{rangeLabel(d().from, d().to,)}</h2>
                            <Show when={d().headline}><p class="notif-digest__headline">{d().headline}</p></Show>
                            <div class="digest-doc__meta">
                                <DigestStatus status={d().status} />
                                <Show when={d().status === 'ready'}>
                                    <span>{d().itemCount} item{d().itemCount === 1 ? '' : 's'}{d().urgentCount ? ` · ${d().urgentCount} high priority` : ''}</span>
                                </Show>
                                <span>{d().trigger === 'schedule' ? `Scheduled (${d().frequency})` : 'Generated by hand'} · {when(d().createdAt,)}</span>
                                <Show when={d().emailedAt}><span>Emailed to {d().emailCount} · {when(d().emailedAt,)}</span></Show>
                                <Show when={aiNote(d(),)}><span>AI: {aiNote(d(),)}</span></Show>
                                <Show when={d().data?.omitted}><span>{d().data!.omitted} older item(s) left out (limit in Digest settings)</span></Show>
                            </div>
                            <Show when={d().error}><div class={`alert ${d().status === 'failed' ? 'alert--error' : 'alert--warning'}`}>{d().error}</div></Show>
                        </header>
                        <Show
                            when={d().data}
                            fallback={
                                <Show when={d().status === 'generating'} fallback={<p class="form-help-muted">This digest has no data.</p>}>
                                    <div class="digest-doc__generating">
                                        <span class="digest-doc__spinner" aria-hidden="true" />
                                        Generating the digest — gathering the submissions, messages and notifications, and summarizing each one (a few minutes for many items)…
                                    </div>
                                </Show>
                            }
                        >
                            {(data,) => <DigestBody data={data()} />}
                        </Show>
                    </article>
                )}
            </Show>

            <ConfirmModal
                open={confirmDelete()}
                title="Delete this digest?"
                message="The digest is deleted. The submissions, messages, notifications and their stored summaries are kept."
                confirmLabel="Delete"
                busyLabel="Deleting…"
                loading={deleting()}
                danger
                onConfirm={remove}
                onCancel={() => setConfirmDelete(false,)}
            />
        </section>
    );
};

export default NotificationDigestView;

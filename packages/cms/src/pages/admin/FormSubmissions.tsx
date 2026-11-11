import { A, useParams, useSearchParams, } from '@solidjs/router';
import { Component, createEffect, createMemo, createResource, createSignal, For, Show, } from 'solid-js';
import { cms, } from '../../services/cmsClient';
import { useToast, } from '../../components/common/toast';
import ConfirmModal from '../../components/admin/common/ConfirmModal';
import CollapsiblePanel from '../../components/admin/common/CollapsiblePanel';
import SubmissionViewModal from '../../components/admin/forms/SubmissionViewModal';
import ReplyActions from '../../components/admin/reply/ReplyActions';
import ReplyHistoryModal from '../../components/admin/reply/ReplyHistoryModal';
import ReplyModal from '../../components/admin/reply/ReplyModal';
import { useReplySummaries, } from '../../components/admin/reply/useReplySummaries';
import AdminTitle from '../../components/admin/common/AdminTitle';
import Checkbox from '../../components/ui/Checkbox';

/** Number-summary tiles (Min/Max/Avg/Median) — shared styles, tokenized
 *  (were four identical inline objects). */
const STAT_TILE_STYLE = {
    padding: '4px 12px',
    background: 'var(--admin-bg-subtle, #f8f9fa)',
    'border-radius': '6px',
    'text-align': 'center',
} as const;
const STAT_LABEL_STYLE = {
    'font-size': '0.75rem',
    color: 'var(--admin-text-muted, #6b7280)',
} as const;

/** Long free-text answers are cut in the table (the full text is in the row's
 *  View modal and the hover title) — one long answer otherwise became a tall,
 *  narrow column that pushed every row off screen. */
const CELL_MAX_CHARS = 150;

function answerText(val: unknown,): string {
    if (val == null || val === '') return '—';
    return Array.isArray(val,) ? val.join(', ',) : String(val,);
}

function truncateCell(text: string,): string {
    return text.length > CELL_MAX_CHARS ? `${text.slice(0, CELL_MAX_CHARS,).trimEnd()}…` : text;
}

/** Column header: the question minus a trailing "(Optional)", which only
 *  widened the column. */
function columnLabel(question: string,): string {
    return String(question ?? '',).replace(/\s*\(optional\)\s*$/i, '',);
}

const FormSubmissions: Component = () => {
    const toast = useToast();
    const params = useParams<{ id: string; }>();

    const [form,] = createResource(() => params.id, async (id,) => {
        try {
            return await cms.forms.getById(id,);
        } catch {
            return null;
        }
    },);

    // Fetch the submissions (up to the API's per-page cap) — feeds both the
    // summary aggregation and the client-paginated table below.
    /** Submissions loaded at once (the API's per-page cap); the CSV export has them all. */
    const LOAD_LIMIT = 500;
    /** Total on the server — more than `LOAD_LIMIT` means this page shows only the newest. */
    const [serverTotal, setServerTotal,] = createSignal(0,);
    const [submissions, { refetch: refetchSubs, },] = createResource(() => params.id, async (id,) => {
        try {
            // `cache: false`: submissions arrive from the public site at any
            // time, so a cached read shows an admin an inbox that is already
            // out of date — and a stale empty list after a delete.
            const res = await cms.forms.listSubmissions(id, { page: 1, limit: LOAD_LIMIT, }, { cache: false, },);
            setServerTotal(res.meta?.total ?? res.data.length,);
            return res.data;
        } catch {
            return [];
        }
    },);

    // CSV of EVERY submission (not only the loaded ones) — the export route is
    // a raw text response, saved through a Blob so the session cookie applies.
    const [exporting, setExporting,] = createSignal(false,);
    const exportCsv = async () => {
        setExporting(true,);
        try {
            const csv = await cms.forms.exportSubmissions(params.id,);
            const url = URL.createObjectURL(new Blob([csv,], { type: 'text/csv;charset=utf-8', },),);
            const a = document.createElement('a',);
            a.href = url;
            a.download = `form-${form()?.slug || params.id}-submissions.csv`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url,), 1000,);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Export failed.',);
        } finally {
            setExporting(false,);
        }
    };

    const formatDate = (d: string,) => new Date(d,).toLocaleString();

    // ── Table pagination (20/page) + selection + delete ────────────────
    const PAGE_SIZE = 20;
    const [page, setPage,] = createSignal(1,);
    const [selectMode, setSelectMode,] = createSignal(false,);
    const [selected, setSelected,] = createSignal<Set<string>>(new Set(),);
    const [pending, setPending,] = createSignal<{ type: 'single'; id: string; } | { type: 'bulk'; } | null>(null,);
    const [deleting, setDeleting,] = createSignal(false,);
    /** The submission open in the read view, with its 1-based list position. */
    const [viewing, setViewing,] = createSignal<{ sub: any; index: number; } | null>(null,);
    /** The submission being replied to (opens the reply modal). */
    const [replyingTo, setReplyingTo,] = createSignal<string | null>(null,);
    const [repliesOf, setRepliesOf,] = createSignal<string | null>(null,);

    const allSubs = createMemo(() => (submissions() || []) as any[],);
    const totalPages = createMemo(() => Math.max(1, Math.ceil(allSubs().length / PAGE_SIZE,),),);
    const pageSubs = createMemo(() => allSubs().slice((page() - 1) * PAGE_SIZE, page() * PAGE_SIZE,),);
    const replies = useReplySummaries('submission', () => pageSubs().map((s: any,) => s.id as string),);

    // `?submission=<id>` (links from notification digests): open that submission once the list is in.
    const [searchParams,] = useSearchParams<{ submission?: string; }>();
    let openedFromLink = false;
    createEffect(() => {
        const id = searchParams.submission;
        const list = allSubs();
        if (!id || openedFromLink || !list.length) return;
        openedFromLink = true;
        const i = list.findIndex((x,) => x.id === id);
        if (i < 0) return;
        setPage(Math.floor(i / PAGE_SIZE,) + 1,);
        setViewing({ sub: list[i], index: i + 1, },);
    },);

    const toggle = (id: string,) =>
        setSelected((prev,) => { const n = new Set(prev,); n.has(id,) ? n.delete(id,) : n.add(id,); return n; },);
    const selectAll = () => setSelected(new Set(allSubs().map((s,) => s.id,),),);
    const deselectAll = () => setSelected(new Set<string>(),);
    const exitSelect = () => { setSelectMode(false,); deselectAll(); };

    const performDelete = async () => {
        const pd = pending();
        if (!pd) return;
        setDeleting(true,);
        try {
            if (pd.type === 'single') {
                await cms.forms.deleteSubmission(params.id, pd.id,);
                setSelected((prev,) => { const n = new Set(prev,); n.delete(pd.id,); return n; },);
                toast.success('Submission deleted.',);
                // The record is gone; leaving its read view open would show a
                // submission that no longer exists.
                if (viewing()?.sub?.id === pd.id) setViewing(null,);
            } else {
                const ids = [...selected(),];
                const res = await cms.forms.bulkDeleteSubmissions(params.id, ids,);
                toast.success(`Deleted ${res.deleted} submission${res.deleted !== 1 ? 's' : ''}.`,);
                exitSelect();
            }
            await refetchSubs();
            if (page() > totalPages()) setPage(totalPages(),);
        } catch (err: any) {
            toast.error(err?.message || 'Delete failed.',);
        } finally {
            setDeleting(false,);
            setPending(null,);
        }
    };

    // Compute summary stats from submissions
    const stats = () => {
        const subs = submissions() || [];
        const questions = form()?.questions || [];
        if (!subs.length || !questions.length) return null;

        return questions.map((q: any,) => {
            const answers = subs
                .map((s: any,) => {
                    const a = (s.answers || []).find((ans: any,) => ans.questionId === q.id);
                    return a?.value;
                },)
                .filter((v: any,) => v !== undefined && v !== null && v !== '',);

            if (['radio', 'checkbox', 'select',].includes(q.type,) && q.options?.length) {
                const counts: Record<string, number> = {};
                q.options.forEach((opt: string,) => counts[opt] = 0);
                answers.forEach((val: any,) => {
                    if (Array.isArray(val,)) val.forEach((v: string,) => { if (counts[v] !== undefined) counts[v]++; });
                    else if (counts[val] !== undefined) counts[val]++;
                },);
                const total = answers.length || 1;
                return {
                    question: q.question,
                    type: 'choice' as const,
                    responses: answers.length,
                    options: Object.entries(counts,).map(([value, count,],) => ({
                        value,
                        count,
                        percentage: Math.round((count as number) / total * 100,),
                    }),),
                };
            }

            if (q.type === 'number') {
                const nums = answers.map(Number,).filter((n: number,) => !isNaN(n,),);
                const sorted = [...nums,].toSorted((a, b,) => a - b);
                return {
                    question: q.question,
                    type: 'number' as const,
                    responses: nums.length,
                    min: sorted[0] ?? 0,
                    max: sorted[sorted.length - 1] ?? 0,
                    avg: nums.length ? (nums.reduce((a: number, b: number,) => a + b, 0,) / nums.length).toFixed(1,) : '0',
                    median: sorted[Math.floor(sorted.length / 2,)] ?? 0,
                };
            }

            return {
                question: q.question,
                type: 'text' as const,
                responses: answers.length,
            };
        },);
    };

    return (
        <div>
            <AdminTitle>Form Submissions</AdminTitle>
            <div class="admin-header">
                <h1>
                    <Show when={form()} fallback="Form Submissions">
                        {form()?.title} — Submissions
                    </Show>
                </h1>
                <div class="admin-header__actions">
                    <Show when={allSubs().length > 0}>
                        <button type="button" class="ui-button ui-button--secondary ui-button--sm" disabled={exporting()} onClick={() => void exportCsv()}>
                            {exporting() ? 'Exporting…' : 'Export CSV'}
                        </button>
                    </Show>
                    <A href={`/admin/forms/${params.id}`} class="ui-button ui-button--secondary ui-button--sm">Edit Form</A>
                    <A href="/admin/forms" class="ui-button ui-button--ghost ui-button--sm">Back to Forms</A>
                </div>
            </div>

            {/* Summary statistics — collapsed by default: the per-submission
                table is what an admin comes here for, and the aggregate pushed
                it below the fold on any form with more than a few questions. */}
            <Show when={stats()}>
                <div style={{ 'margin-bottom': '2rem', }}>
                    <CollapsiblePanel
                        title="Summary"
                        subtitle={`${(submissions() || []).length} submission${(submissions() || []).length !== 1 ? 's' : ''}`}
                    >
                        <For each={stats()!}>
                            {(q: any,) => (
                                <div style={{ 'margin-bottom': '1.5rem', }}>
                                    <h3 style={{ 'font-size': '0.95rem', margin: '0 0 0.5rem', }}>{q.question}</h3>
                                    <span style={{ 'font-size': '0.8rem', color: 'var(--admin-text-muted, #6b7280)', }}>{q.responses} response{q.responses !== 1 ? 's' : ''}</span>

                                    <Show when={q.type === 'choice'}>
                                        <div style={{ 'margin-top': '0.5rem', }}>
                                            <For each={q.options}>
                                                {(opt: any,) => (
                                                    <div class="u-flex-row" style={{ 'margin-bottom': '4px', }}>
                                                        <span style={{ 'min-width': '100px', 'font-size': '0.85rem', }}>{opt.value}</span>
                                                        <div style={{ flex: '1', height: '18px', background: 'var(--admin-bg-subtle, #f0f0f0)', 'border-radius': '4px', overflow: 'hidden', }}>
                                                            <div style={{ width: `${opt.percentage}%`, height: '100%', background: 'var(--site-primary, #3498cf)', 'border-radius': '4px', transition: 'width 0.3s', }} />
                                                        </div>
                                                        <span style={{ 'min-width': '40px', 'text-align': 'right', 'font-size': '0.85rem', 'font-weight': '600', }}>{opt.percentage}%</span>
                                                    </div>
                                                )}
                                            </For>
                                        </div>
                                    </Show>

                                    <Show when={q.type === 'number'}>
                                        <div class="u-flex-row u-gap-md u-flex-wrap" style={{ 'margin-top': '0.5rem', }}>
                                            <For each={[{ label: 'Min', value: q.min, }, { label: 'Max', value: q.max, }, { label: 'Avg', value: q.avg, }, { label: 'Median', value: q.median, },]}>
                                                {(stat,) => (
                                                    <div style={STAT_TILE_STYLE}>
                                                        <div style={STAT_LABEL_STYLE}>{stat.label}</div>
                                                        <div style={{ 'font-weight': '600', }}>{stat.value}</div>
                                                    </div>
                                                )}
                                            </For>
                                        </div>
                                    </Show>

                                    <Show when={q.type === 'text'}>
                                        <div style={{ 'font-size': '0.85rem', color: 'var(--admin-text-muted, #6b7280)', 'margin-top': '0.25rem', }}>
                                            {q.responses} text response{q.responses !== 1 ? 's' : ''}
                                        </div>
                                    </Show>
                                </div>
                            )}
                        </For>
                    </CollapsiblePanel>
                </div>
            </Show>

            {/* Individual submissions table */}
            <Show when={allSubs().length > 0} fallback={
                <div class="empty-state">No submissions yet.</div>
            }>
                <Show when={serverTotal() > allSubs().length}>
                    <p class="form-help-muted" style={{ 'margin-bottom': '0.5rem', }}>
                        Showing the newest {allSubs().length} of {serverTotal()} submissions (and the summary counts only those). Export CSV for all of them.
                    </p>
                </Show>
                {/* Toolbar — bulk-select toggle + bulk actions */}
                <div class="u-flex-row u-gap-sm u-flex-wrap" style={{ 'align-items': 'center', 'margin-bottom': '0.5rem', }}>
                    <Show
                        when={selectMode()}
                        fallback={
                            <button class="ui-button ui-button--secondary ui-button--sm" onClick={() => setSelectMode(true,)}>Edit / select</button>
                        }
                    >
                        <button class="ui-button ui-button--ghost ui-button--sm" onClick={exitSelect}>Done</button>
                        <button class="ui-button ui-button--ghost ui-button--sm" onClick={selectAll} disabled={selected().size === allSubs().length}>Select all</button>
                        <button class="ui-button ui-button--ghost ui-button--sm" onClick={deselectAll} disabled={selected().size === 0}>Deselect all</button>
                        <span style={{ 'font-size': '0.85rem', color: 'var(--admin-text-muted, #6b7280)', }}>{selected().size} selected</span>
                        <button class="ui-button ui-button--danger ui-button--sm" disabled={selected().size === 0} onClick={() => setPending({ type: 'bulk', },)}>
                            Delete selected
                        </button>
                    </Show>
                </div>

                <div class="admin-table-container">
                    <table class="admin-table">
                        <thead>
                            <tr>
                                <Show when={selectMode()}>
                                    <th style={{ width: '32px', }}>
                                        <Checkbox
                                            checked={selected().size > 0 && selected().size === allSubs().length}
                                            onChange={(on,) => on ? selectAll() : deselectAll()}
                                        />
                                    </th>
                                </Show>
                                <th>#</th>
                                <th>Submitted</th>
                                <For each={form()?.questions || []}>
                                    {(q: any,) => <th title={q.question}>{columnLabel(q.question,)}</th>}
                                </For>
                                <th style={{ 'text-align': 'right', }}>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            <For each={pageSubs()}>
                                {(sub: any, idx,) => (
                                    <tr>
                                        <Show when={selectMode()}>
                                            <td>
                                                <Checkbox checked={selected().has(sub.id,)} onChange={() => toggle(sub.id,)} />
                                            </td>
                                        </Show>
                                        <td>{(page() - 1) * PAGE_SIZE + idx() + 1}</td>
                                        <td style={{ 'white-space': 'nowrap', 'font-size': '0.85rem', }}>{formatDate(sub.submittedAt || sub.submitted_at,)}</td>
                                        <For each={form()?.questions || []}>
                                            {(q: any,) => {
                                                const answer = (sub.answers || []).find((a: any,) => a.questionId === q.id);
                                                const full = answerText(answer?.value,);
                                                return (
                                                    <td
                                                        title={full.length > CELL_MAX_CHARS ? full : undefined}
                                                        style={{ 'font-size': '0.85rem', 'max-width': '320px', 'vertical-align': 'top', }}
                                                    >
                                                        {truncateCell(full,)}
                                                    </td>
                                                );
                                            }}
                                        </For>
                                        <td style={{ 'text-align': 'right', 'white-space': 'nowrap', }}>
                                            <button
                                                class="ui-button ui-button--secondary ui-button--sm"
                                                title="View submission"
                                                style={{ 'margin-right': '6px', }}
                                                onClick={() => setViewing({
                                                    sub,
                                                    index: (page() - 1) * PAGE_SIZE + idx() + 1,
                                                },)}
                                            >
                                                View
                                            </button>
<span style={{ 'margin-right': '6px', }}>
                                                <ReplyActions
                                                    source="submission"
                                                    subjectId={sub.id}
                                                    record={{ formId: params.id ?? '', submissionId: sub.id, }}
                                                    summary={replies.get(sub.id,)}
                                                    onChanged={replies.refetch}
                                                />
                                            </span>
                                            <button
                                                class="ui-button ui-button--danger ui-button--sm"
                                                title="Delete submission"
                                                onClick={() => setPending({ type: 'single', id: sub.id, },)}
                                            >
                                                Delete
                                            </button>
                                        </td>
                                    </tr>
                                )}
                            </For>
                        </tbody>
                    </table>
                </div>

                {/* Pager (pages of 20) */}
                <Show when={totalPages() > 1}>
                    <div class="u-flex-row u-gap-sm" style={{ 'align-items': 'center', 'justify-content': 'center', 'margin-top': '1rem', }}>
                        <button class="ui-button ui-button--ghost ui-button--sm" disabled={page() <= 1} onClick={() => setPage((p,) => Math.max(1, p - 1,),)}>← Prev</button>
                        <span style={{ 'font-size': '0.85rem', }}>Page {page()} of {totalPages()}</span>
                        <button class="ui-button ui-button--ghost ui-button--sm" disabled={page() >= totalPages()} onClick={() => setPage((p,) => Math.min(totalPages(), p + 1,),)}>Next →</button>
                    </div>
                </Show>
            </Show>

            <SubmissionViewModal
                open={viewing() !== null}
                form={form() as any}
                submission={viewing()?.sub ?? null}
                index={viewing()?.index}
                onClose={() => setViewing(null,)}
                onDelete={(id,) => setPending({ type: 'single', id, },)}
                onReply={(id,) => setReplyingTo(id,)}
                replyCount={viewing() ? replies.get(viewing()!.sub.id,)?.count ?? 0 : 0}
                onViewReplies={(id,) => setRepliesOf(id,)}
            />

            <Show when={repliesOf()}>
                <ReplyHistoryModal
                    source="submission"
                    subjectId={repliesOf()!}
                    onClose={() => setRepliesOf(null,)}
                    onReplyAgain={() => { setReplyingTo(repliesOf(),); setRepliesOf(null,); }}
                />
            </Show>

            <Show when={replyingTo()}>
                <ReplyModal
                    source="submission"
                    record={{ formId: params.id ?? '', submissionId: replyingTo()!, }}
                    onClose={() => setReplyingTo(null,)}
                    onSent={(to,) => { toast.success(`Reply sent to ${to}.`,); replies.refetch(); }}
                />
            </Show>

            <ConfirmModal
                open={pending() !== null}
                title={pending()?.type === 'bulk' ? 'Delete selected submissions' : 'Delete submission'}
                message={pending()?.type === 'bulk'
                    ? `Permanently delete ${selected().size} selected submission${selected().size !== 1 ? 's' : ''}? This cannot be undone.`
                    : 'Permanently delete this submission? This cannot be undone.'}
                confirmLabel="Delete"
                busyLabel="Deleting…"
                loading={deleting()}
                danger
                onConfirm={performDelete}
                onCancel={() => setPending(null,)}
            />
        </div>
    );
};

export default FormSubmissions;

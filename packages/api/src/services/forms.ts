/**
 * Forms service — form/survey/poll builder + submissions (headless spec).
 *
 * Wraps `repositories/forms.repo`: admin form CRUD + question CRUD,
 * public published listing, slug fetch with auth gating, submission with
 * duplicate-submission + required-field checks, results aggregation, CSV
 * export data, and bulk actions. Owns form cache invalidation. No prior
 * sdk module existed; this is the canonical service. `cms.forms` would
 * re-export it if added to the aggregate.
 *
 * Caching note: the published-forms list and the slug cache are public
 * data — published-only (and the slug cache is only populated for forms
 * that do NOT require auth). No admin shaping touches these caches.
 */
import type { Form, FormQuestion, FormResults, FormSubmission, QuestionResult, } from '@sitesurge/types';
import { formatAnswerValue, } from '@sitesurge/types';
import { NotFoundError, ValidationError, } from '../core/errors';
import * as repo from '../repositories/forms.repo';
import { transaction, } from '../db';
import { uuidOrNull, } from '../utils/uuid';
import { performBulkAction, } from '../utils/bulkActions';
import type { BulkActionResult, } from '../utils/bulkActions';
import { logAudit, } from './audit';
import { cache, CACHE_KEYS, } from './cache';
import { dispatchFormAction, } from './formActions';
import { buildNotification, notifyUser, notifyWith, personLabel, siteBaseUrl, } from './notifications';
import { formAnswersEmailHtml, formAnswersText, } from './formAnswersEmail';
import type { AuditContext, ListResult, PaginationOpts, } from './types';

export type { FormFilters, } from '../repositories/forms.repo';

// ─── Admin reads ──────────────────────────────────────────────────

export async function list(
    filters: repo.FormFilters = {},
    pagination: PaginationOpts = {},
): Promise<ListResult<Form>> {
    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 20;
    const result = await repo.findForms(filters, { page, limit, },);
    return {
        data: result.data,
        meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit,), },
    };
}

/**
 * Clone a form with ALL its questions, sections, settings and on-submit action
 * (the generic deep copy, `entities.copy`). The copy is "<title> (Copy)", a
 * DRAFT with no submissions; its slug gets a free suffix (`-1`, `-2`…).
 */
export async function clone(id: string, ctx: AuditContext,): Promise<Form> {
    const src = await repo.findFormById(id,).catch(() => null);
    if (!src) throw new NotFoundError('Form',);
    const title = `${src.title} (Copy)`.slice(0, 255,);
    const [{ copyRecord, }, entityManager,] = await Promise.all([import('../entities/recordCopy.js'), import('../entities/entityManager.js'),],);
    await entityManager.ready();
    const typeDef = entityManager.requireType('form',);
    // ONE transaction: the deep copy (row + questions, slug suffixed) AND the
    // reset to a fresh draft. Before, the reset ran after the copy committed —
    // a failure there left a PUBLISHED duplicate carrying the source's count.
    const newId = await transaction(async (client,) => {
        const copyId = await copyRecord(client, typeDef, id, { title, },);
        await client.query(
            `UPDATE forms SET status = 'draft', submission_count = 0, closed_at = NULL, created_by = $2, created_at = NOW(), updated_at = NOW() WHERE id = $1`,
            [copyId, uuidOrNull(ctx.userId,),],
        );
        return copyId;
    },);
    await cache.invalidateEntityCache('form',);
    await cache.invalidateFormCache();
    await logAudit({ userId: ctx.userId, action: 'clone', entityType: 'form', entityId: newId, newValues: { from: id, }, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, },);
    const form = await getById(newId,);
    if (!form) throw new NotFoundError('Form',);
    return form;
}

export async function getById(id: string,): Promise<Form | null> {
    try {
        const form = await repo.findFormById(id,);
        form.questions = await repo.findQuestionsByFormId(form.id,);
        return form;
    } catch {
        return null;
    }
}

// ─── Public reads (published-only — anonymous caching safe) ─────────

export async function listPublishedCached(): Promise<Form[]> {
    const cacheKey = CACHE_KEYS.formsPublic;
    const cached = await cache.get<Form[]>(cacheKey,);
    if (cached) return cached;

    const forms = await repo.findPublishedForms();
    await cache.set(cacheKey, forms, 300,);
    return forms;
}

// SDK-surface reads (uncached) kept for `cms.forms` parity.
export async function listPublished(): Promise<Form[]> {
    return repo.findPublishedForms();
}

export async function getBySlug(slug: string,): Promise<Form | null> {
    return repo.findFormBySlug(slug,);
}

export async function getBySlugPublished(slug: string,): Promise<Form | null> {
    return repo.findFormBySlugPublished(slug,);
}

export async function listQuestions(formId: string,): Promise<FormQuestion[]> {
    return repo.findQuestionsByFormId(formId,);
}

/**
 * Public slug fetch with questions. Returns null when missing.
 * Enforces `requiresAuth` (caller passes whether a user is present).
 * Forms that don't require auth are cached for 300s.
 */
export async function getPublicBySlug(
    slug: string,
    hasUser: boolean,
): Promise<{ form: Form; } | { error: 'not_found' | 'unauthorized'; }> {
    const cacheKey = CACHE_KEYS.formSlug(slug,);
    const cached = await cache.get<Form>(cacheKey,);
    if (cached && !cached.requiresAuth) return { form: cached, };

    const form = await repo.findFormBySlug(slug,);
    if (!form) return { error: 'not_found', };

    if (form.requiresAuth && !hasUser) return { error: 'unauthorized', };

    form.questions = await repo.findQuestionsByFormId(form.id,);

    if (!form.requiresAuth) {
        await cache.set(cacheKey, form, 300,);
    }
    return { form, };
}

// ─── Results aggregation ──────────────────────────────────────────

export async function getResultsBySlug(slug: string,): Promise<FormResults | null> {
    const form = await repo.findFormBySlugWithResults(slug,);
    if (!form) return null;

    const questions = await repo.findQuestionsByFormId(form.id,);
    const submissionRows = await repo.findSubmissionAnswers(form.id,);

    const questionResults: QuestionResult[] = questions.map((q,): QuestionResult => {
        const answers = submissionRows
            .map((row,) => {
                const ans = (row.answers as Array<{ questionId: string; value: unknown; }>)
                    .find((a,) => a.questionId === q.id);
                return ans?.value;
            },)
            .filter((v,) => v !== undefined);

        let summary;

        if (['radio', 'checkbox', 'select',].includes(q.type,) && q.options) {
            const counts: Record<string, number> = {};
            q.options.forEach((opt,) => { counts[opt] = 0; },);

            answers.forEach((ans,) => {
                if (Array.isArray(ans,)) {
                    ans.forEach((a,) => {
                        if (counts[a] !== undefined) counts[a]++;
                    },);
                } else if (typeof ans === 'string' && counts[ans] !== undefined) {
                    counts[ans]++;
                }
            },);

            const total = Object.values(counts,).reduce((a, b,) => a + b, 0,);
            summary = {
                type: 'choice' as const,
                options: Object.entries(counts,).map(([value, count,],) => ({
                    value,
                    count,
                    percentage: total > 0 ? (count / total) * 100 : 0,
                })),
            };
        } else if (q.type === 'number') {
            const nums = answers.filter((a,): a is number => typeof a === 'number');
            if (nums.length > 0) {
                const sorted = [...nums,].sort((a, b,) => a - b);
                summary = {
                    type: 'number' as const,
                    min: Math.min(...nums,),
                    max: Math.max(...nums,),
                    average: nums.reduce((a, b,) => a + b, 0,) / nums.length,
                    median: sorted[Math.floor(sorted.length / 2,)],
                };
            } else {
                summary = { type: 'number' as const, min: 0, max: 0, average: 0, median: 0, };
            }
        } else {
            const texts = answers.filter((a,): a is string => typeof a === 'string');
            summary = {
                type: 'text' as const,
                sampleResponses: texts.slice(0, 5,),
                totalResponses: texts.length,
            };
        }

        return {
            questionId: q.id,
            question: q.question,
            type: q.type,
            responses: answers.length,
            summary,
        };
    },);

    return { formId: form.id, totalSubmissions: form.submissionCount, questionResults, };
}

// ─── Submission ───────────────────────────────────────────────────

export interface SubmitInput {
    slug: string;
    answers: Array<{ questionId: string; value: unknown; }>;
    userId: string | null;
    userEmail?: string;
    hasUser: boolean;
    ipAddress: string;
    userAgent?: string;
    /** Per-render idempotency token (accidental double-submit guard). */
    nonce?: string;
    /** The caller dedupes on its own terms (a membership application: one
     *  pending per level) — skip the IP/user "one submission" check, which
     *  silently dropped the form's actions for a second application from the
     *  same household / office. */
    skipDuplicateCheck?: boolean;
    /** The caller sends its own, more specific admin notification (membership
     *  applications → "Membership application") — skip the generic one. */
    skipNotification?: boolean;
}

export type SubmitResult =
    | { ok: true; message: string; submissionId?: string | null; }
    | { error: 'not_found' | 'unauthorized' | 'duplicate' | 'closed'; };

/** An answer counts as empty when it is missing, null, blank text or an empty list. */
function isBlankAnswer(value: unknown,): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value,)) return value.every((v,) => String(v ?? '',).trim() === '',);
    if (typeof value === 'number') return Number.isNaN(value,);
    return false;
}

/**
 * The submitted answers, cleaned: only answers to `questions` (an unknown id —
 * a stale page, a pre-fill for another form, a crafted request — is dropped
 * rather than stored), and one answer per question (the last one wins).
 */
export function cleanSubmittedAnswers(
    questions: ReadonlyArray<Pick<FormQuestion, 'id'>>,
    answers: ReadonlyArray<{ questionId: string; value: unknown; }>,
): Array<{ questionId: string; value: unknown; }> {
    const known = new Set(questions.map((q,) => q.id),);
    const byId = new Map<string, unknown>();
    for (const a of answers) if (a && known.has(a.questionId,)) byId.set(a.questionId, a.value,);
    return [...byId,].map(([questionId, value,],) => ({ questionId, value, }));
}

/** The first required question without a real answer (blank text and `null` count as unanswered), or null. */
export function missingRequiredQuestion<Q extends Pick<FormQuestion, 'id' | 'isRequired'>,>(
    questions: readonly Q[],
    answers: ReadonlyArray<{ questionId: string; value: unknown; }>,
): Q | null {
    for (const q of questions) {
        if (!q.isRequired) continue;
        if (isBlankAnswer(answers.find((a,) => a.questionId === q.id)?.value,)) return q;
    }
    return null;
}

export async function submit(input: SubmitInput,): Promise<SubmitResult> {
    const form = await repo.findFormBySlugPublished(input.slug,);
    if (!form) return { error: 'not_found', };

    if (form.requiresAuth && !input.hasUser) return { error: 'unauthorized', };

    // Hard cap on total submissions (nonce dedup below covers the accidental
    // double-submit case; this is the operator-set limit).
    const maxSub = form.maxSubmissions;
    if (typeof maxSub === 'number' && maxSub > 0 && form.submissionCount >= maxSub) {
        return { error: 'closed', };
    }

    // Newsletter/subscribe forms are identified by EMAIL, not IP: the mailing
    // list dedups by exact email (so plus-addresses like `a+test@x.com` and
    // `a@x.com` are distinct subscribers) and is idempotent for a true
    // re-subscribe. Gating these on user_id/IP would block everyone behind one
    // NAT / household — and make plus-address testing impossible — so the
    // IP/user duplicate check applies only to `submit` forms.
    if (!form.allowMultipleSubmissions && form.action !== 'subscribe' && !input.skipDuplicateCheck) {
        const isDuplicate = await repo.checkDuplicateSubmission(
            form.id,
            input.userId,
            input.ipAddress,
        );
        if (isDuplicate) return { error: 'duplicate', };
    }

    // Keep only answers to this form's questions (one per question), then
    // validate required fields. Throws ValidationError → central error map.
    const questions = await repo.findQuestionsByFormId(form.id,);
    const answers = cleanSubmittedAnswers(questions, input.answers,);
    const missing = missingRequiredQuestion(questions, answers,);
    if (missing) throw new ValidationError(`Question "${missing.question}" is required`,);

    // `submit` always stores. Subscribe/email only store when the operator
    // opted in via `saveSubmission` — otherwise they run the action without
    // persisting a submission row.
    const shouldSave = form.action === 'submit' || form.actionConfig?.saveSubmission === true;

    let submissionId: string | null = null;
    if (shouldSave) {
        const inserted = await repo.createSubmission(
            form.id,
            input.userId,
            input.ipAddress,
            input.userAgent,
            answers,
            input.nonce ?? null,
        );
        // Idempotent re-submit of the same render (nonce already used):
        // acknowledge without saving again or re-firing the action.
        if (!inserted) {
            return { ok: true, message: form.successMessage || 'Form submitted successfully', };
        }
        submissionId = inserted;
        await cache.invalidateFormCache(form.id,);
    }

    // Run the form's configured action (subscribe / email). Best-effort — a
    // failure here never fails the response.
    await dispatchFormAction(form, questions, answers, {
        userId: input.userId ?? undefined,
        userEmail: input.userEmail,
    },);

    // Additive admin notification. Fire-and-forget.
    if (!input.skipNotification) void notifyWith('form_submission', async () => {
        const sorted = questions.slice().sort((x, y,) => x.order - y.order);
        const byId = new Map(answers.map((a,) => [a.questionId, a.value,]),);
        const emailQ = sorted.find((q,) => q.type === 'email',);
        const answeredEmail = emailQ ? formatAnswerValue(byId.get(emailQ.id,),).trim() : '';
        const answersHtml = formAnswersEmailHtml(form, questions, answers,);
        // Variables for a custom "Form submission" template (Forms → Settings).
        const submissionContext = {
            form: { title: form.title, slug: form.slug, },
            submission: {
                answersHtml,
                url: submissionId ? `${await siteBaseUrl()}/admin/forms/${form.id}/submissions` : '',
            },
        };
        const person = await notifyUser({ userId: input.userId ?? null, email: input.userEmail || answeredEmail || null, },);
        const who = personLabel(person, 'A visitor',);
        const msg = await buildNotification({
            title: `New submission: ${form.title}`,
            subject: `New form submission — ${form.title} (${who})`,
            intro: `${who} submitted the form “${form.title}”.`
                + (submissionId ? '' : ' This form does not save submissions, so this email is the only copy.'),
            person,
            personHeading: 'Submitted by',
            // Laid out like the form: sections + half/full field widths.
            sections: [{ heading: 'Answers', html: answersHtml, text: formAnswersText(form, questions, answers,), },],
            links: [
                ...(submissionId ? [{ label: 'View submissions', url: `/admin/forms/${form.id}/submissions`, },] : []),
                ...(person?.adminUrl ? [{ label: 'View member', url: person.adminUrl, },] : []),
                { label: 'Edit form', url: `/admin/forms/${form.id}`, },
            ],
        },);
        return { purpose: 'form_submission_admin', context: submissionContext, ...msg, ...(submissionId ? { ref: { type: 'form_submission', id: submissionId, }, } : {}), };
    }, {
        purpose: 'form_submission_admin',
        context: { form: { title: form.title, slug: form.slug, }, },
        subject: `New form submission — ${form.title}`,
        text: `A visitor submitted the form "${form.title}".`,
    },);


    return { ok: true, message: form.successMessage || 'Form submitted successfully', submissionId, };
}

// ─── Submissions + CSV export ─────────────────────────────────────

export async function listSubmissions(
    formId: string,
    pagination: PaginationOpts = {},
): Promise<ListResult<FormSubmission>> {
    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 50;
    const result = await repo.findSubmissions(formId, { page, limit, },);
    return {
        data: result.data,
        meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit,), },
    };
}

/** Delete a single submission (staff). 404 when it doesn't belong to the form. */
export async function deleteSubmission(formId: string, submissionId: string, ctx: AuditContext,): Promise<void> {
    const ok = await repo.deleteSubmission(formId, submissionId,);
    if (!ok) throw new NotFoundError('Submission',);
    await cache.invalidateFormCache(formId,);
    await logAudit({
        userId: ctx.userId,
        action: 'delete',
        entityType: 'form-submission',
        entityId: submissionId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);
}

/** Bulk-delete submissions of a form (staff). Returns how many were removed. */
export async function deleteSubmissions(formId: string, ids: string[], ctx: AuditContext,): Promise<{ deleted: number; }> {
    const deleted = await repo.deleteSubmissions(formId, ids,);
    if (deleted > 0) await cache.invalidateFormCache(formId,);
    await logAudit({
        userId: ctx.userId,
        action: 'delete',
        entityType: 'form-submission',
        entityId: formId,
        newValues: { deleted, count: ids.length, },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);
    return { deleted, };
}

/**
 * One CSV cell: quoted when needed, and a value a spreadsheet would run as a
 * formula (`=`, `+`, `-`, `@`, tab, CR first) gets a leading `'` — the answers
 * are visitor input, so `=HYPERLINK(…)` must open as text in Excel.
 */
export function escapeCSV(value: string,): string {
    let v = value;
    if (/^[=+\-@\t\r]/.test(v,)) v = `'${v}`;
    if (/[",\r\n]/.test(v,)) return `"${v.replace(/"/g, '""',)}"`;
    return v;
}

function toCSV(headers: string[], rows: string[][],): string {
    const headerLine = headers.map(escapeCSV,).join(',',);
    const dataLines = rows.map((row,) => row.map(escapeCSV,).join(',',));
    // UTF-8 BOM so Excel reads accented answers correctly; CRLF per RFC 4180.
    return '\uFEFF' + [headerLine, ...dataLines,].join('\r\n',);
}

/** Build the CSV body + download filename for a form's submissions. */
export async function exportSubmissionsCsv(
    formId: string,
): Promise<{ csv: string; filename: string; }> {
    const form = await repo.findFormById(formId,);
    const questions = await repo.findQuestionsByFormId(formId,);
    const result = await repo.findSubmissions(formId, { page: 1, limit: 100000, },);
    const submissions = result.data;

    const headers = ['Submission ID', 'Submitted At', 'User ID', ...questions.map((q,) => q.question),];

    const rows = submissions.map((submission,) => {
        const answers = (submission.answers || []) as Array<{ questionId: string; value: unknown; }>;
        const questionValues = questions.map((q,) => {
            const answer = answers.find((a,) => a.questionId === q.id);
            return answer ? formatAnswerValue(answer.value, '; ',) : '';
        },);
        return [
            submission.id,
            submission.submittedAt ? new Date(submission.submittedAt,).toISOString() : '',
            submission.userId || '',
            ...questionValues,
        ];
    },);

    return {
        csv: toCSV(headers, rows,),
        filename: `form-${form.slug}-submissions.csv`,
    };
}

// ─── Form writes ──────────────────────────────────────────────────

export async function create(data: Record<string, unknown>, ctx: AuditContext,): Promise<Form> {
    const form = await repo.createForm(data, ctx.userId,);

    const questions = (data.questions as Array<Record<string, unknown>> | undefined) ?? [];
    if (questions.length > 0) {
        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            const question = await repo.createQuestion(form.id, { ...q, order: q.order ?? i, },);
            form.questions.push(question,);
        }
    }

    await cache.invalidateFormCache();
    await logAudit({
        userId: ctx.userId,
        action: 'create',
        entityType: 'form',
        entityId: form.id,
        newValues: data,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);
    return form;
}

export async function update(id: string, patch: Record<string, unknown>, ctx: AuditContext,): Promise<Form> {
    // Questions are a separate table — pull them out of the form column patch
    // and reconcile them explicitly (previously they were silently dropped on
    // update, so question edits to an existing form never persisted). The
    // reconcile is transactional (repo.syncQuestions).
    const { questions, ...formPatch } = patch;
    const form = await repo.updateForm(id, formPatch,);
    if (Array.isArray(questions,)) {
        form.questions = await repo.syncQuestions(id, questions as Array<Record<string, unknown>>,);
    }
    await cache.invalidateFormCache(id,);
    await logAudit({
        userId: ctx.userId,
        action: 'update',
        entityType: 'form',
        entityId: id,
        newValues: patch,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);
    return form;
}

export async function remove(id: string, ctx: AuditContext,): Promise<void> {
    await repo.deleteForm(id,);
    await cache.invalidateFormCache(id,);
    await logAudit({
        userId: ctx.userId,
        action: 'delete',
        entityType: 'form',
        entityId: id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
    },);
}

// ─── Question writes ──────────────────────────────────────────────

export async function addQuestion(
    formId: string,
    data: Record<string, unknown>,
    ctx?: AuditContext,
): Promise<FormQuestion> {
    const question = await repo.createQuestion(formId, data,);
    await cache.invalidateFormCache(formId,);
    if (ctx) {
        await logAudit({
            userId: ctx.userId,
            action: 'create',
            entityType: 'form-question',
            entityId: question.id,
            newValues: { formId, ...data, },
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
        },);
    }
    return question;
}

/** Alias kept for `cms.forms` SDK parity. */
export const createQuestion = addQuestion;

export async function updateQuestion(
    formId: string,
    questionId: string,
    data: Record<string, unknown>,
    ctx?: AuditContext,
): Promise<FormQuestion> {
    const question = await repo.updateQuestion(formId, questionId, data,);
    await cache.invalidateFormCache(formId,);
    if (ctx) {
        await logAudit({
            userId: ctx.userId,
            action: 'update',
            entityType: 'form-question',
            entityId: questionId,
            newValues: data,
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
        },);
    }
    return question;
}

export async function deleteQuestion(formId: string, questionId: string, ctx?: AuditContext,): Promise<void> {
    await repo.deleteQuestion(formId, questionId,);
    await cache.invalidateFormCache(formId,);
    if (ctx) {
        await logAudit({
            userId: ctx.userId,
            action: 'delete',
            entityType: 'form-question',
            entityId: questionId,
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
        },);
    }
}

/** Alias kept for `cms.forms` SDK parity. */
export const removeQuestion = deleteQuestion;

// ─── Bulk ─────────────────────────────────────────────────────────

export async function bulk(body: unknown,): Promise<BulkActionResult> {
    return performBulkAction(body, {
        table: 'forms',
        allowedStatuses: ['draft', 'published', 'closed', 'archived',],
        softDelete: false,
        onInvalidate: () => cache.invalidateFormCache(),
    },);
}

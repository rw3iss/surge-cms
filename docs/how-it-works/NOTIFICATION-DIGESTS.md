# Notification digests + AI summaries

A notification digest is a short "what needs your eye" report of everything that
happened since the previous digest: form submissions (e.g. news **tips**),
contact messages and every other notification. The AI summarizes each item into
**cliff notes** — the gist, what to do, a priority — and the digest lists the
most important first, each with a link to the full record.

Admin: **Settings → Notifications** has a second tab bar:

| Tab | What |
|---|---|
| Notifications | The channels per notification type (every section folds; closed by default). |
| Digests | Stored digests, newest first. **Generate now** opens a modal: by default the digest covers everything **since the previous digest** (the modal shows the dates and how many items); "Choose the dates instead" sets any range; "Summarize every item again" makes new summaries. A digest opens at `?tab=notifications&view=digests&digest=<id>`. |
| Digest settings | Schedule, sources, AI pool, email, retention (`notification_digest_settings`). |

## What a digest contains

| Group | Source | Summarized field | Link |
|---|---|---|---|
| One per form | saved `form_submissions` (every answer as `Question: answer`) | `form_submission` · `answers` | `/admin/forms/:id/submissions?submission=<id>` (opens it) |
| Contact messages | `contact_messages` (spam left out) | `contact_message` · `message` | `/admin/messages/:id` |
| One per notification type | the notification LOG `notification_events` | `notification_event` · `body` | the notification's own link |

- **The notification log** (migration 217): `notify()` writes one row per call
  for EVERY type, whoever receives it (`services/notifications/events.ts`) —
  `notifyWith` and the comment/forum alerts now build their message even with no
  recipients so it is logged. Digest types themselves are not logged.
- A notification carries `ref` (`{ type, id }`) when it is about a saved record
  (form submission, contact message); the digest skips it so a saved submission
  is not listed twice. A form that does NOT save submissions still appears, via
  its "Form submission" notification.
- `maxItems` (default 300) caps a digest; the newest are kept and the rest
  counted as "left out".

Each digest stores a SNAPSHOT (`notification_digests.data`):
`headline`, `priorities` (item keys + why), `groups[]` (label, count, one-line
`summary`, items sorted by priority then date), and `ai` (status ok / partial /
failed / skipped, summaries made vs reused vs missing, provider, pool).

## How it is built (`services/notificationDigests/`)

1. `sources.ts` gathers the items in `[from, to)`.
2. `services/ai/summaries.ts` → `summarizeMany`: a stored summary of the SAME
   text is reused (sha256 `source_hash`); new or changed texts go to the AI in
   batches of 12, one JSON request per batch: `{ gist ≤ 25 words, actions 0–2,
   priority 1–5, category }`. Content is marked as data (prompt injection).
3. One overview request: headline (≤ 15 words), up to 8 priorities with a
   "why", one line per group.
4. Without an AI session the digest is still made: excerpts instead of gists,
   heuristic priorities (reports 4, submissions + messages 3, other 2), and a
   note saying which pool to start.

**Priority**: 5 Urgent (safety, threats, legal, time-sensitive tips, payment
problems), 4 High (needs a reply / decision soon), 3 Normal, 2 Low, 1 Info.
Items at 4–5 count as "high priority" (list column, email subject prefix).

**Period**: from the end of the previous (not failed) digest to now; the first
covers one frequency period (1 / 7 / 30 days). **Schedule**: hourly cron
`notification-digest` (`:25`), due from the configured local hour on the chosen
day (`services/digestSchedule.ts` `dueSlot`, shared with social digests); the
unique `schedule_key` makes one digest per slot. Stuck `generating` digests fail
after 45 min. Retention sweeps digests; the notification log is kept
max(400 days, retention).

## AI target

All digest AI requests go through `askOnTarget` (`services/ai/target.ts`): the
configured pool (default `summaries`), then `summaries`, `analytics`, the
broker's default pool, then the Anthropic API. Social analytics uses the same
rule (`pickSummaryTarget` = `pickAiTarget` with the `analytics` pool).

## Delivery

The email (`email.ts`, branded): headline, **Needs attention**, then each group
(12 items, then "+N more"), Open links, "Open the digest". Recipients = the
settings list + (augment mode) the email recipients of the **Notification
digest** notification type; that type's other channels get a "digest ready"
notice. An empty digest is stored but not emailed or announced.

## API / SDK / permissions

| Route | SDK |
|---|---|
| `GET/PUT /api/v1/notification-digests/settings` | `cms.notificationDigests.settings()` / `updateSettings(body)` |
| `GET /api/v1/notification-digests/next-range` | `nextRange()` — default period + item counts |
| `GET /api/v1/notification-digests` | `list({ page, limit })` |
| `GET /api/v1/notification-digests/:id` | `digest(id)` |
| `POST /api/v1/notification-digests` `{ from?, to?, email?, resummarize? }` | `generate(body)` — returns `generating`; poll |
| `POST /api/v1/notification-digests/:id/send` | `send(id)` |
| `DELETE /api/v1/notification-digests/:id` | `remove(id)` |
| `GET /api/v1/notification-digests/:id/email` (HTML) | `emailUrl(id)` |

`notifications.digests:view` (read) and `notifications.digests:manage`
(generate, email, delete, settings) — both admin by default.

## Generic summaries (`ai_summaries`)

One row per (entity type, entity id, field): gist, actions, priority, category,
`source_hash`, provider, pool, `generated_at`. Any feature can use it:

```ts
import { summarizeMany, registerSummarySource } from '../ai/summaries';

// Callers own the field retrieval — hand over the text:
const r = await summarizeMany([{ entityType: 'post', entityId: id, field: 'content', text }], { force: false });
r.summaries.get('post:<id>:content'); // AiSummary

// Register a source so the record can be summarized on demand by key:
registerSummarySource({ entityType: 'post', label: 'Post', fields: ['content'], load: async (ids) => [...] });
```

| Route | SDK |
|---|---|
| `GET /api/v1/ai/summaries/sources` | `cms.ai.summarySources()` |
| `GET /api/v1/ai/summaries?entityType=&ids=a,b&field=` | `cms.ai.summaries(type, ids, field?)` |
| `POST /api/v1/ai/summaries/summarize { entityType, entityId, field?, force? }` | `cms.ai.summarize(body)` — the hook for a future per-field "Summarize" button |

Permission `ai.summaries:manage` (admin; summaries hold visitor content), plus
`ai:use` to make one. Registered sources today: `form_submission`,
`contact_message`, `notification_event`.

## Files

- `packages/api/src/services/notificationDigests/` (`settings`, `sources`, `digests`, `email`, `delivery`, `index`)
- `packages/api/src/services/ai/summaries.ts`, `ai/target.ts`, `services/digestSchedule.ts`, `notifications/events.ts`
- `packages/api/src/routes/notificationDigests.ts`, `routes/ai.ts` (summaries)
- Migration `217_ai_summaries_notification_digests.sql`
- Types `packages/shared/src/types/notificationDigests.ts`, `aiSummaries.ts`; DTOs `api/routes/notificationDigests.ts`
- SDK `packages/cms-client/src/modules/notificationDigests.ts`, `ai.ts`
- Admin `packages/cms/src/pages/admin/settings/NotificationsPanel.tsx` (tab bar) + `settings/notifications/*`; `components/admin/common/CollapsibleSection.tsx`

-- AI summaries (generic): one stored "cliff notes" summary per content field,
-- keyed by (entity type, entity id, field). Reused while the summarized text
-- is unchanged (source_hash); "resummarize" replaces it.
CREATE TABLE IF NOT EXISTS ai_summaries (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type   TEXT NOT NULL,
    entity_id     TEXT NOT NULL,
    field         TEXT NOT NULL,
    gist          TEXT NOT NULL,
    actions       JSONB NOT NULL DEFAULT '[]'::jsonb,
    priority      SMALLINT NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
    category      TEXT,
    source_hash   TEXT NOT NULL,
    provider      TEXT,
    pool          TEXT,
    generated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_summaries_entity_field_uq ON ai_summaries (entity_type, entity_id, field);

-- Every notify() call, whoever (if anyone) receives it — the notification
-- digest's source for "other notifications". Swept with the digest retention.
CREATE TABLE IF NOT EXISTS notification_events (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type        VARCHAR(64) NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT,
    url         TEXT,
    ref_type    TEXT,
    ref_id      TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notification_events_created_idx ON notification_events (created_at DESC);
CREATE INDEX IF NOT EXISTS notification_events_type_idx ON notification_events (type, created_at DESC);

-- Notification digests: AI cliff notes of everything since the previous digest,
-- stored as a snapshot. Settings in site_settings `notification_digest_settings`.
CREATE TABLE IF NOT EXISTS notification_digests (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    frequency     TEXT NOT NULL,                  -- daily | weekly | monthly | manual
    trigger       TEXT NOT NULL DEFAULT 'manual', -- schedule | manual
    schedule_key  TEXT,
    period_from   TIMESTAMPTZ NOT NULL,
    period_to     TIMESTAMPTZ NOT NULL,
    status        TEXT NOT NULL DEFAULT 'generating', -- generating | ready | failed
    headline      TEXT,
    item_count    INTEGER NOT NULL DEFAULT 0,
    urgent_count  INTEGER NOT NULL DEFAULT 0,
    data          JSONB,
    error         TEXT,
    emailed_at    TIMESTAMPTZ,
    email_count   INTEGER NOT NULL DEFAULT 0,
    created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_digests_schedule_uq
    ON notification_digests (schedule_key) WHERE schedule_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS notification_digests_created_idx ON notification_digests (created_at DESC);

-- Private diary media. Only opaque object names and metadata are stored here.
-- The existing unique (user_seq, journal_date) defines the owner's diary.
CREATE TABLE journal_media (
    id UUID PRIMARY KEY,
    user_seq BIGINT NOT NULL,
    journal_date DATE NOT NULL,
    client_id UUID NOT NULL,
    storage_id CHAR(64) NOT NULL,
    staging_id UUID NOT NULL UNIQUE,
    object_id UUID UNIQUE,
    content_type VARCHAR(32) NOT NULL CHECK (content_type IN (
        'image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime')),
    bytes BIGINT NOT NULL CHECK (bytes BETWEEN 1 AND
        CASE WHEN content_type LIKE 'video/%' THEN 100000000 ELSE 15000000 END),
    duration_ms INTEGER CHECK (duration_ms BETWEEN 1 AND 60000),
    sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
    status VARCHAR(10) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
    failure_code VARCHAR(32),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '15 minutes',
    retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_until TIMESTAMPTZ,
    attempts INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT uq_journal_media_request UNIQUE (user_seq, client_id),
    CONSTRAINT fk_journal_media_owner FOREIGN KEY (user_seq, journal_date)
        REFERENCES daily_journal(user_seq, journal_date) ON DELETE CASCADE,
    CONSTRAINT ck_media_ready CHECK (status <> 'ready' OR object_id IS NOT NULL)
);
CREATE INDEX ix_journal_media_owner ON journal_media(user_seq, journal_date, sort_order);
CREATE INDEX ix_journal_media_queue ON journal_media(storage_id, retry_at)
    WHERE status = 'processing';
CREATE INDEX ix_journal_media_expiry ON journal_media(storage_id, expires_at)
    WHERE status IN ('pending', 'failed');

-- Throttle reservations even if users immediately delete the corresponding row.
CREATE TABLE media_upload_attempt (
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_media_upload_owner_time ON media_upload_attempt(user_seq, created_at);
CREATE INDEX ix_media_upload_expiry ON media_upload_attempt(created_at);

-- No owner, filename, content, credentials or URL in the cleanup queue.
-- This outbox survives journal/account deletion, but rolls back with the delete.
CREATE TABLE media_cleanup (
    storage_id CHAR(64) NOT NULL,
    object_key VARCHAR(90) NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (storage_id, object_key)
);
CREATE INDEX ix_media_cleanup_due ON media_cleanup(storage_id, due_at);

CREATE TABLE media_worker_health (
    storage_id CHAR(64) PRIMARY KEY,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION queue_journal_media_cleanup() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    -- Retain a tombstone beyond the last possible signed PUT, including slow uploads.
    IF OLD.status IN ('pending', 'processing')
       AND (TG_OP = 'DELETE' OR NEW.status IN ('ready', 'failed')) THEN
        INSERT INTO media_cleanup(storage_id, object_key, due_at)
        VALUES (OLD.storage_id, 'staging/' || OLD.staging_id,
                greatest(now(), OLD.expires_at + interval '15 minutes'))
        ON CONFLICT DO NOTHING;
    END IF;
    -- A crashed worker's lease is never reused. All three outputs are unique to one claim.
    IF OLD.object_id IS NOT NULL
       AND (TG_OP = 'DELETE' OR NEW.object_id IS DISTINCT FROM OLD.object_id) THEN
        INSERT INTO media_cleanup(storage_id, object_key, due_at)
        SELECT OLD.storage_id, 'private/' || OLD.object_id || '/' || variant,
               greatest(now(), OLD.lease_until + interval '10 minutes')
          FROM unnest(ARRAY['source','view','thumb']) AS variant
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER tr_journal_media_cleanup
AFTER DELETE OR UPDATE ON journal_media FOR EACH ROW EXECUTE FUNCTION queue_journal_media_cleanup();

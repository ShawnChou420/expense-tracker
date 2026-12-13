-- Small, editable lists. The balance log is a sequence of user-reported snapshots,
-- independent of gross estimates and cash-flow entries. No sensitive attachment content.
ALTER TABLE user_preferences
    ADD COLUMN life_tools JSONB,
    ADD COLUMN tools_revision BIGINT NOT NULL DEFAULT 0,
    ADD CONSTRAINT life_tools_object CHECK (life_tools IS NULL OR jsonb_typeof(life_tools) = 'object');

-- Only an idempotency key, digest and counts are retained after a successful import.
CREATE TABLE guest_import_receipt (
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    request_id VARCHAR(90) NOT NULL,
    content_hash CHAR(64) NOT NULL,
    imported INTEGER NOT NULL CHECK(imported >= 0),
    skipped INTEGER NOT NULL CHECK(skipped >= 0),
    completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_seq, request_id)
);

-- Additive. V8 already holds email_verified_at and the short recovery codes.
-- One active link per owner. Resending or changing passwords retires older links.
-- No raw token, session credential, IP address or message body is persisted here.
CREATE TABLE email_verification_link (
    id UUID PRIMARY KEY,
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    purpose VARCHAR(12) NOT NULL CHECK (purpose IN ('VERIFY', 'CHANGE')),
    target_email VARCHAR(100) NOT NULL,
    language VARCHAR(10) NOT NULL CHECK (language IN ('zh-TW', 'en-AU', 'ja', 'ko')),
    delivery VARCHAR(12) NOT NULL DEFAULT 'QUEUED'
      CHECK (delivery IN ('QUEUED', 'SENT', 'DELIVERED', 'DELAYED', 'FAILED', 'BOUNCED')),
    provider_id UUID UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 minutes',
    consumed_at TIMESTAMPTZ,
    invalidated_at TIMESTAMPTZ,
    CHECK (expires_at > created_at),
    CHECK (consumed_at IS NULL OR invalidated_at IS NULL)
);

CREATE UNIQUE INDEX uq_email_verification_current ON email_verification_link(user_seq)
    WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX ix_verification_owner_recent ON email_verification_link(user_seq, created_at DESC);
CREATE INDEX ix_verification_target_recent ON email_verification_link(target_email, created_at DESC);
CREATE INDEX ix_verification_cleanup ON email_verification_link(created_at);

-- ET AutoPay v3。新裝置與舊版 quick_entry_token 完全分開，不改動既有會員、授權或帳本。
-- 裝置只有測試成功後才能傳事件。換機時，舊裝置在新裝置完成測試前仍可用。
CREATE TABLE autopay_device (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    label VARCHAR(40) NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    replaces_id UUID,
    direct_book BOOLEAN NOT NULL DEFAULT false,
    paired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    tested_at TIMESTAMPTZ,
    first_event_at TIMESTAMPTZ,
    last_event_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    UNIQUE (user_seq, id),
    FOREIGN KEY (user_seq, replaces_id) REFERENCES autopay_device(user_seq, id)
);
CREATE INDEX ix_autopay_devices ON autopay_device(user_seq, paired_at DESC);

CREATE TABLE autopay_pairing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    label VARCHAR(40) NOT NULL,
    code_hash CHAR(64) NOT NULL UNIQUE,
    replaces_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '5 minutes',
    used_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    device_id UUID,
    FOREIGN KEY (user_seq, replaces_id) REFERENCES autopay_device(user_seq, id),
    FOREIGN KEY (user_seq, device_id) REFERENCES autopay_device(user_seq, id)
);
CREATE INDEX ix_autopay_issued ON autopay_pairing(user_seq, created_at DESC);
CREATE INDEX ix_autopay_expiry ON autopay_pairing(expires_at);

-- 待確認資料不進帳本。入帳或捨棄後清除原始欄位，只留去重所需摘要、關聯及狀態。
-- 初次回應固定，後續重送無法透過寫入憑證探知會員的核對/修改/撤銷進度。
CREATE TABLE autopay_event (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    device_id UUID NOT NULL,
    source VARCHAR(20) NOT NULL CHECK (source = 'APPLE_WALLET'),
    event_hash CHAR(64) NOT NULL,
    payload_hash CHAR(64) NOT NULL,
    match_hash CHAR(64),
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    occurred_at TIMESTAMPTZ NOT NULL,
    local_date DATE NOT NULL,
    amount_minor BIGINT CHECK (amount_minor > 0 AND amount_minor <= 100000000),
    currency VARCHAR(3),
    merchant VARCHAR(120),
    category VARCHAR(30),
    suspected_refund BOOLEAN NOT NULL DEFAULT false,
    reason VARCHAR(32),
    initial_result VARCHAR(10) NOT NULL CHECK (initial_result IN ('PENDING','BOOKED')),
    status VARCHAR(10) NOT NULL CHECK (status IN ('PENDING','BOOKED','DISMISSED','UNDONE')),
    ledger_id VARCHAR(100),
    ledger_kind VARCHAR(10) CHECK (ledger_kind IN ('EXPENSE','FINANCIAL')),
    resolved_at TIMESTAMPTZ,
    UNIQUE (user_seq, source, event_hash),
    FOREIGN KEY (user_seq, device_id) REFERENCES autopay_device(user_seq, id),
    CHECK ((status = 'BOOKED') = (ledger_id IS NOT NULL AND ledger_kind IS NOT NULL)),
    CHECK (status = 'PENDING' OR
        (amount_minor IS NULL AND currency IS NULL AND merchant IS NULL AND category IS NULL))
);
CREATE INDEX ix_autopay_inbox ON autopay_event(user_seq, status, received_at DESC);
CREATE INDEX ix_autopay_matching ON autopay_event(user_seq, match_hash, occurred_at)
    WHERE match_hash IS NOT NULL AND status IN ('PENDING','BOOKED');
CREATE INDEX ix_autopay_history ON autopay_event(user_seq, resolved_at DESC) WHERE status = 'BOOKED';

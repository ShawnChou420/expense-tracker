-- Apple Pay 自動記帳（iPhone 捷徑）用的「快速記帳金鑰」。
-- 只新增資料表，不修改既有資料表。金鑰原文不存，只存 SHA-256。
-- 這把金鑰只能呼叫 POST /api/quick-expense 新增一筆支出，不能登入、讀取或刪除任何資料。
CREATE TABLE quick_entry_token (
    seq BIGSERIAL PRIMARY KEY,
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    token_prefix VARCHAR(12) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX ix_quick_entry_token_user ON quick_entry_token(user_seq);

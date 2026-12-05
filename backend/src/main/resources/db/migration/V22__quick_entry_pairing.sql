-- Apple Pay 自動記帳設定 V2：一次性配對（App 產生配對碼 → 捷徑交換專屬記帳金鑰 → 捷徑確認）。
-- 只新增資料表，不修改 quick_entry_token 或任何既有資料，也不回填資料。
--
-- 安全：配對碼與待啟用金鑰都只存 SHA-256；配對碼 5 分鐘內有效、只能交換一次（code_hash 唯一 ＋ 條件式 UPDATE）。
-- 捷徑交換到的新金鑰先存在這裡（pending_token_*），捷徑用它呼叫 confirm 成功後才寫進 quick_entry_token，
-- 並在同一個 transaction 停用舊金鑰；配對中途失敗時，原本的金鑰繼續有效。
-- 過期資料由後端在產生新配對時清除（逾時清理），不會永久保留待啟用金鑰。
--
-- 回復方式：新增下一版 migration `DROP TABLE quick_entry_pairing;`（不可修改本檔）。
CREATE TABLE quick_entry_pairing (
    id VARCHAR(36) PRIMARY KEY,
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    code_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    confirmed_at TIMESTAMPTZ,
    shortcut_version VARCHAR(20),
    pending_token_hash VARCHAR(64),
    pending_token_prefix VARCHAR(12),
    token_seq BIGINT REFERENCES quick_entry_token(seq) ON DELETE SET NULL,
    CONSTRAINT uq_quick_entry_pairing_code UNIQUE (code_hash),
    CONSTRAINT uq_quick_entry_pairing_pending UNIQUE (pending_token_hash)
);
CREATE INDEX ix_quick_entry_pairing_user ON quick_entry_pairing(user_seq, created_at DESC);
CREATE INDEX ix_quick_entry_pairing_token ON quick_entry_pairing(token_seq);

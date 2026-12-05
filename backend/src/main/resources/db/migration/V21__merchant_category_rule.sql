-- 個人商家分類記憶：使用者把某間商家的支出改分類時，可選擇「下次這間商家自動使用此分類」。
-- 只新增資料表，不修改既有資料表；規則只影響之後的 Apple Pay 自動記帳，不回溯修改歷史支出。
-- merchant_key：商家名稱正規化（小寫、空白合併）後的結果，每位會員同一商家只有一條規則。
-- 已加入刪除帳號的清理清單（AuthService.ACCOUNT_DELETE_STATEMENTS）。
-- 回滾：DROP TABLE merchant_category_rule;
--       DELETE FROM flyway_schema_history WHERE version = '21';
CREATE TABLE merchant_category_rule (
    seq BIGSERIAL PRIMARY KEY,
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    merchant_key VARCHAR(120) NOT NULL,
    merchant_label VARCHAR(120) NOT NULL,
    group_code VARCHAR(30) NOT NULL,
    category_code VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_merchant_category_rule UNIQUE (user_seq, merchant_key)
);

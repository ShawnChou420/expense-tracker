-- 首頁「本週生活費」：每週重複使用的生活費上限，AUD 整數 cents。
-- 只新增可為空的欄位；NULL＝尚未設定或已停用，既有帳號從 NULL 開始，不受影響。
-- 已花金額與明細由帳本推算，不另存。
-- user_preferences 已在刪除帳號的清理清單中（AuthService.ACCOUNT_DELETE_STATEMENTS）。
-- 回滾：ALTER TABLE user_preferences DROP COLUMN weekly_budget_cents;
--       DELETE FROM flyway_schema_history WHERE version = '20';
ALTER TABLE user_preferences ADD COLUMN weekly_budget_cents BIGINT
    CHECK (weekly_budget_cents IS NULL OR (weekly_budget_cents > 0 AND weekly_budget_cents <= 100000));

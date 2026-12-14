-- 支出的付款方式（選填）。既有列保持可用：沒填就是 NULL，不改金額、分類或 JSON 內容。
-- Apple Pay／AutoPay 以前把付款方式記成 APPLE_PAY，這裡補成 CARD（刷卡／Apple Pay）。
-- 手動記帳沒有付款方式的列維持 NULL，不會被猜成現金。
ALTER TABLE expense_record ADD COLUMN payment_method VARCHAR(20);

ALTER TABLE expense_record ADD CONSTRAINT ck_expense_payment_method
    CHECK (payment_method IS NULL OR payment_method IN ('CARD', 'CASH', 'BANK_TRANSFER', 'APPLE_PAY', 'UNKNOWN'));

UPDATE expense_record
SET payment_method = CASE
    WHEN record_json->>'paymentMethod' IN ('CARD', 'CASH', 'BANK_TRANSFER', 'UNKNOWN')
        THEN record_json->>'paymentMethod'
    WHEN record_json->>'paymentMethod' = 'APPLE_PAY' OR record_json->>'source' = 'APPLE_PAY'
        THEN 'CARD'
    ELSE NULL
END
WHERE record_json IS NOT NULL;

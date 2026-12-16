-- 既有帳號保留密碼。Google 專用帳號只保存 Google 的 sub，不保存 ID token 或頭像。
ALTER TABLE user_info ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE user_info ADD COLUMN google_sub VARCHAR(255);
CREATE UNIQUE INDEX uq_user_google_sub ON user_info(google_sub) WHERE google_sub IS NOT NULL;

-- 記錄建立時的來源，可用的登入方式由 password_hash / google_sub 決定。
ALTER TABLE user_info ADD COLUMN auth_provider VARCHAR(12) NOT NULL DEFAULT 'PASSWORD'
    CHECK (auth_provider IN ('PASSWORD', 'GOOGLE'));

ALTER TABLE user_info ADD CONSTRAINT ck_user_has_credential
    CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);

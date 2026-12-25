-- 功能使用次數：每天、每種身分、每個功能一列，只有次數。
-- 不含會員編號、裝置識別、IP、金額或任何輸入內容，所以無法回推是誰。
CREATE TABLE usage_daily (
    day DATE NOT NULL,
    audience VARCHAR(6) NOT NULL CHECK (audience IN ('GUEST', 'MEMBER')),
    event VARCHAR(30) NOT NULL,
    detail VARCHAR(40) NOT NULL DEFAULT '',
    uses BIGINT NOT NULL CHECK (uses > 0),
    PRIMARY KEY (day, audience, event, detail)
);

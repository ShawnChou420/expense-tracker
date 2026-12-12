-- 管理者私人求職資料。只新增表，既有帳務表與排程不變。
CREATE TABLE job_profile (
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    preferences JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_seq, version)
);

CREATE TABLE job_run (
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    run_id VARCHAR(160) NOT NULL,
    searched_at TIMESTAMPTZ NOT NULL,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    digest CHAR(64) NOT NULL,
    summary JSONB NOT NULL,
    PRIMARY KEY (user_seq, run_id)
);

CREATE TABLE job_snapshot (
    id BIGSERIAL PRIMARY KEY,
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    run_id VARCHAR(160) NOT NULL,
    job_key UUID NOT NULL,
    searched_at TIMESTAMPTZ NOT NULL,
    listing JSONB NOT NULL,
    FOREIGN KEY (user_seq, run_id) REFERENCES job_run(user_seq, run_id) ON DELETE CASCADE,
    UNIQUE (user_seq, job_key, run_id)
);
CREATE INDEX job_history ON job_snapshot(user_seq, job_key, searched_at DESC, id DESC);

-- 每次請求先預留用量，失敗仍計入當日次數。
CREATE TABLE job_analysis (
    id BIGSERIAL PRIMARY KEY,
    user_seq BIGINT NOT NULL REFERENCES user_info(seq) ON DELETE CASCADE,
    cache_key CHAR(64) NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    result JSONB
);
CREATE INDEX job_analysis_cache ON job_analysis(user_seq, cache_key, requested_at DESC);
CREATE INDEX job_analysis_usage ON job_analysis(user_seq, requested_at);

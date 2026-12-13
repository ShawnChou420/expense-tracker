-- Binary assets and all CSS are bundled with the application. No executable content in SQL.
CREATE TABLE theme_catalog (
    theme_id VARCHAR(16) PRIMARY KEY CHECK (theme_id IN ('classic','passport','minimal','adventure','rpg')),
    sort_order SMALLINT NOT NULL CHECK (sort_order BETWEEN 0 AND 4),
    published BOOLEAN NOT NULL,
    access_level VARCHAR(12) NOT NULL DEFAULT 'FREE' CHECK (access_level IN ('FREE','PREMIUM')),
    CHECK (theme_id <> 'classic' OR (published AND access_level = 'FREE')),
    UNIQUE (sort_order) DEFERRABLE INITIALLY DEFERRED
);
INSERT INTO theme_catalog(theme_id,sort_order,published)
VALUES ('classic',0,true),('passport',1,true),('minimal',2,true),('adventure',3,true),('rpg',4,true);

CREATE TABLE theme_release (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    revision BIGINT NOT NULL DEFAULT 1,
    default_id VARCHAR(16) NOT NULL REFERENCES theme_catalog(theme_id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO theme_release(default_id) VALUES ('classic');

-- Nullable settings preserve existing preferences. A delisted override is intentionally retained.
ALTER TABLE user_preferences
    ADD COLUMN theme_override VARCHAR(16) REFERENCES theme_catalog(theme_id),
    ADD COLUMN time_zone VARCHAR(40),
    ADD COLUMN life_journey JSONB CHECK (life_journey IS NULL OR jsonb_typeof(life_journey) = 'object');

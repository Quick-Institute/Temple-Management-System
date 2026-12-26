CREATE TABLE IF NOT EXISTS public.platform_settings
(
    "id"        TEXT        NOT NULL DEFAULT 'platform',
    /* One JSONB document: a new knob needs no column, and an old document gets the defaults. */
    "settings"  JSONB       NOT NULL DEFAULT '{}'::jsonb,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedBy" TEXT,
    CONSTRAINT platform_settings_pkey PRIMARY KEY ("id"),
    /* The deployment has one set of settings; a second row would be a second truth. */
    CONSTRAINT platform_settings_single_row CHECK ("id" = 'platform')
);

-- The row exists from the start, so the page opens with the defaults rather than an empty screen
-- and the first save is an UPDATE rather than a race between two INSERTs.
INSERT INTO public.platform_settings ("id")
VALUES ('platform')
ON CONFLICT ("id") DO NOTHING;
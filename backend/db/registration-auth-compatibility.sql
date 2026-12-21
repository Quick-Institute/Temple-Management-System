-- Additive compatibility for the active registration account schema.
-- This migration never removes or rewrites user rows or password hashes.
CREATE SCHEMA IF NOT EXISTS registration;

ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_by TEXT,
    ADD COLUMN IF NOT EXISTS review_note TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS avatar_public_id TEXT;

CREATE TABLE IF NOT EXISTS registration.email_verification_tokens
(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES registration.users (id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_registration_evt_user_id
    ON registration.email_verification_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_registration_evt_token_hash
    ON registration.email_verification_tokens (token_hash);

CREATE TABLE IF NOT EXISTS registration.password_reset_tokens
(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES registration.users (id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_registration_prt_user_id
    ON registration.password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_registration_prt_token_hash
    ON registration.password_reset_tokens (token_hash);

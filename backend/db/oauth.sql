-- ============================================================
-- PROVIDER SIGN-IN - Google (OAuth 2.0 / OpenID Connect) and Facebook (OAuth 2.0)
-- Additive and idempotent: safe to run on a database that already has data,
-- and safe to run twice. `npm run seed` applies this file after db/schema.sql -
-- it needs public.users, so it cannot run before it.
--
-- What it changes:
--   1. users gains the two columns the profile-completion portal needs, and
--      password_hash becomes nullable, because an account created by Google has
--      no password until its owner sets one.
--   2. public.oauth_accounts  - which provider account belongs to which user.
--      The stable identifier is the provider's own id - Google's `sub`, Facebook's
--      app-scoped `id` - never the email address: an email can be changed or
--      re-issued, a subject id cannot.
--   3. public.oauth_states    - one row per sign-in attempt: which provider it
--      belongs to, the CSRF `state`, the OIDC `nonce` (Google), and the PKCE code
--      verifier (Google). Server-side, so the browser never holds anything it
--      could tamper with.
--   4. public.oauth_exchange_codes - a single-use, two-minute code that turns the
--      callback into a normal application session, so the session token is never
--      put in a URL, a redirect or a provider token.
-- ============================================================

-- ------------------------------------------------------------
-- 1. users: profile completion + provider-only accounts
-- ------------------------------------------------------------

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS profile_completed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS profile_completed_at TIMESTAMPTZ;

-- A Google account has no password. Nothing logs in with a NULL hash: the login
-- controller compares against a dummy hash when the column is empty, so a NULL
-- reads as "wrong password", never as "no password needed".
DO
$$
    BEGIN
        IF EXISTS (SELECT 1
                   FROM information_schema.columns
                   WHERE table_schema = 'public'
                     AND table_name = 'users'
                     AND column_name = 'password_hash'
                     AND is_nullable = 'NO') THEN
            ALTER TABLE public.users
                ALTER COLUMN password_hash DROP NOT NULL;
        END IF;
    END
$$;

-- ------------------------------------------------------------
-- 2. public.oauth_accounts - the link between a provider identity and a user
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.oauth_accounts
(
    "id"                    UUID        NOT NULL DEFAULT gen_random_uuid(),
    "userId"                UUID        NOT NULL,
    "provider"              TEXT        NOT NULL,
    /* Google's `sub`: stable for the life of the Google account, even if the email changes. */
    "providerAccountId"     TEXT        NOT NULL,
    /* Kept for display and support only - never used to decide which user this is. */
    "providerEmail"         TEXT,
    "providerEmailVerified" BOOLEAN     NOT NULL DEFAULT FALSE,
    "createdAt"             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "lastLoginAt"           TIMESTAMPTZ,

    CONSTRAINT oauth_accounts_pkey PRIMARY KEY ("id"),

    /* One Google account maps to one application account. */
    CONSTRAINT oauth_accounts_provider_subject_key
        UNIQUE ("provider", "providerAccountId"),

    /* An application account has at most one link per provider. */
    CONSTRAINT oauth_accounts_user_provider_key
        UNIQUE ("userId", "provider"),

    CONSTRAINT oauth_accounts_userId_fkey
        FOREIGN KEY ("userId") REFERENCES public.users ("id")
            ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user
    ON public.oauth_accounts USING btree ("userId");

-- Which providers exist. Dropped and re-added rather than declared inline, so a
-- database that ran the Google-only version of this file picks Facebook up here.
ALTER TABLE public.oauth_accounts
    DROP CONSTRAINT IF EXISTS oauth_accounts_provider_check;

ALTER TABLE public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_provider_check
        CHECK ("provider" IN ('google', 'facebook'));

-- ------------------------------------------------------------
-- 3. public.oauth_states - the attempt that a callback must match
-- ------------------------------------------------------------
-- The state value itself is never stored, only its SHA-256: a leaked database
-- dump cannot be replayed against the callback. `codeVerifier` is the PKCE
-- secret for that one attempt; `nonce` is what the ID token must echo back.

CREATE TABLE IF NOT EXISTS public.oauth_states
(
    "stateHash"    TEXT        NOT NULL,
    /* 'google' or 'facebook': a Google state may never finish a Facebook callback. */
    "provider"     TEXT        NOT NULL DEFAULT 'google',
    "nonce"        TEXT        NOT NULL,
    /* PKCE is Google-only, so a Facebook attempt stores NULL here. */
    "codeVerifier" TEXT,
    /* 'login' creates or signs in an account; 'link' attaches Google to the signed-in account. */
    "mode"         TEXT        NOT NULL DEFAULT 'login',
    /* Only for 'link': the account that asked for the link. */
    "userId"       UUID,
    /* Where the browser goes afterwards - a path inside the frontend, never a full URL. */
    "returnTo"     TEXT,
    "remember"     BOOLEAN     NOT NULL DEFAULT FALSE,
    "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "expiresAt"    TIMESTAMPTZ NOT NULL,
    "consumedAt"   TIMESTAMPTZ,

    CONSTRAINT oauth_states_pkey PRIMARY KEY ("stateHash"),

    CONSTRAINT oauth_states_mode_check
        CHECK ("mode" IN ('login', 'link')),

    CONSTRAINT oauth_states_userId_fkey
        FOREIGN KEY ("userId") REFERENCES public.users ("id")
            ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_oauth_states_expiry
    ON public.oauth_states USING btree ("expiresAt");

-- The same two changes, for a database that already has the table: attempts made
-- before Facebook existed belong to Google, which is what the default says.
ALTER TABLE public.oauth_states
    ADD COLUMN IF NOT EXISTS "provider" TEXT NOT NULL DEFAULT 'google';

ALTER TABLE public.oauth_states
    ALTER COLUMN "codeVerifier" DROP NOT NULL;

ALTER TABLE public.oauth_states
    DROP CONSTRAINT IF EXISTS oauth_states_provider_check;

ALTER TABLE public.oauth_states
    ADD CONSTRAINT oauth_states_provider_check
        CHECK ("provider" IN ('google', 'facebook'));

-- ------------------------------------------------------------
-- 4. public.oauth_exchange_codes - callback -> application session, once
-- ------------------------------------------------------------
-- Holding the application's session token in the callback URL would put it in
-- browser history, in the referrer of the next request, and in any proxy log.
-- Instead the callback stores a hashed, single-use, two-minute code and hands
-- that to the browser; the frontend trades it for the normal JWT over POST.

CREATE TABLE IF NOT EXISTS public.oauth_exchange_codes
(
    "codeHash"   TEXT        NOT NULL,
    "userId"     UUID        NOT NULL,
    "remember"   BOOLEAN     NOT NULL DEFAULT FALSE,
    "createdAt"  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "expiresAt"  TIMESTAMPTZ NOT NULL,
    "consumedAt" TIMESTAMPTZ,

    CONSTRAINT oauth_exchange_codes_pkey PRIMARY KEY ("codeHash"),

    CONSTRAINT oauth_exchange_codes_userId_fkey
        FOREIGN KEY ("userId") REFERENCES public.users ("id")
            ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_oauth_exchange_codes_expiry
    ON public.oauth_exchange_codes USING btree ("expiresAt");

-- This file defines schema only. It inserts no provider account and no state row,
-- and it holds no credential: the client id, the client secret and the app secret
-- come from the environment of whatever process is running. A database dump cannot
-- sign anybody in, and the frontend never receives any of them.

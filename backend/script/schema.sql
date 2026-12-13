-- ============================================================================
-- Temple Management System - Registration schema
-- Run this in pgAdmin: select database "temple_management" -> Query Tool -> paste -> Run
-- Or just run `npm run seed` and this file is applied automatically.
-- ============================================================================

-- Registration + email verification live in their own PostgreSQL schema, so the admin module's
-- public."users" / public."temples" tables (backend/db/schema.sql) are never touched.
CREATE SCHEMA IF NOT EXISTS registration;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- temples
-- Seeded from frontend/src/data/temples.ts (15 demo temples).
-- committee-member / family-user registrations must reference one of these
-- by temple_code. temple-admin registers a NEW temple later, so their
-- user row has temple_id = NULL.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.temples
(
    id          UUID PRIMARY KEY      DEFAULT gen_random_uuid(),
    code        VARCHAR(32)  NOT NULL UNIQUE, -- e.g. SMB-VIH-0042
    name_en     VARCHAR(255) NOT NULL,
    name_si     VARCHAR(255),
    village_en  VARCHAR(255),
    village_si  VARCHAR(255),
    district_en VARCHAR(100),
    district_si VARCHAR(100),
    postal_code VARCHAR(10),
    status      VARCHAR(20)  NOT NULL DEFAULT 'approved'
        CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- users
-- One row per registration. Role-specific columns are NULL when they do not
-- apply to that role (e.g. nic/address only for family-user).
-- password_hash is bcrypt - never store or return plain text passwords.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.users
(
    id                UUID PRIMARY KEY      DEFAULT gen_random_uuid(),
    role              VARCHAR(30)  NOT NULL
        CHECK (role IN ('temple-admin', 'committee-member', 'family-user', 'super-admin')),
    first_name        VARCHAR(100) NOT NULL,
    last_name         VARCHAR(100) NOT NULL,
    email             VARCHAR(255) NOT NULL UNIQUE,
    phone             VARCHAR(30)  NOT NULL,
    password_hash     TEXT         NOT NULL,

    -- temple link (NULL for temple-admin, who registers a new temple)
    temple_id         UUID         REFERENCES registration.temples (id) ON DELETE SET NULL,
    temple_name       VARCHAR(255), -- snapshot as typed
    temple_code       VARCHAR(32),

    -- temple-admin + committee-member
    designation       VARCHAR(150),
    designation_other VARCHAR(150),

    -- committee-member only
    committee         VARCHAR(150),
    committee_other   VARCHAR(150),

    -- family-user only
    nic               VARCHAR(20) UNIQUE,
    address           TEXT,
    village           VARCHAR(150),
    district          VARCHAR(100),
    postal_code       VARCHAR(10),

    -- email verification (see step "email_verification_tokens" below)
    email_verified    BOOLEAN      NOT NULL DEFAULT FALSE,
    email_verified_at TIMESTAMPTZ,

    /*
     * A Temple Admin registers themselves, and the platform office decides: 'pending' until
     * approved, then 'active'. 'rejected' keeps the row (and the reason) so the decision can be
     * explained and taken back; 'suspended' is the office closing an account that was approved.
     */
    status            VARCHAR(20)  NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended', 'rejected')),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Existing databases created before email verification: add the columns in place.
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

/* ----------------------------------------------------------------------------
 * Temple Admin approval
 *
 * The registration form is open to the public, so a Temple Admin account is not usable the moment it
 * is created: it waits as 'pending' until the platform office approves it. The decision, its reason
 * and who made it are kept on the row, which is the audit trail for this process.
 *
 * These are ALTERs rather than columns in the CREATE above so an existing database picks them up by
 * running this file again (the same way the email-verification columns arrived).
 * -------------------------------------------------------------------------- */
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS approved_by TEXT;
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS review_note TEXT;
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

/* 'rejected' joined the allowed statuses for an existing database as well. */
ALTER TABLE registration.users
    DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE registration.users
    ADD CONSTRAINT users_status_check
        CHECK (status IN ('pending', 'active', 'suspended', 'rejected'));
CREATE INDEX IF NOT EXISTS users_role_status_idx ON registration.users (role, status);

/*
 * Settings the person chose on their own Settings page: interface language and which notices they
 * want. One JSONB document rather than a column per switch, so adding a preference later is a code
 * change only. Existing rows read as an empty document, which the API fills with the defaults.
 */
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

/*
 * Profile picture. Two columns, because Cloudinary needs both: the delivery URL to render, and the
 * public id to destroy the asset when it is replaced or removed. A row with neither value has no
 * picture, and the screens fall back to the person's initials.
 */
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE registration.users
    ADD COLUMN IF NOT EXISTS avatar_public_id TEXT;

CREATE INDEX IF NOT EXISTS idx_users_email ON registration.users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_role ON registration.users (role);
CREATE INDEX IF NOT EXISTS idx_users_temple_id ON registration.users (temple_id);

-- ----------------------------------------------------------------------------
-- email_verification_tokens
-- One active token per user. Only the SHA-256 hash is stored, never the token
-- itself, so a database leak cannot be used to confirm someone's address.
-- A fresh registration / resend replaces the previous row (see the service).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.email_verification_tokens
(
    id          UUID PRIMARY KEY     DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES registration.users (id) ON DELETE CASCADE,
    token_hash  CHAR(64)    NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evt_user_id ON registration.email_verification_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_evt_token_hash ON registration.email_verification_tokens (token_hash);

-- ----------------------------------------------------------------------------
-- password_reset_tokens
-- The forgot-password link. Same rules as email verification: only the
-- SHA-256 hash is stored, one live token per user, and a row is spent
-- (consumed_at) the moment the new password is saved.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.password_reset_tokens
(
    id          UUID PRIMARY KEY     DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES registration.users (id) ON DELETE CASCADE,
    token_hash  CHAR(64)    NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prt_user_id ON registration.password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_prt_token_hash ON registration.password_reset_tokens (token_hash);

-- Keep updated_at fresh
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS
$$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON registration.users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE
    ON registration.users
    FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_temples_updated_at ON registration.temples;
CREATE TRIGGER trg_temples_updated_at
    BEFORE UPDATE
    ON registration.temples
    FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- Seed temples (from frontend/src/data/temples.ts)
-- ----------------------------------------------------------------------------
INSERT INTO registration.temples (code, name_en, name_si, village_en, village_si, district_en, district_si, postal_code)
VALUES ('GNG-VIH-0001', 'Gangaramaya Viharaya', 'ගංගාරාම විහාරය', 'Hunupitiya', 'හුණුපිටිය', 'Colombo', 'කොළඹ',
        '00200'),
       ('BOD-VIH-0002', 'Sri Maha Bodhi Viharaya', 'ශ්‍රී මහා බෝධි විහාරය', 'Colombo 07', 'කොළඹ 07', 'Colombo', 'කොළඹ',
        '00700'),
       ('KLN-VIH-0003', 'Kelaniya Raja Maha Viharaya', 'කැළණිය රජ මහා විහාරය', 'Kelaniya', 'කැළණිය', 'Gampaha', 'ගම්පහ',
        '11600'),
       ('SMB-VIH-0042', 'Sri Sambodhi Maha Viharaya', 'ශ්‍රී සම්බෝධි මහා විහාරය', 'Kadolkele', 'කදොල්කැලේ', 'Gampaha',
        'ගම්පහ', '11500'),
       ('ASG-VIH-0005', 'Asgiri Maha Viharaya', 'අස්ගිරි මහා විහාරය', 'Asgiriya', 'අස්ගිරිය', 'Kandy', 'මහනුවර',
        '20000'),
       ('DLD-VIH-0006', 'Sri Dalada Maligawa', 'ශ්‍රී දළදා මාළිගාව', 'Kandy', 'මහනුවර', 'Kandy', 'මහනුවර', '20000'),
       ('KLT-VIH-0007', 'Kalutara Chaithya Raja Maha Viharaya', 'කළුතර චෛත්‍ය රජ මහා විහාරය', 'Kalutara', 'කළුතර',
        'Kalutara', 'කළුතර', '12000'),
       ('UNW-VIH-0008', 'Unawatuna Sri Sumangala Viharaya', 'උණවටුන ශ්‍රී සුමංගල විහාරය', 'Unawatuna', 'උණවටුන',
        'Galle', 'ගාල්ල', '80600'),
       ('DEV-VIH-0009', 'Devinuwara Sri Vijayasundararama', 'දෙවිනුවර ශ්‍රී විජයසුන්දරාරාමය', 'Devinuwara', 'දෙවිනුවර',
        'Matara', 'මාතර', '81180'),
       ('MIH-VIH-0010', 'Mihintale Raja Maha Viharaya', 'මිහින්තලා රජ මහා විහාරය', 'Mihintale', 'මිහින්තලය',
        'Anuradhapura', 'අනුරාධපුර', '50300'),
       ('MED-VIH-0011', 'Medirigiriya Raja Maha Viharaya', 'මැදිරිගිරිය රජ මහා විහාරය', 'Medirigiriya', 'මැදිරිගිරිය',
        'Polonnaruwa', 'පොළොන්නරුව', '51500'),
       ('RDG-VIH-0012', 'Ridigama Raja Maha Viharaya', 'රිදීගම රජ මහා විහාරය', 'Ridigama', 'රිදීගම', 'Kurunegala',
        'කුරුණෑගල', '60700'),
       ('EMB-VIH-0013', 'Embilipitiya Sri Sambuddha Viharaya', 'ඇඹිලිපිටිය ශ්‍රී සම්බුද්ධ විහාරය', 'Embilipitiya',
        'ඇඹිලිපිටිය', 'Ratnapura', 'රත්නපුර', '70200'),
       ('MHI-VIH-0014', 'Mahiyangana Raja Maha Viharaya', 'මහියංගන රජ මහා විහාරය', 'Mahiyanganaya', 'මහියංගනය',
        'Badulla', 'බදුල්ල', '90700'),
       ('NAW-VIH-0015', 'Nawala Purana Viharaya', 'නාවල පුරාණ විහාරය', 'Nawala', 'නාවල', 'Colombo', 'කොළඹ', '00560')
ON CONFLICT (code) DO NOTHING;
/* ---------------------------------------------------------------------------
 * Super Administrator
 * The approval actions belong to this role, so the role check has to allow it.
 * Both statements are safe to run on an existing database.
 * ------------------------------------------------------------------------- */
ALTER TABLE registration.users
    DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE registration.users
    ADD CONSTRAINT users_role_check
        CHECK (role IN ('temple-admin', 'committee-member', 'family-user', 'super-admin'));
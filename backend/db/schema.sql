-- ==============================================================================
-- TEMPLE MANAGEMENT SYSTEM - POSTGRESQL DATABASE SCHEMA
-- ==============================================================================
-- INSTRUCTIONS TO INITIALIZE THIS DATABASE:
--
-- METHOD 1: Using pgAdmin 4 (GUI - Recommended)
--   1. Open pgAdmin 4 and connect to your local PostgreSQL server.
--   2. Right-click on your database ('temple_db') -> Select 'Query Tool'.
--   3. Copy and paste the entire contents of this file into the Query Editor.
--   4. Press F5 (or click the Execute ▶ icon) to create all tables and constraints.
--
-- METHOD 2: Using PostgreSQL Command Line (psql)
--   Open terminal/command prompt and run:
--     psql -U postgres -d temple_db -f "backend/db/schema.sql"
-- ==============================================================================

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- temples
-- ONE temple table for the whole system. It carries both the register fields the
-- module uses (id/code/name/address/village/district/postalCode/qr) and the ones the
-- registration flow needs (name_si, village_si, district_si, status), because a temple
-- registered by a Temple Admin is the same temple the modules show. The extra record
-- columns (chiefIncumbent, province, ...) are added by db/temple-records.sql.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "temples"
(
    "id"           TEXT         NOT NULL DEFAULT gen_random_uuid()::text,
    "code"         TEXT         NOT NULL,
    "name"         TEXT         NOT NULL,
    "name_si"      TEXT,
    "address"      TEXT,
    "village"      TEXT,
    "village_si"   TEXT,
    "district"     TEXT,
    "district_si"  TEXT,
    "postalCode"   TEXT,
    "qrCodeUrl"    TEXT,
    "qrCodeData"   TEXT,
    /* The record's review state: 'Active', 'Pending approval', 'Changes requested',
       'Deletion requested', 'Deletion scheduled'. A temple that comes in through the registration
       form is Active - whether the office let it in is `availability` below, not this column, so the
       two vocabularies never meet. */
    "status"       TEXT         NOT NULL DEFAULT 'Active',
    /* Whether Quick Solutions (PVT) Ltd. lets this temple take registrations: approved / pending / rejected /
       suspended. Kept apart from the workflow column so the register's wording never decides access. */
    "availability" TEXT         NOT NULL DEFAULT 'approved',
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "temples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
-- ----------------------------------------------------------------------------
-- users
-- ONE user table for the whole system: the account (sign-in, role, approval status,
-- verification, preferences, picture) and the committee profile the modules show
-- (committee, designation, permissions, deactivation). A person registers once and
-- every screen reads that one row - there is no second user table anywhere.
--
-- Role decides which columns are meaningful: a family user fills address/village,
-- a committee member fills committee/designation, a temple admin fills designation.
-- A column that does not apply to the role stays NULL.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "users"
(
    "id"                      UUID         NOT NULL DEFAULT gen_random_uuid(),
    "role"                    VARCHAR(30)  NOT NULL DEFAULT 'family-user',
    "first_name"              VARCHAR(100) NOT NULL,
    "last_name"               VARCHAR(100) NOT NULL,
    /* The full name the module lists and prints; kept equal to first + last by the API. */
    "name"                    TEXT         NOT NULL,
    "alias"                   TEXT,
    "email"                   VARCHAR(255) NOT NULL,
    "phone"                   VARCHAR(30),
    "password_hash"           TEXT         NOT NULL,
    "nic"                     VARCHAR(20),

    /* The temple this person belongs to. NULL for a temple admin, who registers a new one. */
    "temple_id"               TEXT,
    "temple_name"             VARCHAR(255),
    "temple_code"             VARCHAR(32),

    /* Temple admin + committee member. */
    "designation"             VARCHAR(150),
    "designation_other"       VARCHAR(150),
    "custom_designation"      TEXT,

    /* Committee member only. */
    "committee_name"          TEXT, /* a committee member's committee; NULL for the other roles */
    "custom_committee_name"   TEXT,

    /* Family user only. */
    "address"                 TEXT,
    "village"                 VARCHAR(150),
    "district"                VARCHAR(100),
    "postal_code"             VARCHAR(10),

    /* Account state. */
    "status"                  VARCHAR(20)  NOT NULL DEFAULT 'pending',
    "is_permanent"            BOOLEAN      NOT NULL DEFAULT false,
    "email_verified"          BOOLEAN      NOT NULL DEFAULT FALSE,
    "email_verified_at"       TIMESTAMPTZ,
    "approved_at"             TIMESTAMPTZ,
    "approved_by"             TEXT,
    "review_note"             TEXT,
    "reviewed_at"             TIMESTAMPTZ,

    /* Settings the person chose: language and which notices they want. */
    "preferences"             JSONB        NOT NULL DEFAULT '{}'::jsonb,

    /* Picture: the URL to render and the Cloudinary id to destroy it by. */
    "avatar_url"              TEXT,
    "avatar_public_id"        TEXT,
    /* Initials tile the module falls back to when there is no picture. */
    "avatar"                  TEXT                  DEFAULT 'U',
    "avatar_bg"               TEXT                  DEFAULT 'bg-emerald-100',
    "avatar_color"            TEXT                  DEFAULT 'text-emerald-800',

    /* Deactivation, kept with the reason so the office can explain it later. */
    "deactivate_reason"       TEXT,
    "deactivate_notes"        TEXT,
    "deactivate_notify_email" BOOLEAN      NOT NULL DEFAULT true,
    "deactivated_at"          TIMESTAMP(3),

    /* Committee permissions. */
    "perm_family"             BOOLEAN      NOT NULL DEFAULT true,
    "perm_dana"               BOOLEAN      NOT NULL DEFAULT true,
    "perm_notices"            BOOLEAN      NOT NULL DEFAULT true,
    "perm_finance"            BOOLEAN      NOT NULL DEFAULT false,

    /* Profile completion portal: whether the details this role needs are all stored. */
    "profile_completed"       BOOLEAN      NOT NULL DEFAULT FALSE,
    "profile_completed_at"    TIMESTAMPTZ,

    "created_at"              TIMESTAMPTZ  NOT NULL DEFAULT now(),
    "updated_at"              TIMESTAMPTZ  NOT NULL DEFAULT now(),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "families"
(
    "id"                TEXT         NOT NULL,
    "familyCode"        TEXT         NOT NULL,
    "templeId"          TEXT         NOT NULL,
    "firstName"         TEXT         NOT NULL,
    "lastName"          TEXT         NOT NULL,
    "name"              TEXT         NOT NULL,
    "alias"             TEXT,
    "nic"               TEXT         NOT NULL,
    "email"             TEXT,
    "phone"             TEXT         NOT NULL,
    "address"           TEXT         NOT NULL,
    "village"           TEXT         NOT NULL,
    "district"          TEXT         NOT NULL,
    "postalCode"        TEXT,
    "ward"              TEXT         NOT NULL DEFAULT 'temple-road',
    "passwordHash"      TEXT,
    "status"            TEXT         NOT NULL DEFAULT 'Active',
    "enrollmentMode"    TEXT         NOT NULL DEFAULT 'Admin-Assisted Clergy Registration',
    "enrollmentType"    TEXT         NOT NULL DEFAULT 'manual',
    "certificateNumber" TEXT,
    "familyQrPass"      TEXT,
    "deactivateReason"  TEXT,
    "deactivateNotes"   TEXT,
    "danaTurnNotes"     TEXT,
    "clericalNotes"     TEXT,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL,

    CONSTRAINT "families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "family_members"
(
    "id"           TEXT         NOT NULL,
    "familyId"     TEXT         NOT NULL,
    "fullName"     TEXT         NOT NULL,
    "relationship" TEXT         NOT NULL DEFAULT 'Dependent',
    "age"          INTEGER,
    "gender"       TEXT                  DEFAULT 'Male',
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL,

    CONSTRAINT "family_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "family_transfers"
(
    "id"                    TEXT         NOT NULL,
    "familyId"              TEXT         NOT NULL,
    "sourceTempleId"        TEXT         NOT NULL,
    "destinationTempleId"   TEXT,
    "destinationTemple"     TEXT         NOT NULL,
    "destinationTempleCode" TEXT,
    "destinationDistrict"   TEXT         NOT NULL,
    "transferReason"        TEXT         NOT NULL,
    "effectiveDate"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorizedBy"          TEXT         NOT NULL,
    "clergyRemarks"         TEXT,
    "issueCertificate"      BOOLEAN      NOT NULL DEFAULT true,
    "transferDanaHistory"   BOOLEAN      NOT NULL DEFAULT true,
    "notifyReceivingTemple" BOOLEAN      NOT NULL DEFAULT true,
    "certificateNumber"     TEXT,
    "status"                TEXT         NOT NULL DEFAULT 'Completed',
    "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"             TIMESTAMP(3) NOT NULL,

    CONSTRAINT "family_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "audit_logs"
(
    "id"          TEXT         NOT NULL,
    "auditCode"   TEXT         NOT NULL,
    "templeId"    TEXT,
    "adminName"   TEXT         NOT NULL,
    "adminRole"   TEXT         NOT NULL,
    "targetType"  TEXT         NOT NULL,
    "targetName"  TEXT         NOT NULL,
    "targetId"    TEXT         NOT NULL,
    "action"      TEXT         NOT NULL,
    "reason"      TEXT,
    "statusBadge" TEXT         NOT NULL DEFAULT 'active',
    "timestamp"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "temples_code_key" ON "temples" ("code");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users" ("email");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "users_nic_key" ON "users" ("nic");

-- One phone number, one account. Phones are stored as ten digits (utils/phone.ts normalises
-- "+94 77 123 4567" and "0771234567" to the same value before insert), so this index is what stops
-- a number being used to register twice. NULL is still allowed: not every account has one yet.
CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_key" ON "users" ("phone") WHERE "phone" IS NOT NULL;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "users_temple_id_idx" ON "users" ("temple_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "users_email_lower_idx" ON "users" (LOWER("email"));

-- CreateIndex
CREATE INDEX IF NOT EXISTS "users_status_idx" ON "users" ("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "families_familyCode_key" ON "families" ("familyCode");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "families_nic_key" ON "families" ("nic");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "families_templeId_idx" ON "families" ("templeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "families_phone_idx" ON "families" ("phone");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "families_ward_idx" ON "families" ("ward");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "families_status_idx" ON "families" ("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "family_members_familyId_idx" ON "family_members" ("familyId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "family_transfers_familyId_idx" ON "family_transfers" ("familyId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "family_transfers_sourceTempleId_idx" ON "family_transfers" ("sourceTempleId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "family_transfers_destinationTempleId_idx" ON "family_transfers" ("destinationTempleId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "audit_logs_auditCode_key" ON "audit_logs" ("auditCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "audit_logs_templeId_idx" ON "audit_logs" ("templeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "audit_logs_targetType_idx" ON "audit_logs" ("targetType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs" ("action");

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey

-- AddForeignKey


-- ----------------------------------------------------------------------------
-- email_verification_tokens / password_reset_tokens
-- Both hang off the one user table above. Only the SHA-256 hash of a token is
-- stored, never the token itself.
-- ----------------------------------------------------------------------------
-- email_verification_tokens
-- One active token per user. Only the SHA-256 hash is stored, never the token
-- itself, so a database leak cannot be used to confirm someone's address.
-- A fresh registration / resend replaces the previous row (see the service).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_verification_tokens
(
    id          UUID PRIMARY KEY     DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash  CHAR(64)    NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evt_user_id ON email_verification_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_evt_token_hash ON email_verification_tokens (token_hash);

-- ----------------------------------------------------------------------------
-- password_reset_tokens
-- The forgot-password link. Same rules as email verification: only the
-- SHA-256 hash is stored, one live token per user, and a row is spent
-- (consumed_at) the moment the new password is saved.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_tokens
(
    id          UUID PRIMARY KEY     DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash  CHAR(64)    NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prt_user_id ON password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_prt_token_hash ON password_reset_tokens (token_hash);

-- Keep updated_at fresh
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS
$$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE
    ON users
    FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

/* The temples table keeps the module's camelCase timestamp columns, so it needs its own trigger. */
CREATE OR REPLACE FUNCTION set_updated_at_camel() RETURNS trigger AS
$$
BEGIN
    NEW."updatedAt" = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_temples_updated_at ON temples;
CREATE TRIGGER trg_temples_updated_at
    BEFORE UPDATE
    ON temples
    FOR EACH ROW
EXECUTE FUNCTION set_updated_at_camel();

/* ---------------------------------------------------------------------------
 * Super Administrator
 * The approval actions belong to this role, so the role check has to allow it.
 * Both statements are safe to run on an existing database.
 * ------------------------------------------------------------------------- */
ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
    ADD CONSTRAINT users_role_check
        CHECK (role IN ('temple-admin', 'committee-member', 'family-user', 'super-admin',
                        'official', 'admin', 'member'));

/* Profile completion is read on every sign-in; add it to databases created before it existed. */
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS "profile_completed" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS "profile_completed_at" TIMESTAMPTZ;

/* The module's own account states ('deactivated', 'permanent') live in the same column. */
ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users
    ADD CONSTRAINT users_status_check
        CHECK (status IN ('pending', 'active', 'suspended', 'rejected', 'deactivated', 'permanent'));


-- ----------------------------------------------------------------------------
-- email_verification_tokens / password_reset_tokens
-- Both hang off the one user table above. Only the SHA-256 hash of a token is
-- stored, never the token itself.
-- ----------------------------------------------------------------------------
-- email_verification_tokens
-- One active token per user. Only the SHA-256 hash is stored, never the token
-- itself, so a database leak cannot be used to confirm someone's address.
-- A fresh registration / resend replaces the previous row (see the service).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_verification_tokens
(
    id          UUID PRIMARY KEY     DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash  CHAR(64)    NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evt_user_id ON email_verification_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_evt_token_hash ON email_verification_tokens (token_hash);

-- ----------------------------------------------------------------------------
-- password_reset_tokens
-- The forgot-password link. Same rules as email verification: only the
-- SHA-256 hash is stored, one live token per user, and a row is spent
-- (consumed_at) the moment the new password is saved.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_tokens
(
    id          UUID PRIMARY KEY     DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash  CHAR(64)    NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prt_user_id ON password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_prt_token_hash ON password_reset_tokens (token_hash);

-- Keep updated_at fresh
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS
$$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE
    ON users
    FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

/* The temples table keeps the module's camelCase timestamp columns, so it needs its own trigger. */
CREATE OR REPLACE FUNCTION set_updated_at_camel() RETURNS trigger AS
$$
BEGIN
    NEW."updatedAt" = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_temples_updated_at ON temples;
CREATE TRIGGER trg_temples_updated_at
    BEFORE UPDATE
    ON temples
    FOR EACH ROW
EXECUTE FUNCTION set_updated_at_camel();

/* ---------------------------------------------------------------------------
 * Super Administrator
 * The approval actions belong to this role, so the role check has to allow it.
 * Both statements are safe to run on an existing database.
 * ------------------------------------------------------------------------- */
ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
    ADD CONSTRAINT users_role_check
        CHECK (role IN ('temple-admin', 'committee-member', 'family-user', 'super-admin',
                        'official', 'admin', 'member'));

/* The module's own account states ('deactivated', 'permanent') live in the same column. */
ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users
    ADD CONSTRAINT users_status_check
        CHECK (status IN ('pending', 'active', 'suspended', 'rejected', 'deactivated', 'permanent'));

-- ----------------------------------------------------------------------------
-- Foreign keys
-- Written as one guarded block per key so this file can be applied to a database that
-- already has some of them.
-- ----------------------------------------------------------------------------
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'users_temple_id_fkey'
                         AND conrelid = 'users'::regclass) THEN
            ALTER TABLE "users"
                ADD CONSTRAINT "users_temple_id_fkey" FOREIGN KEY ("temple_id") REFERENCES "temples" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
    END
$$;
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'families_templeId_fkey'
                         AND conrelid = 'families'::regclass) THEN
            ALTER TABLE "families"
                ADD CONSTRAINT "families_templeId_fkey" FOREIGN KEY ("templeId") REFERENCES "temples" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        END IF;
    END
$$;
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'family_members_familyId_fkey'
                         AND conrelid = 'family_members'::regclass) THEN
            ALTER TABLE "family_members"
                ADD CONSTRAINT "family_members_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
    END
$$;
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'family_transfers_familyId_fkey'
                         AND conrelid = 'family_transfers'::regclass) THEN
            ALTER TABLE "family_transfers"
                ADD CONSTRAINT "family_transfers_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
    END
$$;
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'family_transfers_sourceTempleId_fkey'
                         AND conrelid = 'family_transfers'::regclass) THEN
            ALTER TABLE "family_transfers"
                ADD CONSTRAINT "family_transfers_sourceTempleId_fkey" FOREIGN KEY ("sourceTempleId") REFERENCES "temples" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
        END IF;
    END
$$;
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'family_transfers_destinationTempleId_fkey'
                         AND conrelid = 'family_transfers'::regclass) THEN
            ALTER TABLE "family_transfers"
                ADD CONSTRAINT "family_transfers_destinationTempleId_fkey" FOREIGN KEY ("destinationTempleId") REFERENCES "temples" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
    END
$$;
DO
$$
    BEGIN
        IF NOT EXISTS (SELECT 1
                       FROM pg_constraint
                       WHERE conname = 'audit_logs_templeId_fkey'
                         AND conrelid = 'audit_logs'::regclass) THEN
            ALTER TABLE "audit_logs"
                ADD CONSTRAINT "audit_logs_templeId_fkey" FOREIGN KEY ("templeId") REFERENCES "temples" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
        END IF;
    END
$$;
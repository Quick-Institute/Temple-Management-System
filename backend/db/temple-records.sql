/*
 * Temple information pages - schema
 * ---------------------------------------------------------------------------
 * The frontend pages under src/pages/temple/ render a rich temple record: 33 fields plus six
 * child collections (facilities, Dana sessions, bank details, Co-Administrators, committee,
 * seating capacity, documents). `public.temples` only holds id/code/name/address/village/
 * district/postalCode, so this file adds the missing columns and the child tables.
 *
 * Run once per database:
 *   psql "$DATABASE_URL" -f db/schema.sql            -- base tables (temples, users, families ...)
 *   psql "$DATABASE_URL" -f db/temple-records.sql    -- this file, on top
 *
 * Safe to run twice: every statement is IF NOT EXISTS.
 */

/* ------------------------------- main table ------------------------------- */

ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "registrationId" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "type" TEXT;
/* The free-text temple type, filled in only when "type" is 'Other'. */
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "typeOther" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'Pending approval';
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "established" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "chiefIncumbent" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "gnDivision" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "dsDivision" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "province" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "phone" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "phoneAlt" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "email" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "website" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "landExtent" TEXT;

/* Lists, in the order the pages print them. Arrays keep the order without a sort column. */
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "facilities" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "danaSessions" TEXT[] NOT NULL DEFAULT '{}';

/* Banking card on the details page. */
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "bankName" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "bankBranch" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "bankAccountName" TEXT;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "bankAccountNumber" TEXT;

/* Lifecycle dates shown on the registration card. */
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "submittedOn" DATE;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "approvedOn" DATE;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "deletionRequestedOn" DATE;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;

/*
 * Deletion window. When the Super Administrator confirms a deletion request the temple is
 * disconnected from its users at once and erased after `deleteAfter` - three days later, by the
 * retention sweep (src/services/templeRetention.ts) or `npm run purge:temples`.
 * Until then the decision can be taken back, which is why the data is not removed immediately.
 */
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "deletionScheduledOn" DATE;
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "deleteAfter" DATE;

/* A registration id is unique when it exists; 'Pending approval' records have none. */
CREATE UNIQUE INDEX IF NOT EXISTS "temples_registrationId_key"
    ON public."temples" ("registrationId")
    WHERE "registrationId" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "temples_status_idx" ON public."temples" ("status");
CREATE INDEX IF NOT EXISTS "temples_deleteAfter_idx" ON public."temples" ("deleteAfter");
CREATE INDEX IF NOT EXISTS "temples_district_idx" ON public."temples" ("district");

/* ------------------------------ child tables ------------------------------ */

/*
 * Temple Admin accounts that control the record. A chief incumbent may hold more than one temple,
 * and a second admin (or an assistant) holds the same rights - which is why this is a list.
 */
CREATE TABLE IF NOT EXISTS public."temple_owners"
(
    "templeId" TEXT NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "email"    TEXT NOT NULL,
    PRIMARY KEY ("templeId", "email")
);
CREATE INDEX IF NOT EXISTS "temple_owners_email_idx" ON public."temple_owners" ("email");

/* Seating capacity rows ("Dana hall: 250"). */
CREATE TABLE IF NOT EXISTS public."temple_capacity"
(
    "id"       TEXT    NOT NULL PRIMARY KEY,
    "templeId" TEXT    NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "label"    TEXT,
    "seats"    TEXT,
    "position" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "temple_capacity_temple_idx" ON public."temple_capacity" ("templeId", "position");

/*
 * Co-Administrators appointed by the Temple Admin. A person may serve only one temple, so the
 * email is unique across the table - the same rule the store enforces in the browser.
 */
CREATE TABLE IF NOT EXISTS public."temple_co_admins"
(
    "id"          TEXT    NOT NULL PRIMARY KEY,
    "templeId"    TEXT    NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "role"        TEXT    NOT NULL,
    "name"        TEXT    NOT NULL,
    "email"       TEXT    NOT NULL,
    "phone"       TEXT,
    "reference"   TEXT,
    "appointedOn" DATE,
    "status"      TEXT    NOT NULL DEFAULT 'Active',
    "position"    INTEGER NOT NULL DEFAULT 0
);
/*
 * What one Co-Administrator is allowed to do, granted by their Temple Admin. A document rather than
 * a column per function, so the list of permissions can grow without a migration:
 *   {"viewDanaSlots": "full", "registerFamilyQr": "view", ...}
 * An absent key means "none" - a new Co-Administrator starts with no extra rights.
 */
ALTER TABLE public."temple_co_admins"
    ADD COLUMN IF NOT EXISTS "permissions" JSONB NOT NULL DEFAULT '{}'::jsonb;

/* Unique per temple, not across the whole system: one person can serve on more than one
   temple's committee, and with a single temples table those rows are no longer distinct. */
DROP INDEX IF EXISTS "temple_co_admins_email_key";
CREATE UNIQUE INDEX IF NOT EXISTS "temple_co_admins_temple_email_key"
    ON public."temple_co_admins" ("templeId", LOWER("email"));
CREATE INDEX IF NOT EXISTS "temple_co_admins_temple_idx" ON public."temple_co_admins" ("templeId", "position");

/* Dayaka Sabha committee members, as listed on the details page. */
CREATE TABLE IF NOT EXISTS public."temple_committee"
(
    "templeId" TEXT    NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "role"     TEXT    NOT NULL,
    "name"     TEXT    NOT NULL,
    "phone"    TEXT,
    "position" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "temple_committee_temple_idx" ON public."temple_committee" ("templeId", "position");

/* Documents card. Files live elsewhere; this is the list of names and dates. */
CREATE TABLE IF NOT EXISTS public."temple_documents"
(
    "templeId" TEXT    NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "name"     TEXT    NOT NULL,
    "kind"     TEXT,
    "updated"  TEXT,
    "position" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "temple_documents_temple_idx" ON public."temple_documents" ("templeId", "position");
/*
 * Community suggestions (§10.2.14, AC-17.16.*) and the family transfer ledger
 * (BRULE-13, BRULE-27, AC-17.13.*).
 *
 * Both tables started life as a browser demo: suggestions were posted to a copy of this server that
 * was never mounted, and a family transfer was a localStorage array. Server-side enforcement
 * (AC-17.13.13) needs both written here instead.
 *
 * Safe to apply more than once: every statement is IF NOT EXISTS, so an older deployment that
 * already has `suggestions` from database.sql only gains the columns added below.
 */

/* ------------------------------- suggestions ------------------------------- */

CREATE TABLE IF NOT EXISTS public."suggestions"
(
    "id"              SERIAL PRIMARY KEY,
    "name"            VARCHAR(100) NOT NULL,
    "email"           VARCHAR(100),
    "category"        VARCHAR(50)  NOT NULL,
    "suggestion_text" TEXT         NOT NULL,
    "is_anonymous"    BOOLEAN     DEFAULT FALSE,
    "status"          VARCHAR(20) DEFAULT 'pending',
    "created_at"      TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,

    /*
     * Which temple the idea belongs to. AC-17.16.3/4 scope "view and manage submissions submitted to
     * their temple", so a suggestion without a temple can only be read by the platform role.
     */
    "templeId"        TEXT,
    "reviewedBy"      TEXT,
    "reviewedAt"      TIMESTAMP(3),
    "reviewNote"      TEXT,

    CONSTRAINT "suggestions_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);

/* An existing database.sql table gains the same columns without losing its rows. */
ALTER TABLE public."suggestions"
    ADD COLUMN IF NOT EXISTS "templeId" TEXT;
ALTER TABLE public."suggestions"
    ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT;
ALTER TABLE public."suggestions"
    ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
ALTER TABLE public."suggestions"
    ADD COLUMN IF NOT EXISTS "reviewNote" TEXT;

/*
 * The status column predates the CHECK above on an old table, and a demo row could hold anything.
 * Normalising it first is what lets the constraint be added at all.
 */
UPDATE public."suggestions"
SET "status" = 'pending'
WHERE "status" IS NULL
   OR LOWER("status") NOT IN ('pending', 'approved', 'rejected');

CREATE INDEX IF NOT EXISTS "suggestions_templeId_idx" ON public."suggestions" ("templeId");
CREATE INDEX IF NOT EXISTS "suggestions_status_idx" ON public."suggestions" ("status");

/* ------------------------------ family transfers --------------------------- */

/*
 * `family_transfers` is created by db/schema.sql. A self-service transfer (BRULE-13) is the same
 * ledger row with `initiatedBy` = 'self-service' and status 'Completed': the proposal says the move
 * needs no administrator approval, so there is nothing to wait for and nothing to review.
 */
ALTER TABLE public."family_transfers"
    ADD COLUMN IF NOT EXISTS "initiatedBy" TEXT NOT NULL DEFAULT 'self-service';
ALTER TABLE public."family_transfers"
    ADD COLUMN IF NOT EXISTS "requestedByEmail" TEXT;
/* The account that asked, when it is not the family's own address (an assisted transfer). */
ALTER TABLE public."family_transfers"
    ADD COLUMN IF NOT EXISTS "requestNote" TEXT;

CREATE INDEX IF NOT EXISTS "family_transfers_status_idx" ON public."family_transfers" ("status");
CREATE INDEX IF NOT EXISTS "family_transfers_destinationTempleCode_idx" ON public."family_transfers" ("destinationTempleCode");
-- Additive repair for databases created before the Activities & Events lifecycle rollout.
-- Existing rows are retained. Every addition is idempotent so the migration can be rerun safely.
BEGIN;

-- Temple record readers select these optional fields on every page load.
ALTER TABLE public."temples"
    ADD COLUMN IF NOT EXISTS "typeOther" TEXT,
    ADD COLUMN IF NOT EXISTS "deletionScheduledOn" DATE,
    ADD COLUMN IF NOT EXISTS "deleteAfter" DATE;

-- Event model queries select these lifecycle and registration fields.
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "publishAt" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT,
    ADD COLUMN IF NOT EXISTS "registrationRequired" BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS "capacity" INTEGER,
    ADD COLUMN IF NOT EXISTS "waitlistEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS "registrationDeadline" TIMESTAMPTZ;

ALTER TABLE public.communication_events
    DROP CONSTRAINT IF EXISTS communication_events_status_check;
ALTER TABLE public.communication_events
    ADD CONSTRAINT communication_events_status_check
        CHECK ("status" IN ('draft', 'pending_approval', 'approved', 'scheduled', 'published', 'cancelled', 'completed', 'rejected'));
ALTER TABLE public.communication_events
    DROP CONSTRAINT IF EXISTS communication_events_capacity_check;
ALTER TABLE public.communication_events
    ADD CONSTRAINT communication_events_capacity_check
        CHECK ("capacity" IS NULL OR "capacity" > 0);

CREATE INDEX IF NOT EXISTS idx_communication_events_temple
    ON public.communication_events ("templeId");
CREATE INDEX IF NOT EXISTS idx_communication_events_status
    ON public.communication_events ("templeId", "status");
CREATE INDEX IF NOT EXISTS idx_communication_events_start
    ON public.communication_events ("templeId", "startAt");

-- Registration and waitlist state are separate from attendance history.
CREATE TABLE IF NOT EXISTS public.event_registrations (
    "id" TEXT PRIMARY KEY,
    "templeId" TEXT NOT NULL REFERENCES public."temples"("id") ON DELETE CASCADE,
    "eventId" TEXT NOT NULL REFERENCES public.communication_events("id") ON DELETE CASCADE,
    "userId" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL CHECK ("status" IN ('registered', 'waitlisted', 'cancelled')),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("eventId", "userId")
);
CREATE INDEX IF NOT EXISTS idx_event_registrations_event_status
    ON public.event_registrations ("eventId", "status", "createdAt");

CREATE TABLE IF NOT EXISTS public.event_reminders (
    "id" TEXT PRIMARY KEY,
    "templeId" TEXT NOT NULL REFERENCES public."temples"("id") ON DELETE CASCADE,
    "eventId" TEXT NOT NULL REFERENCES public.communication_events("id") ON DELETE CASCADE,
    "userId" TEXT NOT NULL,
    "minutesBefore" INTEGER NOT NULL CHECK ("minutesBefore" IN (0, 15, 60, 1440, 2880)),
    "sentAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "lastError" TEXT,
    UNIQUE ("eventId", "userId")
);
ALTER TABLE public.event_reminders ADD COLUMN IF NOT EXISTS "lastError" TEXT;
CREATE INDEX IF NOT EXISTS idx_event_reminders_due
    ON public.event_reminders ("sentAt", "eventId");

-- Event history intentionally has no event FK so deletion history survives event deletion.
CREATE TABLE IF NOT EXISTS public.event_history (
    "id" TEXT PRIMARY KEY,
    "templeId" TEXT NOT NULL REFERENCES public."temples"("id") ON DELETE CASCADE,
    "eventId" TEXT NOT NULL,
    "userId" TEXT,
    "action" VARCHAR(50) NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_event_history_temple_event_created
    ON public.event_history ("templeId", "eventId", "createdAt" DESC);

COMMIT;

CREATE TABLE IF NOT EXISTS public.communication_notification_dispatch_attempts (
    "id" UUID PRIMARY KEY,
    "templeId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL CHECK ("sourceType" IN ('announcement', 'event')),
    "sourceId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL CHECK ("attemptNumber" > 0),
    "status" TEXT NOT NULL CHECK ("status" IN ('processing', 'completed', 'failed')),
    "eligibleRecipients" INTEGER NOT NULL DEFAULT 0 CHECK ("eligibleRecipients" >= 0),
    "createdNotifications" INTEGER NOT NULL DEFAULT 0 CHECK ("createdNotifications" >= 0),
    "duplicatesSkipped" INTEGER NOT NULL DEFAULT 0 CHECK ("duplicatesSkipped" >= 0),
    "failureReason" TEXT,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "completedAt" TIMESTAMPTZ,
    UNIQUE ("templeId", "sourceType", "sourceId", "attemptNumber")
);

CREATE INDEX IF NOT EXISTS idx_communication_dispatch_attempts_source
    ON public.communication_notification_dispatch_attempts ("templeId", "sourceType", "sourceId", "attemptNumber" DESC);

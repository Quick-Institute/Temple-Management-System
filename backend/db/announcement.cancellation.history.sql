-- Additive, data-preserving upgrade for announcement cancellation history and notification retries.
-- Apply once after reviewing the target development/production schema. No existing rows are removed.
BEGIN;

ALTER TABLE public.communication_announcements
    ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT,
    ADD COLUMN IF NOT EXISTS "cancelledByUserId" TEXT,
    ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "cancellationDispatchCompletedAt" TIMESTAMPTZ;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.communication_notifications
        WHERE "relatedEntityType" = 'announcement_cancelled'
          AND "relatedEntityId" IS NOT NULL
          AND "recipientUserId" IS NOT NULL
        GROUP BY "templeId", "recipientUserId", "channel", "relatedEntityType", "relatedEntityId"
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate announcement cancellation notifications exist; review them before applying the unique index.';
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_announcement_cancellation_notification_once
    ON public.communication_notifications (
        "templeId", "recipientUserId", "channel", "relatedEntityType", "relatedEntityId"
    )
    WHERE "relatedEntityType" = 'announcement_cancelled'
      AND "relatedEntityId" IS NOT NULL
      AND "recipientUserId" IS NOT NULL;

COMMIT;

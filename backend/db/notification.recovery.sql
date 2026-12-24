-- Additive recovery metadata. Existing notification, delivery, event, and user records are untouched.
ALTER TABLE public.communication_notifications
    ADD COLUMN IF NOT EXISTS "processingAt" TIMESTAMPTZ;

ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "notificationDispatchPending" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.communication_announcements
    ADD COLUMN IF NOT EXISTS "notificationDispatchType" TEXT;

ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "notificationDispatchType" TEXT;

CREATE INDEX IF NOT EXISTS idx_communication_events_notification_recovery
    ON public.communication_events ("status", "notificationDispatchPending", "updatedAt")
    WHERE "notificationDispatchPending" = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_communication_notification_updates_once
    ON public.communication_notifications ("templeId", "recipientUserId", "channel", "relatedEntityType", "relatedEntityId")
    WHERE "relatedEntityType" LIKE 'announcement_update:%'
       OR "relatedEntityType" LIKE 'event_update:%';

-- Temple Management System
-- Communications Module Database Schema

BEGIN;

-- 1. EVENTS
CREATE TABLE IF NOT EXISTS public.communication_events
(
    "id"               TEXT PRIMARY KEY,
    "templeId"         TEXT         NOT NULL
        REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "title"            VARCHAR(200) NOT NULL,
    "description"      TEXT,
    "category"         VARCHAR(80),
    "venue"            VARCHAR(250),
    "startAt"          TIMESTAMPTZ  NOT NULL,
    "endAt"            TIMESTAMPTZ,
    "isRecurring"      BOOLEAN      NOT NULL DEFAULT FALSE,
    "recurrenceRule"   JSONB,
    "audience"         JSONB        NOT NULL DEFAULT '{
      "type": "all_families"
    }'::jsonb,
    "status"           VARCHAR(30)  NOT NULL DEFAULT 'draft'
        CHECK ("status" IN (
                            'draft', 'pending_approval', 'approved',
                            'published', 'cancelled', 'rejected'
            )),
    "createdByUserId"  TEXT         NOT NULL,
    "createdByRole"    VARCHAR(50)  NOT NULL,
    "approvedByUserId" TEXT,
    "approvedAt"       TIMESTAMPTZ,
    "publishedAt"      TIMESTAMPTZ,
    "createdAt"        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    "updatedAt"        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK ("endAt" IS NULL OR "endAt" > "startAt")
);

-- Additive lifecycle fields and workflow tables; existing communications records are preserved.
ALTER TABLE public.communication_events
    DROP CONSTRAINT IF EXISTS communication_events_status_check;
ALTER TABLE public.communication_events
    ADD CONSTRAINT communication_events_status_check
        CHECK ("status" IN ('draft', 'pending_approval', 'approved', 'scheduled', 'published', 'cancelled', 'completed',
                            'rejected'));
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "publishAt" TIMESTAMPTZ;
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "cancellationReason" TEXT;
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "registrationRequired" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "capacity" INTEGER CHECK ("capacity" IS NULL OR "capacity" > 0);
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "waitlistEnabled" BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "registrationDeadline" TIMESTAMPTZ;
/* Dispatch recovery: a published/re-published notice is queued here until every recipient has been
   notified, so a server that restarts mid-dispatch finishes the job instead of dropping it. */
ALTER TABLE public.communication_events
    ADD COLUMN IF NOT EXISTS "notificationDispatchPending" BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS "notificationDispatchType"    TEXT;

CREATE TABLE IF NOT EXISTS public.event_registrations
(
    "id"        TEXT PRIMARY KEY,
    "templeId"  TEXT        NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "eventId"   TEXT        NOT NULL REFERENCES public.communication_events ("id") ON DELETE CASCADE,
    "userId"    TEXT        NOT NULL,
    "status"    VARCHAR(20) NOT NULL CHECK ("status" IN ('registered', 'waitlisted', 'cancelled')),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("eventId", "userId")
);
CREATE INDEX IF NOT EXISTS idx_event_registrations_event_status ON public.event_registrations ("eventId", "status", "createdAt");
CREATE TABLE IF NOT EXISTS public.event_reminders
(
    "id"            TEXT PRIMARY KEY,
    "templeId"      TEXT        NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "eventId"       TEXT        NOT NULL REFERENCES public.communication_events ("id") ON DELETE CASCADE,
    "userId"        TEXT        NOT NULL,
    "minutesBefore" INTEGER     NOT NULL CHECK ("minutesBefore" IN (0, 15, 60, 1440, 2880)),
    "sentAt"        TIMESTAMPTZ,
    "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("eventId", "userId")
);
ALTER TABLE public.event_reminders
    ADD COLUMN IF NOT EXISTS "lastError" TEXT;
CREATE INDEX IF NOT EXISTS idx_event_reminders_due ON public.event_reminders ("sentAt", "eventId");
CREATE TABLE IF NOT EXISTS public.event_history
(
    "id"        TEXT PRIMARY KEY,
    "templeId"  TEXT        NOT NULL REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "eventId"   TEXT        NOT NULL REFERENCES public.communication_events ("id") ON DELETE CASCADE,
    "userId"    TEXT,
    "action"    VARCHAR(50) NOT NULL,
    "changes"   JSONB       NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Event history must survive an explicitly requested event deletion. Keep the event ID as
-- historical text and retain the temple FK so tenant removal still cleans up its history.
ALTER TABLE public.event_history
    DROP CONSTRAINT IF EXISTS "event_history_eventId_fkey";

CREATE INDEX IF NOT EXISTS idx_communication_events_temple
    ON public.communication_events ("templeId");

CREATE INDEX IF NOT EXISTS idx_communication_events_status
    ON public.communication_events ("templeId", "status");

CREATE INDEX IF NOT EXISTS idx_communication_events_start
    ON public.communication_events ("templeId", "startAt");

-- 2. EVENT ATTENDANCE
CREATE TABLE IF NOT EXISTS public.event_attendance
(
    "id"                TEXT PRIMARY KEY,
    "eventId"           TEXT         NOT NULL
        REFERENCES public.communication_events ("id") ON DELETE CASCADE,
    "templeId"          TEXT         NOT NULL
        REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "participantUserId" TEXT,
    "participantName"   VARCHAR(200) NOT NULL,
    "participantEmail"  VARCHAR(255),
    "status"            VARCHAR(30)  NOT NULL DEFAULT 'registered'
        CHECK ("status" IN (
                            'registered', 'attended', 'absent', 'cancelled'
            )),
    "recordedByUserId"  TEXT,
    "createdAt"         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    "updatedAt"         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_event_attendance_event
    ON public.event_attendance ("eventId");

CREATE INDEX IF NOT EXISTS idx_event_attendance_temple
    ON public.event_attendance ("templeId");

-- 3. ANNOUNCEMENTS
CREATE TABLE IF NOT EXISTS public.communication_announcements
(
    "id"                              TEXT PRIMARY KEY,
    "templeId"                        TEXT         NOT NULL
        REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "title"                           VARCHAR(200) NOT NULL,
    "content"                         TEXT         NOT NULL,
    "priority"                        VARCHAR(20)  NOT NULL DEFAULT 'normal'
        CHECK ("priority" IN ('low', 'normal', 'high', 'urgent')),
    "audienceType"                    VARCHAR(40)  NOT NULL DEFAULT 'all_families'
        CHECK ("audienceType" IN (
                                  'all_families', 'committee', 'village', 'specific_families'
            )),
    "audienceDetails"                 JSONB        NOT NULL DEFAULT '{}'::jsonb,
    "status"                          VARCHAR(30)  NOT NULL DEFAULT 'draft'
        CHECK ("status" IN (
                            'draft', 'scheduled', 'published', 'archived', 'cancelled'
            )),
    "scheduledAt"                     TIMESTAMPTZ,
    "publishedAt"                     TIMESTAMPTZ,
    "expiresAt"                       TIMESTAMPTZ,
    "dispatchCompletedAt"             TIMESTAMPTZ,
    "cancellationReason"              TEXT,
    "cancelledByUserId"               TEXT,
    "cancelledAt"                     TIMESTAMPTZ,
    "cancellationDispatchCompletedAt" TIMESTAMPTZ,
    "createdByUserId"                 TEXT         NOT NULL,
    "updatedByUserId"                 TEXT,
    "createdAt"                       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    "updatedAt"                       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Safe upgrade for installations that created the table before dispatch recovery was added.
ALTER TABLE public.communication_announcements
    ADD COLUMN IF NOT EXISTS "dispatchCompletedAt" TIMESTAMPTZ;
ALTER TABLE public.communication_announcements
    ADD COLUMN IF NOT EXISTS "cancellationReason"              TEXT,
    ADD COLUMN IF NOT EXISTS "cancelledByUserId"               TEXT,
    ADD COLUMN IF NOT EXISTS "cancelledAt"                     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "cancellationDispatchCompletedAt" TIMESTAMPTZ;
ALTER TABLE public.communication_announcements
    ADD COLUMN IF NOT EXISTS "notificationDispatchPending" BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS "notificationDispatchType"    TEXT;

CREATE INDEX IF NOT EXISTS idx_announcements_pending_dispatch
    ON public.communication_announcements ("publishedAt")
    WHERE "status" = 'published' AND "dispatchCompletedAt" IS NULL;

CREATE INDEX IF NOT EXISTS idx_announcements_temple
    ON public.communication_announcements ("templeId");

CREATE INDEX IF NOT EXISTS idx_announcements_status
    ON public.communication_announcements ("templeId", "status");

CREATE INDEX IF NOT EXISTS idx_announcements_scheduled
    ON public.communication_announcements ("scheduledAt")
    WHERE "status" = 'scheduled';

-- 4. ANNOUNCEMENT ATTACHMENTS
CREATE TABLE IF NOT EXISTS public.announcement_attachments
(
    "id"               TEXT PRIMARY KEY,
    "announcementId"   TEXT         NOT NULL
        REFERENCES public.communication_announcements ("id") ON DELETE CASCADE,
    "templeId"         TEXT         NOT NULL
        REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "fileName"         VARCHAR(255) NOT NULL,
    "fileUrl"          TEXT         NOT NULL,
    "mimeType"         VARCHAR(120) NOT NULL,
    "fileSize"         BIGINT       NOT NULL CHECK ("fileSize" >= 0),
    "uploadedByUserId" TEXT         NOT NULL,
    "createdAt"        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_announcement_attachments_announcement
    ON public.announcement_attachments ("announcementId");

-- 5. ANNOUNCEMENT READ TRACKING
CREATE TABLE IF NOT EXISTS public.announcement_reads
(
    "id"             TEXT PRIMARY KEY,
    "announcementId" TEXT        NOT NULL
        REFERENCES public.communication_announcements ("id") ON DELETE CASCADE,
    "templeId"       TEXT        NOT NULL
        REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "userId"         TEXT        NOT NULL,
    "readAt"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("announcementId", "userId")
);

CREATE INDEX IF NOT EXISTS idx_announcement_reads_temple
    ON public.announcement_reads ("templeId");

CREATE INDEX IF NOT EXISTS idx_announcement_reads_announcement
    ON public.announcement_reads ("announcementId");

-- 6. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.communication_notifications
(
    "id"                TEXT PRIMARY KEY,
    "templeId"          TEXT         NOT NULL
        REFERENCES public."temples" ("id") ON DELETE CASCADE,
    "recipientUserId"   TEXT,
    "recipientAddress"  VARCHAR(255),
    "channel"           VARCHAR(20)  NOT NULL
        CHECK ("channel" IN (
                             'in_app', 'email', 'sms', 'whatsapp', 'push'
            )),
    "title"             VARCHAR(200) NOT NULL,
    "message"           TEXT         NOT NULL,
    "relatedEntityType" VARCHAR(40),
    "relatedEntityId"   TEXT,
    "status"            VARCHAR(30)  NOT NULL DEFAULT 'pending'
        CHECK ("status" IN (
                            'pending', 'processing', 'sent',
                            'delivered', 'failed', 'read'
            )),
    "scheduledAt"       TIMESTAMPTZ,
    "sentAt"            TIMESTAMPTZ,
    "readAt"            TIMESTAMPTZ,
    "createdAt"         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_temple
    ON public.communication_notifications ("templeId");

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
    ON public.communication_notifications ("templeId", "recipientUserId");

CREATE INDEX IF NOT EXISTS idx_notifications_status
    ON public.communication_notifications ("status", "scheduledAt");

-- Refuse the index upgrade if old rows already contain duplicates; preserve data for manual review.
DO
$$
    BEGIN
        IF EXISTS (SELECT 1
                   FROM public.communication_notifications
                   WHERE "relatedEntityType" IN ('announcement', 'event', 'event_cancelled')
                     AND "relatedEntityId" IS NOT NULL
                     AND "recipientUserId" IS NOT NULL
                   GROUP BY "templeId", "recipientUserId", "channel", "relatedEntityType", "relatedEntityId"
                   HAVING COUNT(*) > 1) THEN
            RAISE EXCEPTION 'Duplicate communication notifications exist; review those records before applying idx_announcement_notification_once.';
        END IF;
    END
$$;

-- Avoid duplicate in-app/email notices when an announcement is re-saved or a publish request retries.
CREATE UNIQUE INDEX IF NOT EXISTS idx_announcement_notification_once
    ON public.communication_notifications (
                                           "templeId", "recipientUserId", "channel", "relatedEntityType",
                                           "relatedEntityId"
        )
    WHERE "relatedEntityType" IN ('announcement', 'event', 'event_cancelled')
        AND "relatedEntityId" IS NOT NULL
        AND "recipientUserId" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_announcement_cancellation_notification_once
    ON public.communication_notifications (
                                           "templeId", "recipientUserId", "channel", "relatedEntityType",
                                           "relatedEntityId"
        )
    WHERE "relatedEntityType" = 'announcement_cancelled'
        AND "relatedEntityId" IS NOT NULL
        AND "recipientUserId" IS NOT NULL;

-- 7. NOTIFICATION DELIVERY ATTEMPTS
CREATE TABLE IF NOT EXISTS public.notification_deliveries
(
    "id"                TEXT PRIMARY KEY,
    "notificationId"    TEXT        NOT NULL
        REFERENCES public.communication_notifications ("id") ON DELETE CASCADE,
    "channel"           VARCHAR(20) NOT NULL
        CHECK ("channel" IN (
                             'in_app', 'email', 'sms', 'whatsapp', 'push'
            )),
    "provider"          VARCHAR(100),
    "providerReference" TEXT,
    "status"            VARCHAR(30) NOT NULL DEFAULT 'pending'
        CHECK ("status" IN (
                            'pending', 'sent', 'delivered', 'failed'
            )),
    "attemptCount"      INTEGER     NOT NULL DEFAULT 0
        CHECK ("attemptCount" >= 0),
    "errorMessage"      TEXT,
    "attemptedAt"       TIMESTAMPTZ,
    "createdAt"         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_notification
    ON public.notification_deliveries ("notificationId");

COMMIT;
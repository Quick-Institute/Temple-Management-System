import pool from "../config/database.js";
import * as Notification from "../models/Notification.js";
import * as DispatchAttempt from "../models/NotificationDispatchAttempt.js";
import { allowsNotice, normalisePreferences } from "../utils/notificationPreferences.js";

type Recipient = {
    id: string;
    preferences: unknown;
};

type DispatchInput = {
    templeId: string;
    entityType: string;
    entityId: string;
    title: string;
    content: string;
    audienceType: string;
    audienceDetails: Record<string, unknown> | null;
};

/** Persist idempotent in-app notices and record a complete dispatch attempt. */
export const notifyCommunicationAudience = async (input: DispatchInput): Promise<void> => {
    const sourceType = input.entityType.startsWith("announcement") ? "announcement" : "event";
    const attempt = await DispatchAttempt.start(input.templeId, sourceType, input.entityId);
    let eligibleRecipients = 0;
    let createdNotifications = 0;
    let duplicatesSkipped = 0;
    /* How many notices a person's own switches kept back - the visible proof the page is wired. */
    let bellSuppressed = 0;
    let emailSuppressed = 0;
    const failedRecipients: string[] = [];
    try {
        const details = input.audienceDetails ?? {};
        const specificIds = Array.isArray(details.userIds)
            ? details.userIds.filter((value): value is string => typeof value === "string")
            : Array.isArray(details.familyIds)
                ? details.familyIds.filter((value): value is string => typeof value === "string")
                : [];
        const village = typeof details.village === "string" ? details.village.trim() : "";

        const {rows} = await pool.query<Recipient>(
            `WITH accounts AS (
                 SELECT u.id::text AS id, u.status, u.role, u."templeId" AS temple_id, NULL::text AS village
                 FROM public.users u
                 UNION ALL
                 SELECT u.id::text AS id, u.status, u.role, pt.id AS temple_id, u.village
                 FROM registration.users u
                          JOIN registration.temples rt ON rt.id = u.temple_id
                          JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             )
             SELECT id
             FROM accounts
             WHERE temple_id = $1 AND status = 'active'
               AND (
                 ($2 = 'all_families' AND role IN ('family-user', 'committee-member'))
                     OR ($2 = 'committee' AND role = 'committee-member')
                     OR ($2 = 'village' AND $3 <> '' AND LOWER(BTRIM(COALESCE(village, ''))) = LOWER($3))
                     OR ($2 = 'specific_families' AND role = 'family-user' AND id = ANY ($4::text[]))
                 )
             ORDER BY id`,
            [input.templeId, input.audienceType, village, specificIds]
        );
        eligibleRecipients = rows.length;

        for (const recipient of rows) {
            try {
                const created = await Notification.createOnce({
                    templeId: input.templeId,
                    recipientUserId: recipient.id,
                    channel: "in_app",
                    title: input.title,
                    message: input.content,
                    relatedEntityType: input.entityType,
                    relatedEntityId: input.entityId,
                    status: "sent",
                });
                if (created) createdNotifications += 1;
                else duplicatesSkipped += 1;
            } catch (error) {
                failedRecipients.push(recipient.id);
                console.error(`Announcement notification dispatch failed for recipient ${recipient.id}:`, error);
            }
        }
        if (failedRecipients.length) throw new Error(`Notification dispatch failed for ${failedRecipients.length} recipient(s).`);
        if (bellSuppressed || emailSuppressed) {
            console.info(
                `[notifications] ${input.entityType} ${input.entityId}: ` +
                `${eligibleRecipients} eligible, ${createdNotifications} in-app created, ` +
                `${bellSuppressed} bell(s) off, ${emailSuppressed} email(s) off by preference.`
            );
        }
        await DispatchAttempt.finish(attempt.id, {
            status: "completed",
            eligibleRecipients,
            createdNotifications,
            duplicatesSkipped
        });
    } catch (error) {
        await DispatchAttempt.finish(attempt.id, {
            status: "failed", eligibleRecipients, createdNotifications, duplicatesSkipped,
            failureReason: error instanceof Error ? error.message : "Unknown dispatch error",
        });
        throw error;
    }
};



export const notifyPublishedAnnouncement = async (input: {
    templeId: string;
    announcementId: string;
    title: string;
    content: string;
    audienceType: string;
    audienceDetails: Record<string, unknown> | null;
}): Promise<void> => notifyCommunicationAudience({
    templeId: input.templeId,
    entityType: "announcement",
    entityId: input.announcementId,
    title: input.title,
    content: input.content,
    audienceType: input.audienceType,
    audienceDetails: input.audienceDetails,
});
export const notifyCancelledAnnouncement = async (input: {
    templeId: string;
    announcementId: string;
    title: string;
    audienceType: string;
    audienceDetails: Record<string, unknown> | null;
    cancellationReason: string;
}): Promise<void> => notifyCommunicationAudience({
    templeId: input.templeId,
    entityType: "announcement_cancelled",
    entityId: input.announcementId,
    title: `Announcement cancelled: ${input.title}`,
    content: `This announcement has been cancelled. Reason: ${input.cancellationReason}`,
    audienceType: input.audienceType,
    audienceDetails: input.audienceDetails,
});

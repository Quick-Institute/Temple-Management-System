import pool from "../config/database.js";
import * as Notification from "../models/Notification.js";
import {mail, mailConfigured} from "../utils/mailer.js";

type Recipient = {
    id: string;
    email: string;
    first_name: string;
    email_verified: boolean;
};

type DispatchInput = {
    templeId: string;
    entityType: "announcement" | "announcement_cancelled" | "event" | "event_cancelled";
    entityId: string;
    title: string;
    content: string;
    audienceType: string;
    audienceDetails: Record<string, unknown> | null;
};

const escapeHtml = (value: string): string => value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const deliverEmailNotice = async (notice: Notification.Notification): Promise<void> => {
    if (!notice.recipientAddress) {
        await Notification.updateStatus(notice.id, notice.templeId, "failed");
        return;
    }
    const delivery = await Notification.createDelivery({
        notificationId: notice.id,
        channel: "email",
        provider: "smtp",
    });
    const result = await mail(
        notice.recipientAddress,
        notice.title,
        `<main><h1>${escapeHtml(notice.title)}</h1><p>${escapeHtml(notice.message).replaceAll("\n", "<br>")}</p></main>`,
        `${notice.title}\n\n${notice.message}`
    );
    const status = result.sent ? "sent" : "failed";
    await Notification.updateDeliveryStatus(delivery.id, {
        status,
        errorMessage: result.error ?? null,
        providerReference: result.messageId ?? null,
    });
    await Notification.updateStatus(notice.id, notice.templeId, status, result.sent ? new Date() : null);
};

/** Persist the in-app notice and optionally send opted-in email through the existing SMTP transport. */
export const notifyCommunicationAudience = async (input: DispatchInput): Promise<void> => {
    const details = input.audienceDetails ?? {};
    const specificIds = Array.isArray(details.userIds)
        ? details.userIds.filter((value): value is string => typeof value === "string")
        : Array.isArray(details.familyIds)
            ? details.familyIds.filter((value): value is string => typeof value === "string")
            : [];
    const village = typeof details.village === "string" ? details.village.trim() : "";

    const {rows} = await pool.query<Recipient>(
        `SELECT u.id, u.email, u.first_name, u.email_verified
         FROM public.users u
                  JOIN public.temples rt ON rt.id = u.temple_id
                  JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
         WHERE pt.id = $1
           AND u.status = 'active'
           AND (
             ($2 = 'all_families' AND u.role IN ('family-user', 'committee-member'))
                 OR ($2 = 'committee' AND u.role = 'committee-member')
                 OR ($2 = 'village' AND $3 <> '' AND LOWER(BTRIM(COALESCE(u.village, ''))) = LOWER($3))
                 OR ($2 = 'specific_families' AND u.role = 'family-user' AND u.id::text = ANY ($4::text[]))
             )
         ORDER BY u.id`,
        [input.templeId, input.audienceType, village, specificIds]
    );

    const failedRecipients: string[] = [];
    for (const recipient of rows) {
        try {
            await Notification.createOnce({
                templeId: input.templeId,
                recipientUserId: recipient.id,
                channel: "in_app",
                title: input.title,
                message: input.content,
                relatedEntityType: input.entityType,
                relatedEntityId: input.entityId,
                status: "sent",
            });
            // The current user schema has no announcement email preference/consent field.
            // Keep the in-app notice and defer external email until consent can be represented.
            if (input.entityType.startsWith("announcement")) continue;
            if (!mailConfigured() || !recipient.email_verified) continue;

            const emailNotice = await Notification.claimEmailNotification({
                templeId: input.templeId,
                recipientUserId: recipient.id,
                recipientAddress: recipient.email,
                title: input.title,
                message: input.content,
                relatedEntityType: input.entityType,
                relatedEntityId: input.entityId,
            });
            if (emailNotice) await deliverEmailNotice(emailNotice);
        } catch (error) {
            failedRecipients.push(recipient.id);
            console.error(`Announcement notification dispatch failed for recipient ${recipient.id}:`, error);
        }
    }
    if (failedRecipients.length) throw new Error(`Notification dispatch failed for ${failedRecipients.length} recipient(s).`);
};

/** Retry SMTP failures with a bounded number of recorded attempts. */
export const retryFailedCommunicationEmails = async (): Promise<void> => {
    if (!mailConfigured()) return;
    const notices = await Notification.claimFailedEmailRetries(50);
    for (const notice of notices) {
        try {
            await deliverEmailNotice(notice);
        } catch (error) {
            console.error(`Email retry failed for notification ${notice.id}:`, error);
            await Notification.updateStatus(notice.id, notice.templeId, "failed");
        }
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
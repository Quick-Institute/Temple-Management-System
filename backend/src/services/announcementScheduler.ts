import * as Announcement from "../models/Announcement.js";
import * as Event from "../models/Event.js";
import {notifyCancelledAnnouncement, notifyCommunicationAudience, notifyPublishedAnnouncement} from "./announcementNotification.service.js";
import {logSystemCommunicationAudit} from "./communicationAudit.service.js";

let running = false;

const sweepScheduledAnnouncements = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
        const pendingDispatch = await Announcement.listPendingDispatch();
        const pendingCancellationDispatch = await Announcement.listPendingCancellationDispatch();
        const due = await Announcement.publishDue();
        for (const announcement of due) {
            try {
                await notifyPublishedAnnouncement({
                    templeId: announcement.templeId,
                    announcementId: announcement.id,
                    title: announcement.title,
                    content: announcement.content,
                    audienceType: announcement.audienceType,
                    audienceDetails: announcement.audienceDetails,
                });
                await Announcement.markDispatchCompleted(announcement.templeId, announcement.id);
            } catch (error) {
                console.error(`Notification dispatch failed for scheduled announcement ${announcement.id}:`, error);
            }
            await logSystemCommunicationAudit({
                templeId: announcement.templeId,
                entityId: announcement.id,
                name: announcement.title,
                action: "Published",
                status: "published",
            });
        }
        for (const announcement of pendingDispatch) {
            try {
                const dispatchType = announcement.notificationDispatchType ?? "announcement";
                const isUpdate = dispatchType.startsWith("announcement_update:");
                await notifyCommunicationAudience({
                    templeId: announcement.templeId,
                    entityType: dispatchType,
                    entityId: announcement.id,
                    title: isUpdate ? `Announcement updated: ${announcement.title}` : announcement.title,
                    content: isUpdate ? "This announcement has been updated. Open it to see the current details." : announcement.content,
                    audienceType: announcement.audienceType,
                    audienceDetails: announcement.audienceDetails,
                });
                await Announcement.markDispatchCompleted(announcement.templeId, announcement.id);
            } catch (error) {
                console.error(`Notification dispatch recovery failed for announcement ${announcement.id}:`, error);
            }
        }
        for (const announcement of pendingCancellationDispatch) {
            try {
                await notifyCancelledAnnouncement({
                    templeId: announcement.templeId,
                    announcementId: announcement.id,
                    title: announcement.title,
                    audienceType: announcement.audienceType,
                    audienceDetails: announcement.audienceDetails,
                    cancellationReason: announcement.cancellationReason ?? "The announcement is no longer active.",
                });
                await Announcement.markCancellationDispatchCompleted(announcement.templeId, announcement.id);
            } catch (error) {
                console.error(`Cancellation notification dispatch recovery failed for announcement ${announcement.id}:`, error);
            }
        }
        const pendingEvents = await Event.listPendingNotificationDispatch();
        for (const event of pendingEvents) {
            const cancelled = event.status === "cancelled";
            try {
                await notifyCommunicationAudience({
                    templeId: event.templeId,
                    entityType: event.notificationDispatchType ?? (cancelled ? "event_cancelled" : "event"),
                    entityId: event.id,
                    title: cancelled ? `Activity cancelled: ${event.title}` : event.title,
                    content: cancelled
                        ? `The temple has cancelled this activity. ${event.title}`
                        : event.description ?? `A new temple activity is scheduled for ${event.startAt.toISOString()}.`,
                    audienceType: typeof event.audience.type === "string" ? event.audience.type : "all_families",
                    audienceDetails: event.audience,
                });
                await Event.markNotificationDispatchCompleted(event.templeId, event.id);
            } catch (error) {
                console.error(`Notification dispatch recovery failed for event ${event.id}:`, error);
            }
        }
        const expired = await Announcement.archiveExpired();
        for (const announcement of expired) {
            await logSystemCommunicationAudit({
                templeId: announcement.templeId,
                entityId: announcement.id,
                name: announcement.title,
                action: "Archived",
                status: "archived",
            });
        }
    } catch (error) {
        console.error("Scheduled announcement sweep failed:", error);
    } finally {
        running = false;
    }
};

/** Publish due notices once per minute. DB status updates and notification uniqueness make retries safe. */
export const startAnnouncementScheduler = (): void => {
    void sweepScheduledAnnouncements();
    setInterval(() => void sweepScheduledAnnouncements(), 60_000).unref();
};

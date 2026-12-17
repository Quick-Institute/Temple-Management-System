import * as Announcement from "../models/Announcement.js";
import {
    notifyCancelledAnnouncement,
    notifyPublishedAnnouncement,
    retryFailedCommunicationEmails
} from "./announcementNotification.service.js";
import {logSystemCommunicationAudit} from "./communicationAudit.service.js";

let running = false;

/*
 * A sweep can only do its job once the communications tables match this build. A database that was
 * created before the dispatch-recovery columns existed answers "column does not exist" (42703) or
 * "relation does not exist" (42P01) - that is a migration that has not been applied, not a failed
 * sweep, and repeating the whole stack trace every minute buries everything else in the terminal.
 * Say it once, with the command that fixes it, and stop sweeping until the server is restarted after
 * the migration.
 */
const SCHEMA_BEHIND_CODES = new Set(["42703", "42P01", "42P02"]);
let pausedForSchema = false;

const sweepScheduledAnnouncements = async (): Promise<void> => {
    if (running || pausedForSchema) return;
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
        await retryFailedCommunicationEmails();
    } catch (error) {
        const code = (error as { code?: string }).code ?? "";
        if (SCHEMA_BEHIND_CODES.has(code)) {
            /* The migration is missing, not the sweep: one line beats a stack trace every minute. */
            pausedForSchema = true;
            console.error(
                `Announcement scheduler paused: the database is missing communications tables or columns this build uses ` +
                `(PostgreSQL ${code}). Run \`npm run db:communications\`, then restart the server. ` +
                `Scheduled notices stay queued until then.`
            );
        } else {
            console.error("Scheduled announcement sweep failed:", error);
        }
    } finally {
        running = false;
    }
};

/**
 * Publish due notices once per minute. DB status updates and notification uniqueness make retries safe.
 *
 * The first sweep is skipped when the schema is already known to be behind, so a development database
 * that has not been migrated stays quiet instead of printing the same error all evening.
 */
export const startAnnouncementScheduler = (): void => {
    void sweepScheduledAnnouncements();
    setInterval(() => void sweepScheduledAnnouncements(), 60_000).unref();
};
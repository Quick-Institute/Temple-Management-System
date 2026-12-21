import type {AnnouncementRow} from "../models/Announcement.js";
import type {EventRow} from "../models/Event.js";

type AudienceDocument = Record<string, unknown> | null | undefined;

const hasUserId = (details: AudienceDocument, userId: string): boolean => {
    const candidate = details?.userIds ?? details?.familyIds;
    return Array.isArray(candidate) && candidate.some((id) => id === userId);
};

export const isCommunicationManager = (role: string): boolean =>
    role === "templeAdmin" || role === "coAdmin";

export const canViewAnnouncement = (
    announcement: AnnouncementRow,
    role: string,
    userId: string,
    userVillage: string | null = null
): boolean => {
    if (role === "superAdmin") return false;
    if (isCommunicationManager(role)) return true;
    const isActive = announcement.status === "published";
    const isHistory = (announcement.status === "cancelled" || announcement.status === "archived")
        && announcement.publishedAt !== null;
    if (!isActive && !isHistory) return false;
    if (isActive && announcement.expiresAt && announcement.expiresAt.getTime() <= Date.now()) return false;
    if (isActive && announcement.scheduledAt && announcement.scheduledAt.getTime() > Date.now()) return false;

    switch (announcement.audienceType) {
        case "all_families":
            return true;
        case "village": {
            const targetVillage = typeof announcement.audienceDetails?.village === "string"
                ? announcement.audienceDetails.village.trim()
                : "";
            return Boolean(targetVillage && userVillage && targetVillage.toLowerCase() === userVillage.trim().toLowerCase());
        }
        case "committee":
            return role === "committeeRepresentative" || role === "religiousRepresentative";
        case "specific_families":
            return hasUserId(announcement.audienceDetails, userId);
        default:
            return false;
    }
};

export const canViewEvent = (
    event: EventRow,
    role: string,
    userId: string,
    userVillage: string | null = null
): boolean => {
    if (role === "templeAdmin" || role === "coAdmin") return true;
    if (role === "superAdmin") return isPublicEvent(event);
    if (event.status !== "published") return false;

    const audienceType = typeof event.audience.type === "string"
        ? event.audience.type
        : "all_families";
    switch (audienceType) {
        case "public":
            return true;
        case "all_families":
            return true;
        case "village": {
            const targetVillage = typeof event.audience.village === "string" ? event.audience.village.trim() : "";
            return Boolean(targetVillage && userVillage && targetVillage.toLowerCase() === userVillage.trim().toLowerCase());
        }
        case "committee":
            return role === "committeeRepresentative" || role === "religiousRepresentative";
        case "specific_families":
            return hasUserId(event.audience, userId);
        default:
            return false;
    }
};

/** Public visibility is an explicit audience choice and requires the event to be published. */
export const isPublicEvent = (event: Pick<EventRow, "audience" | "status">): boolean =>
    event.status === "published" && event.audience.type === "public";

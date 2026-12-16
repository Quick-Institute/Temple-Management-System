import type {AnnouncementStatus} from "../models/Announcement.js";

const ALLOWED_TRANSITIONS: Record<AnnouncementStatus, readonly AnnouncementStatus[]> = {
    draft: ["draft", "scheduled", "published"],
    scheduled: ["scheduled", "draft", "published", "archived", "cancelled"],
    published: ["published", "archived", "cancelled"],
    archived: ["archived"],
    cancelled: ["cancelled"],
};

export const isEditableAnnouncement = (status: AnnouncementStatus): boolean =>
    status !== "archived" && status !== "cancelled";

export const normalizeCancellationReason = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const reason = value.trim();
    return reason.length >= 10 && reason.length <= 500 ? reason : null;
};

export const canTransitionAnnouncement = (
    current: AnnouncementStatus,
    next: AnnouncementStatus
): boolean => ALLOWED_TRANSITIONS[current].includes(next);

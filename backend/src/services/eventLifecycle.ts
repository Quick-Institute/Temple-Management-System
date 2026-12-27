import type {EventStatus} from "../models/Event.js";

const transitions: Record<EventStatus, ReadonlySet<EventStatus>> = {
    draft: new Set(["draft", "scheduled", "published", "cancelled"]),
    pending_approval: new Set(["pending_approval", "approved", "rejected", "cancelled"]),
    approved: new Set(["approved", "scheduled", "published", "cancelled"]),
    scheduled: new Set(["scheduled", "draft", "published", "cancelled"]),
    published: new Set(["published", "scheduled", "cancelled", "completed"]),
    cancelled: new Set(["cancelled"]),
    completed: new Set(["completed"]),
    rejected: new Set(["rejected"]),
};

export const canTransitionEventStatus = (from: EventStatus, to: EventStatus): boolean =>
    transitions[from]?.has(to) ?? false;

export type EventListSort = "newest_created" | "oldest_created" | "nearest_event_date" | "latest_event_date";

export const EVENT_LIST_SORTS: readonly EventListSort[] = [
    "newest_created",
    "oldest_created",
    "nearest_event_date",
    "latest_event_date",
];

export const isEventListSort = (value: unknown): value is EventListSort =>
    typeof value === "string" && EVENT_LIST_SORTS.includes(value as EventListSort);

export const eventListOrderBy = (sort: EventListSort = "newest_created"): string => {
    switch (sort) {
        case "oldest_created":
            return '"createdAt" ASC, "id" ASC';
        case "nearest_event_date":
            return `CASE WHEN "startAt" >= NOW() THEN 0 ELSE 1 END ASC,
                    CASE WHEN "startAt" >= NOW() THEN "startAt" END ASC,
                    CASE WHEN "startAt" < NOW() THEN "startAt" END DESC,
                    "createdAt" DESC, "id" DESC`;
        case "latest_event_date":
            return '"startAt" DESC, "createdAt" DESC, "id" DESC';
        case "newest_created":
        default:
            return '"createdAt" DESC, "id" DESC';
    }
};

/** A published event is due only when its complete end instant has passed. */
export const isEventCompletionDue = (
    status: EventStatus,
    endAt: Date | null,
    now: Date = new Date()
): boolean => status === "published" && endAt !== null && endAt.getTime() <= now.getTime();

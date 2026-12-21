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

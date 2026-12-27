import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {auth} from "../middleware/auth.js";
import {
    cancelRegistration,
    createEvent,
    deleteEvent,
    deleteReminder,
    eventHistory,
    eventRegistrations,
    eventReport,
    getEvent,
    getPublicEvent,
    listEventAudienceRecipients,
    listEventAudienceVillages,
    listEvents,
    listPublicEvents,
    myEventActivity,
    registerForEvent,
    saveReminder,
    updateEvent,
} from "../controllers/event.controller.js";

const router = Router();

const createEventLimiter = () => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to event service. Please try again later.",
    },
});

/*
 * Each endpoint has its own limiter so requests to one event operation do not
 * consume the allowance for unrelated event operations. Throttling runs before
 * auth so unauthenticated requests are limited before token checks.
 */

// Public browsing is explicitly limited to published events with audience.type = "public".
router.get("/public/temples/:templeId/events", createEventLimiter(), listPublicEvents);
router.get("/public/temples/:templeId/events/:eventId", createEventLimiter(), getPublicEvent);

// Event CRUD - authentication applies only to Event endpoints
// Fixed paths must come before /:eventId or Express treats these names as event IDs.
router.get("/temples/:templeId/events/my-activity", createEventLimiter(), auth, myEventActivity);
router.get("/temples/:templeId/events/reports", createEventLimiter(), auth, eventReport);
router.get("/temples/:templeId/events/audience/recipients", createEventLimiter(), auth, listEventAudienceRecipients);
router.get("/temples/:templeId/events/audience/villages", createEventLimiter(), auth, listEventAudienceVillages);
router.get("/temples/:templeId/events", createEventLimiter(), auth, listEvents);
router.get("/temples/:templeId/events/:eventId", createEventLimiter(), auth, getEvent);
router.post("/temples/:templeId/events", createEventLimiter(), auth, createEvent);
router.patch("/temples/:templeId/events/:eventId", createEventLimiter(), auth, updateEvent);
router.delete("/temples/:templeId/events/:eventId", createEventLimiter(), auth, deleteEvent);
router.get("/temples/:templeId/events/:eventId/registrations", createEventLimiter(), auth, eventRegistrations);
router.post("/temples/:templeId/events/:eventId/registrations", createEventLimiter(), auth, registerForEvent);
router.delete("/temples/:templeId/events/:eventId/registrations/me", createEventLimiter(), auth, cancelRegistration);
router.put("/temples/:templeId/events/:eventId/reminder", createEventLimiter(), auth, saveReminder);
router.delete("/temples/:templeId/events/:eventId/reminder", createEventLimiter(), auth, deleteReminder);
router.get("/temples/:templeId/events/:eventId/history", createEventLimiter(), auth, eventHistory);

export default router;
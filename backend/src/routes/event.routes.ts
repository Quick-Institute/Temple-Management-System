import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { auth } from "../middleware/auth.js";
import {
    listEvents,
    getEvent,
    createEvent,
    updateEvent,
    deleteEvent,
} from "../controllers/event.controller.js";

const router = Router();

const eventLimiter = rateLimit({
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
 * The limiter is registered with router.use, so it runs before the auth
 * middleware on every route below. Throttling must happen before any
 * authorization work, otherwise each unauthenticated request still pays the
 * full cost of a token check (CodeQL: js/missing-rate-limiting).
 */
router.use(eventLimiter);

// Event CRUD - authentication applies only to Event endpoints
router.get("/temples/:templeId/events", auth, listEvents);
router.get("/temples/:templeId/events/:eventId", auth, getEvent);
router.post("/temples/:templeId/events", auth, createEvent);
router.patch("/temples/:templeId/events/:eventId", auth, updateEvent);
router.delete("/temples/:templeId/events/:eventId", auth, deleteEvent);

export default router;

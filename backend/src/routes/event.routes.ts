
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

// Event CRUD - authentication applies only to Event endpoints
router.get("/temples/:templeId/events", auth, eventLimiter, listEvents);
router.get("/temples/:templeId/events/:eventId", auth, eventLimiter, getEvent);
router.post("/temples/:templeId/events", auth, eventLimiter, createEvent);
router.patch("/temples/:templeId/events/:eventId", auth, eventLimiter, updateEvent);
router.delete("/temples/:templeId/events/:eventId", auth, eventLimiter, deleteEvent);

export default router;

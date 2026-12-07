import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { auth } from "../middleware/auth.js";
import {
    listAttendance,
    createAttendance,
    updateAttendanceStatus,
    deleteAttendance,
} from "../controllers/eventAttendance.controller.js";

const router = Router();

const attendanceLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to attendance service. Please try again later.",
    },
});

/*
 * The limiter is registered with router.use, so it runs before the auth
 * middleware on every route below. Throttling must happen before any
 * authorization work, otherwise each unauthenticated request still pays the
 * full cost of a token check (CodeQL: js/missing-rate-limiting).
 */
router.use(attendanceLimiter);

router.get(
    "/temples/:templeId/events/:eventId/attendance",
    auth,
    listAttendance
);

router.post(
    "/temples/:templeId/events/:eventId/attendance",
    auth,
    createAttendance
);

router.patch(
    "/temples/:templeId/events/:eventId/attendance/:attendanceId",
    auth,
    updateAttendanceStatus
);

router.delete(
    "/temples/:templeId/events/:eventId/attendance/:attendanceId",
    auth,
    deleteAttendance
);

export default router;

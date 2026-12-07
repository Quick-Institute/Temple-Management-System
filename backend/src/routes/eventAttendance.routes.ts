
import { Router } from "express";
import { auth } from "../middleware/auth.js";
import {
    listAttendance,
    createAttendance,
    updateAttendanceStatus,
    deleteAttendance,
} from "../controllers/eventAttendance.controller.js";

const router = Router();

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

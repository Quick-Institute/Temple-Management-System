import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {getAuditLogs} from "../controllers/audit.controller.js";
import {auth} from "../middleware/auth.js";

const router = Router();

const auditLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 200,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many audit log requests. Please try again later.",
    },
});

router.use(auditLimiter);

/*
 * Every handler carries `auth`: §10.2.7 restricts audit records to authorized users, and the
 * controller narrows them further to the caller's own temples. The limiter alone was the only thing
 * standing between the public internet and every temple's administrative history.
 */
router.get("/", auth, getAuditLogs);

export default router;
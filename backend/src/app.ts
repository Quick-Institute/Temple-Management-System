import type {NextFunction, Request, Response} from "express";
import express from "express";
import cors from "cors";
import healthRoutes from "./routes/health.routes.js";
import userRoutes from "./routes/user.routes.js";
import familyRoutes from "./routes/family.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import registrationRoutes from "./routes/routes.js";
import eventRoutes from "./routes/event.routes.js";
import ApiError from "./utils/errors.js";
import eventAttendanceRoutes from "./routes/eventAttendance.routes.js";
import announcementRoutes from "./routes/announcement.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import path from "node:path";

/**
 * Express app for the whole backend.
 *
 * admin module:      /api/health, /api/users, /api/families, /api/audit-logs   (public schema)
 * registration:      /api/auth/*, /api/registration/*, /api/temples           (registration schema)
 */
const app = express();

/*
 * Where locally stored files live: backend/uploads/<section>. Announcement attachments are written
 * here by src/config/announcementUpload.ts, which also creates its folder on import.
 * Profile pictures do not use this folder - they go to Cloudinary (src/services/uploads.ts).
 */
const LOCAL_UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");

app.use(
    cors({
        origin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
        credentials: true,
    })
);

/* Registration payloads are small; cap the body so a large POST cannot exhaust memory. */
app.use(express.json({limit: "100kb"}));

app.get("/", (_req, res) => {
    res.json({
        message: "Welcome to the Temple Management System API",
        version: "1.0.0",
        endpoints: {
            health: "/api/health",
            users: "/api/users",
            families: "/api/families",
            auditLogs: "/api/audit-logs",
            register: "POST /api/auth/register",
            verifyEmail: "GET|POST /api/auth/verify-email",
            resendVerification: "POST /api/auth/resend-verification",
            mailStatus: "/api/auth/mail-status",
            me: "/api/auth/me",
            temples: "/api/temples",
            templeByCode: "/api/temples/:code",
            registrationOptions: "/api/registration/options",
            districts: "/api/registration/districts",
        },
    });
});

app.use("/api/health", healthRoutes);
app.use("/api/users", userRoutes);
app.use("/api/families", familyRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api", eventRoutes);
app.use("/api", eventAttendanceRoutes);
app.use("/api", announcementRoutes);
app.use("/api", notificationRoutes);

/* Registration + email verification routes, mounted last so the specific prefixes above win. */
app.use("/api", registrationRoutes);

/*
 * The locally stored files: /uploads/announcements/<uuid>.pdf and friends. Served from this origin so
 * a link needs no second host; the names are UUIDs, so a URL cannot be guessed. A missing file falls
 * through to the 404 below instead of becoming a 500.
 */
app.use(
    "/uploads",
    express.static(LOCAL_UPLOAD_ROOT, {
        index: false,
        dotfiles: "ignore",
        maxAge: "7d",
        setHeaders: (response) => response.setHeader("X-Content-Type-Options", "nosniff"),
    })
);

/* Unknown route */
app.use((req: Request, res: Response) => {
    res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
});

/* One place turns every error into JSON. */
app.use((error: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) {
        res.status(error.status).json({
            success: false,
            message: error.message,
            ...(error.code ? {code: error.code} : {}),
            ...(error.errors ? {errors: error.errors} : {}),
        });
        return;
    }

    if (error.type === "entity.parse.failed") {
        res.status(400).json({
            success: false,
            message: "Malformed JSON in request body.",
        });
        return;
    }

    console.error("Unhandled error:", error);
    res.status(error.status ?? 500).json({
        success: false,
        message: "Internal server error.",
    });
});

export default app;
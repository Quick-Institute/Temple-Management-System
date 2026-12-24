import {readFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import type {Request, Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import * as PlatformSettings from "../models/PlatformSettings.js";
import {
    DEFAULT_PLATFORM_SETTINGS,
    PLATFORM_SETTING_RANGES,
    publicPlatformSettings,
    readPlatformSettingsPatch,
} from "../utils/platformSettings.js";
import ApiError from "../utils/errors.js";
import {logAuditTrail, resolveAuditActor} from "../services/audit.service.js";
import {mailConfigured} from "../utils/mailer.js";
import pool from "../config/database.js";

/*
 * Platform settings - the system as a whole, for the Super Administrator alone.
 *
 *   GET   /api/platform-settings           the stored values, who last changed them, and the bounds
 *   PATCH /api/platform-settings           validated change, one field or a group
 *   GET   /api/platform-settings/status    read-only: is the database up, is mail configured, counts
 *   GET   /api/platform-settings/public    language, contacts and the password rules - no sign-in
 *
 * Nothing here accepts a temple id or a user id: these values are the same for everybody, which is
 * exactly what separates this screen from /settings.
 */

/** The one check that matters, and it is made on the server first - the hidden menu is a courtesy. */
const requireSuperAdmin = (req: AuthedRequest): void => {
    if (req.user?.role !== "super-admin") {
        throw new ApiError(403, "Only the Super Administrator can see platform settings.");
    }
};

/** GET /api/platform-settings */
export const get = async (req: AuthedRequest, res: Response) => {
    requireSuperAdmin(req);
    const record = await PlatformSettings.read();
    res.json({
        success: true,
        settings: record.settings,
        meta: {
            updatedAt: record.updatedAt,
            updatedBy: record.updatedBy,
            usingDefaults: record.usingDefaults,
        },
        bounds: PLATFORM_SETTING_RANGES,
        defaults: DEFAULT_PLATFORM_SETTINGS,
    });
};

/** PATCH /api/platform-settings */
export const update = async (req: AuthedRequest, res: Response) => {
    requireSuperAdmin(req);

    const body = (req.body ?? {}) as Record<string, unknown>;
    const {patch, errors} = readPlatformSettingsPatch(body);
    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);
    if (Object.keys(patch).length === 0) {
        throw ApiError.badRequest("Nothing to save. Send at least one setting.");
    }

    const actor = await resolveAuditActor(req, "Super Administrator", "Super Administrator");
    const settings = await PlatformSettings.save(patch, actor.adminName);

    /* Every change is auditable: these values apply to every temple on the platform. */
    void logAuditTrail({
        adminName: actor.adminName,
        adminRole: actor.adminRole,
        targetType: "Platform Settings",
        targetName: "Platform settings",
        targetId: "platform",
        action: "Updated",
        reason: Object.keys(patch).join(", "),
    });

    const record = await PlatformSettings.read();
    res.json({
        success: true,
        message: "Platform settings saved.",
        settings,
        meta: {updatedAt: record.updatedAt, updatedBy: record.updatedBy, usingDefaults: record.usingDefaults},
    });
};

/** Counts for the status panel. Each one is optional: a missing table must not fail the page. */
const countOf = async (table: string, where = ""): Promise<number | null> => {
    try {
        const {rows} = await pool.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count
             FROM ${table} ${where}`,
        );
        return rows[0]?.count ?? 0;
    } catch {
        return null;
    }
};

/** The build the server is running. Read once from this package's manifest. */
const buildVersion = (): string => {
    try {
        const here = dirname(fileURLToPath(import.meta.url));
        const manifest = JSON.parse(readFileSync(join(here, "../../package.json"), "utf8")) as { version?: string };
        return manifest.version ?? "0.0.0";
    } catch {
        return "unknown";
    }
};

/** GET /api/platform-settings/status - read-only. Nothing here can be changed. */
export const status = async (req: AuthedRequest, res: Response) => {
    requireSuperAdmin(req);

    let database = true;
    try {
        await pool.query("SELECT 1");
    } catch {
        database = false;
    }

    const settings = await PlatformSettings.current();
    const [temples, users, notifications, unread] = await Promise.all([
        countOf("public.temples", `WHERE "status" = 'Active'`),
        countOf("public.users", `WHERE "status" = 'active'`),
        countOf("public.communication_notifications"),
        countOf("public.communication_notifications", `WHERE "status" <> 'read'`),
    ]);

    res.json({
        success: true,
        status: {
            database,
            smtpConfigured: mailConfigured(),
            emailEnabled: settings.notifications.emailEnabled,
            /* Mail actually leaves the building only when both are true. */
            mailDelivering: mailConfigured() && settings.notifications.emailEnabled,
            version: buildVersion(),
            node: process.version,
            uptimeSeconds: Math.round(process.uptime()),
            counts: {temples, users, notifications, unread},
        },
    });
};

/**
 * GET /api/platform-settings/public - what a signed-out browser needs.
 *
 * The language a first visit starts in, the contacts the legal pages print, the password rules the
 * register form draws, and whether mail is on at all. Deliberately tiny: no limits, no counts, and
 * nothing that would help somebody probing the deployment.
 */
export const publicSettings = async (_req: Request, res: Response) => {
    const settings = await PlatformSettings.current();
    res.json({success: true, ...publicPlatformSettings(settings)});
};
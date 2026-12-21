import type {NextFunction, Request, Response} from "express";
import ApiError from "../utils/errors.js";
import type {AuthedRequest} from "../middleware/auth.js";
import {
    requireAnnouncementManage,
    requireAnnouncementView,
    resolveCommunicationPermissions
} from "../middleware/communicationPermissions.js";
import * as Notification from "../models/Notification.js";
import * as AnnouncementRead from "../models/AnnouncementRead.js";
import * as DispatchAttempt from "../models/NotificationDispatchAttempt.js";
import {mailConfigured} from "../utils/mailer.js";
import pool from "../config/database.js";
import {calculateReadRate} from "../utils/notificationAnalytics.js";

const getRouteParam = (
    value: string | string[] | undefined
): string => Array.isArray(value) ? value[0] : value ?? "";

const getUser = (req: Request) => {
    const user = (req as AuthedRequest).user;

    if (!user) {
        throw new ApiError(401, "Authentication required.");
    }

    return user;
};

const queryText = (value: unknown): string => typeof value === "string" ? value.trim() : "";

const queryInteger = (value: unknown, fallback: number): number => {
    const raw = queryText(value);
    return /^\d+$/.test(raw) ? Number(raw) : fallback;
};

// GET: Temple-scoped in-app notification history for users who may manage announcements.
export const listNotificationManagement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw new ApiError(400, "Temple ID is required.");

        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);

        const page = Math.max(1, Math.min(queryInteger(req.query.page, 1), 100_000));
        const pageSize = Math.max(10, Math.min(queryInteger(req.query.pageSize, 20), 100));
        const search = queryText(req.query.search).slice(0, 120);
        const category = queryText(req.query.category) || "all";
        const status = queryText(req.query.status) || "all";
        const sort = queryText(req.query.sort) || "newest";
        const allowedCategories = new Set(["all", "announcement", "event", "other"]);
        const allowedStatuses = new Set(["all", "read", "unread", "failed", "sent", "delivered", "pending", "processing"]);
        if (!allowedCategories.has(category) || !allowedStatuses.has(status) || !["newest", "oldest"].includes(sort)) {
            throw new ApiError(400, "One or more notification filters are invalid.");
        }

        const fromValue = queryText(req.query.from);
        const toValue = queryText(req.query.to);
        const parseDate = (value: string): Date | null => {
            if (!value) return null;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ApiError(400, "Notification date filters must use YYYY-MM-DD.");
            const parsed = new Date(`${value}T00:00:00.000Z`);
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
                throw new ApiError(400, "Notification date filters must be valid calendar dates.");
            }
            return parsed;
        };
        const from = parseDate(fromValue);
        const to = parseDate(toValue);
        if (from && to && from > to) throw new ApiError(400, "The start date must be on or before the end date.");

        const filterValues: unknown[] = [templeId];
        const filters = [`n."templeId" = $1`, `n."channel" = 'in_app'`, `n."recipientUserId" IS NOT NULL`];
        const addFilter = (sql: (index: number) => string, value: unknown) => {
            filterValues.push(value);
            filters.push(sql(filterValues.length));
        };
        if (search) addFilter(index => `(n."title" ILIKE $${index} OR n."message" ILIKE $${index})`, `%${search}%`);
        if (category === "announcement") filters.push(`n."relatedEntityType" LIKE 'announcement%'`);
        if (category === "event") filters.push(`n."relatedEntityType" LIKE 'event%'`);
        if (category === "other") filters.push(`(n."relatedEntityType" IS NULL OR (n."relatedEntityType" NOT LIKE 'announcement%' AND n."relatedEntityType" NOT LIKE 'event%'))`);
        if (status === "read") filters.push(`(n."status" = 'read' OR n."readAt" IS NOT NULL)`);
        else if (status === "unread") filters.push(`(n."status" <> 'read' AND n."readAt" IS NULL)`);
        else if (status !== "all") addFilter(index => `n."status" = $${index}`, status);
        if (from) addFilter(index => `n."createdAt" >= $${index}`, from);
        if (to) addFilter(index => `n."createdAt" < $${index}`, new Date(to.getTime() + 86_400_000));
        const where = filters.join(" AND ");
        const offset = (page - 1) * pageSize;
        const countValues = [...filterValues];
        const listValues = [...filterValues, pageSize, offset];

        const [totalsResult, countResult, recentResult, monitoringResult, channelsResult, deliveryRecentResult] = await Promise.all([
            pool.query(
                `SELECT COUNT(*)::int                                                          AS all,
                        COUNT(*) FILTER (WHERE "status" <> 'read' AND "readAt" IS NULL)::int   AS unread,
                        COUNT(*) FILTER (WHERE "status" = 'read' OR "readAt" IS NOT NULL)::int AS read
                 FROM public.communication_notifications n
                 WHERE ${where}
                   AND n."recipientUserId" IS NOT NULL`,
                filterValues
            ),
            pool.query(`SELECT COUNT(*)::int AS total
                        FROM public.communication_notifications n
                        WHERE ${where}`, countValues),
            pool.query(
                `SELECT n."id",
                        n."templeId",
                        n."channel",
                        n."title",
                        n."message",
                        n."relatedEntityType",
                        n."relatedEntityId",
                        n."status",
                        n."scheduledAt",
                        n."sentAt",
                        n."readAt",
                        n."createdAt",
                        COALESCE(a."audienceType", e."audience" ->> 'type')                     AS "audienceType",
                        COALESCE(a."audienceDetails" ->> 'village', e."audience" ->> 'village') AS "audienceVillage",
                        (a."id" IS NOT NULL OR e."id" IS NOT NULL)                              AS "relatedSourceExists"
                 FROM public.communication_notifications n
                          LEFT JOIN public.communication_announcements a
                                    ON a."id" = n."relatedEntityId" AND a."templeId" = n."templeId"
                                        AND n."relatedEntityType" LIKE 'announcement%'
                          LEFT JOIN public.communication_events e
                                    ON e."id" = n."relatedEntityId" AND e."templeId" = n."templeId"
                                        AND n."relatedEntityType" LIKE 'event%'
                 WHERE ${where}
                 ORDER BY n."createdAt" ${sort === "oldest" ? "ASC" : "DESC"}, n."id" ASC
                 LIMIT $${filterValues.length + 1} OFFSET $${filterValues.length + 2}`,
                listValues
            ),
            pool.query(
                `SELECT ((SELECT COUNT(*)
                          FROM public.communication_announcements a
                          WHERE a."templeId" = $1
                            AND ((a."status" = 'published' AND a."dispatchCompletedAt" IS NULL) OR
                                 (a."status" = 'cancelled' AND a."publishedAt" IS NOT NULL AND
                                  a."cancellationDispatchCompletedAt" IS NULL))) +
                         (SELECT COUNT(*)
                          FROM public.communication_events e
                          WHERE e."templeId" = $1
                            AND e."notificationDispatchPending" = TRUE))::int AS "pendingDispatches",
                        (SELECT COUNT(*)::int
                         FROM public.communication_notifications
                         WHERE "templeId" = $1
                           AND "channel" = 'in_app'
                           AND "recipientUserId" IS NOT NULL
                           AND "status" = 'failed')                           AS "failedNotifications",
                        (SELECT COUNT(*)::int
                         FROM public.communication_notification_dispatch_attempts
                         WHERE "templeId" = $1
                           AND "status" = 'failed')                           AS "failedDispatchAttempts",
                        (SELECT COUNT(*)::int
                         FROM public.communication_notification_dispatch_attempts
                         WHERE "templeId" = $1
                           AND "attemptNumber" > 1)                           AS "retryAttempts",
                        (SELECT json_build_object('sourceType', "sourceType", 'sourceId', "sourceId", 'attemptNumber',
                                                  "attemptNumber", 'failureReason', "failureReason", 'startedAt',
                                                  "startedAt")
                         FROM public.communication_notification_dispatch_attempts
                         WHERE "templeId" = $1
                           AND "status" = 'failed'
                         ORDER BY "startedAt" DESC
                         LIMIT 1)                                             AS "lastFailure"`,
                [templeId]
            ),
            pool.query(
                `SELECT "channel",
                        COUNT(*)::int                                    AS count,
                        COUNT(*) FILTER (WHERE "status" = 'failed')::int AS failed
                 FROM public.communication_notifications
                 WHERE "templeId" = $1
                 GROUP BY "channel"
                 ORDER BY "channel"`,
                [templeId]
            ),
            pool.query(
                `SELECT n."id",
                        n."channel",
                        n."title",
                        n."status",
                        n."createdAt",
                        delivery."provider"     AS "deliveryProvider",
                        delivery."status"       AS "deliveryStatus",
                        delivery."errorMessage" AS "deliveryError",
                        delivery."attemptCount" AS "deliveryAttempts"
                 FROM public.communication_notifications n
                          LEFT JOIN LATERAL (
                     SELECT d."provider", d."status", d."errorMessage", d."attemptCount"
                     FROM public.notification_deliveries d
                     WHERE d."notificationId" = n."id"
                     ORDER BY d."createdAt" DESC
                     LIMIT 1
                     ) delivery ON TRUE
                 WHERE n."templeId" = $1
                   AND n."channel" <> 'in_app'
                 ORDER BY n."createdAt" DESC
                 LIMIT 20`,
                [templeId]
            ),
        ]);
        const totals = totalsResult.rows[0];
        totals.readRate = calculateReadRate(totals.read, totals.all);
        res.status(200).json({
            success: true,
            data: {
                totals,
                monitoring: monitoringResult.rows[0],
                recent: recentResult.rows,
                channels: channelsResult.rows,
                providers: {
                    in_app: true,
                    email: mailConfigured(),
                    sms: false,
                    whatsapp: false,
                    push: false,
                },
                deliveryRecent: deliveryRecentResult.rows,
                pagination: {
                    page,
                    pageSize,
                    total: countResult.rows[0].total,
                    pageCount: Math.max(1, Math.ceil(countResult.rows[0].total / pageSize)),
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

// Temple scoped category analytics. Source totals and recipient rows are returned separately.
export const getNotificationAnalytics = async (req: Request, res: Response, next: NextFunction) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw new ApiError(400, "Temple ID is required.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);
        const result = await pool.query(`
            WITH recipient AS (SELECT CASE
                                          WHEN n."relatedEntityType" LIKE 'announcement%' THEN 'announcements'
                                          WHEN n."relatedEntityType" LIKE 'event%' THEN 'events'
                                          ELSE 'system' END                                                      category,
                                      COUNT(*)::int                                                              total,
                                      COUNT(*) FILTER (WHERE n."status" = 'read' OR n."readAt" IS NOT NULL)::int read,
                                      COUNT(*) FILTER (WHERE n."status" <> 'read' AND n."readAt" IS NULL)::int   unread
                               FROM public.communication_notifications n
                               WHERE n."templeId" = $1
                                 AND n."channel" = 'in_app'
                                 AND n."recipientUserId" IS NOT NULL
                               GROUP BY 1)
            SELECT json_build_object('category', 'announcements', 'sourceTotal', (SELECT COUNT(*)::int
                                                                                  FROM public.communication_announcements
                                                                                  WHERE "templeId" = $1),
                                     'statuses', (SELECT COALESCE(json_object_agg(status, total), '{}'::json)
                                                  FROM (SELECT status, COUNT(*)::int total
                                                        FROM public.communication_announcements
                                                        WHERE "templeId" = $1
                                                        GROUP BY status) s),
                                     'total',
                                     COALESCE((SELECT total FROM recipient WHERE category = 'announcements'), 0),
                                     'read', COALESCE((SELECT read FROM recipient WHERE category = 'announcements'), 0),
                                     'unread', COALESCE((SELECT unread FROM recipient WHERE category = 'announcements'),
                                                        0))                                                 announcements,
                   json_build_object('category', 'events', 'sourceTotal',
                                     (SELECT COUNT(*)::int FROM public.communication_events WHERE "templeId" = $1),
                                     'statuses', (SELECT COALESCE(json_object_agg(status, total), '{}'::json)
                                                  FROM (SELECT status, COUNT(*)::int total
                                                        FROM public.communication_events
                                                        WHERE "templeId" = $1
                                                        GROUP BY status) s),
                                     'total', COALESCE((SELECT total FROM recipient WHERE category = 'events'), 0),
                                     'read', COALESCE((SELECT read FROM recipient WHERE category = 'events'), 0),
                                     'unread',
                                     COALESCE((SELECT unread FROM recipient WHERE category = 'events'), 0)) events,
                   json_build_object('category', 'dana', 'integrationAvailable', FALSE, 'total', 0, 'read', 0, 'unread',
                                     0)                                                                     dana,
                   json_build_object('category', 'system', 'total',
                                     COALESCE((SELECT total FROM recipient WHERE category = 'system'), 0), 'read',
                                     COALESCE((SELECT read FROM recipient WHERE category = 'system'), 0), 'unread',
                                     COALESCE((SELECT unread FROM recipient WHERE category = 'system'), 0)) system`, [templeId]);
        res.status(200).json({success: true, data: result.rows[0]});
    } catch (error) {
        next(error);
    }
};

// GET: Paginated historical recipient records for one announcement or event.
export const listNotificationRecipients = async (req: Request, res: Response, next: NextFunction) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const sourceType = getRouteParam(req.params.sourceType);
        const sourceId = getRouteParam(req.params.sourceId);
        if (!templeId || !sourceId || !["announcement", "event"].includes(sourceType)) throw new ApiError(400, "A valid temple and notification source are required.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);
        const page = Math.max(1, Math.min(queryInteger(req.query.page, 1), 100_000));
        const pageSize = Math.max(1, Math.min(queryInteger(req.query.pageSize, 20), 100));
        const search = queryText(req.query.search).slice(0, 120);
        const status = queryText(req.query.status) || "all";
        if (!["all", "read", "unread"].includes(status)) throw new ApiError(400, "Invalid recipient status filter.");
        const table = sourceType === "announcement" ? "communication_announcements" : "communication_events";
        const sourceCategory = sourceType === "announcement" ? '"priority"' : '"category"';
        const sourceResult = await pool.query(`SELECT "id",
                                                      "title",
                                                      ${sourceCategory}                                                AS "category",
                                                      "status",
                                                      ${sourceType === "announcement" ? '"publishedAt"' : '"startAt"'} AS "sourceDate"
                                               FROM public.${table}
                                               WHERE "templeId" = $1
                                                 AND "id" = $2`, [templeId, sourceId]);
        if (!sourceResult.rowCount) throw new ApiError(404, "Notification source not found.");
        const prefix = `${sourceType}%`;
        const common = `n."templeId" = $1 AND n."channel" = 'in_app' AND n."recipientUserId" IS NOT NULL AND n."relatedEntityType" LIKE $2 AND n."relatedEntityId" = $3`;
        const params: unknown[] = [templeId, prefix, sourceId];
        const matchStatus = status === "read" ? ` AND (n."status" = 'read' OR n."readAt" IS NOT NULL)` : status === "unread" ? ` AND (n."status" <> 'read' AND n."readAt" IS NULL)` : "";
        let searchClause = "";
        if (search) {
            params.push(`%${search}%`);
            searchClause = ` AND (u."first_name" ILIKE $${params.length} OR u."last_name" ILIKE $${params.length} OR CONCAT_WS(' ', u."first_name", u."last_name") ILIKE $${params.length})`;
        }
        const countValues = [...params];
        const pageValues = [...params, pageSize, (page - 1) * pageSize];
        const [aggregate, count, recipients, latestAttempt] = await Promise.all([
            pool.query(`SELECT COUNT(*)::int                                                              AS total,
                               COUNT(*) FILTER (WHERE n."status" = 'read' OR n."readAt" IS NOT NULL)::int AS read,
                               COUNT(*) FILTER (WHERE n."status" <> 'read' AND n."readAt" IS NULL)::int   AS unread
                        FROM public.communication_notifications n
                        WHERE ${common}`, [templeId, prefix, sourceId]),
            pool.query(`SELECT COUNT(*)::int AS total
                        FROM public.communication_notifications n
                                 LEFT JOIN public.users u ON u.id::text = n."recipientUserId"
                        WHERE ${common}${matchStatus}${searchClause}`, countValues),
            pool.query(`SELECT NULLIF(BTRIM(CONCAT_WS(' ', u."first_name", u."last_name")), '') AS "recipientName",
                               CASE
                                   WHEN n."status" = 'read' OR n."readAt" IS NOT NULL THEN 'read'
                                   ELSE 'unread' END                                            AS "readStatus",
                               n."readAt",
                               n."createdAt"
                        FROM public.communication_notifications n
                                 LEFT JOIN public.users u ON u.id::text = n."recipientUserId"
                        WHERE ${common}${matchStatus}${searchClause}
                        ORDER BY n."createdAt" DESC, n."id" ASC
                        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, pageValues),
            pool.query(`SELECT "status", "attemptNumber", "eligibleRecipients", "failureReason", "startedAt"
                        FROM public.communication_notification_dispatch_attempts
                        WHERE "templeId" = $1
                          AND "sourceType" = $2
                          AND "sourceId" = $3
                        ORDER BY "attemptNumber" DESC
                        LIMIT 1`, [templeId, sourceType, sourceId]),
        ]);
        const counts = aggregate.rows[0];
        res.status(200).json({
            success: true,
            data: {
                source: {...sourceResult.rows[0], type: sourceType},
                counts: {...counts, readRate: calculateReadRate(counts.read, counts.total)},
                latestDispatchAttempt: latestAttempt.rows[0] ?? null,
                recipients: {
                    data: recipients.rows,
                    pagination: {
                        page,
                        pageSize,
                        total: count.rows[0].total,
                        pageCount: Math.max(1, Math.ceil(count.rows[0].total / pageSize))
                    }
                }
            }
        });
    } catch (error) {
        next(error);
    }
};

export const listNotificationDispatchAttempts = async (req: Request, res: Response, next: NextFunction) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const sourceId = getRouteParam(req.params.sourceId);
        const rawType = getRouteParam(req.params.sourceType);
        if (!templeId || !sourceId || !["announcement", "event"].includes(rawType)) {
            throw new ApiError(400, "A valid temple and notification source are required.");
        }
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);
        const sourceType = rawType as DispatchAttempt.DispatchAttempt["sourceType"];
        const sourceTable = sourceType === "announcement" ? "communication_announcements" : "communication_events";
        const source = await pool.query(`SELECT 1
                                         FROM public.${sourceTable}
                                         WHERE "templeId" = $1
                                           AND "id" = $2`, [templeId, sourceId]);
        if (!source.rowCount) throw new ApiError(404, "Notification source not found.");
        const attempts = await DispatchAttempt.listBySource(templeId, sourceType, sourceId);
        res.status(200).json({success: true, data: attempts});
    } catch (error) {
        next(error);
    }
};

// GET: Logged-in user's notifications
export const listNotifications = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);

        if (!templeId) {
            throw new ApiError(400, "Temple ID is required.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const page = Math.max(1, queryInteger(req.query.page, 1));
        const pageSize = Math.max(1, Math.min(queryInteger(req.query.pageSize, 30), 100));
        const status = queryText(req.query.status) || "all";
        const category = queryText(req.query.category) || "all";
        const sort = queryText(req.query.sort) || "newest";
        if (!["all", "read", "unread"].includes(status) || !["all", "announcement", "event", "other"].includes(category) || !["newest", "oldest"].includes(sort)) {
            throw new ApiError(400, "One or more notification filters are invalid.");
        }
        const result = await Notification.listByRecipient(templeId, user.id, page, pageSize,
            queryText(req.query.search).slice(0, 120), status, category, sort as "newest" | "oldest");

        res.status(200).json({
            success: true,
            count: result.total,
            total: result.totalAll,
            data: result.items,
            unread: result.unread,
            pagination: {
                page,
                pageSize,
                total: result.total,
                pageCount: Math.max(1, Math.ceil(result.total / pageSize))
            },
        });
    } catch (error) {
        next(error);
    }
};

export const getUnreadNotificationCount = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementView(permissions);
        res.json({success: true, data: {count: await Notification.unreadCount(templeId, user.id)}});
    } catch (error) {
        next(error);
    }
};

// GET: Single notification
export const getNotification = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const notificationId = getRouteParam(req.params.notificationId);

        if (!templeId || !notificationId) {
            throw new ApiError(400, "Required route parameters are missing.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const notification = await Notification.findById(
            notificationId,
            templeId
        );

        if (
            !notification ||
            notification.recipientUserId !== user.id ||
            notification.channel !== "in_app"
        ) {
            throw new ApiError(404, "Notification not found.");
        }

        res.status(200).json({
            success: true,
            data: notification,
        });
    } catch (error) {
        next(error);
    }
};

// PATCH: Mark own notification as read
export const markNotificationAsRead = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const notificationId = getRouteParam(req.params.notificationId);

        if (!templeId || !notificationId) {
            throw new ApiError(400, "Required route parameters are missing.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const existing = await Notification.findById(notificationId, templeId);
        if (!existing || existing.recipientUserId !== user.id || existing.channel !== "in_app") {
            throw new ApiError(404, "Notification not found.");
        }
        let notification: Notification.Notification | null;
        if (existing.relatedEntityType?.startsWith("announcement") && existing.relatedEntityId) {
            await AnnouncementRead.markAsReadAndSyncNotifications(existing.relatedEntityId, templeId, user.id);
            notification = await Notification.findById(notificationId, templeId);
        } else {
            notification = await Notification.markAsRead(notificationId, templeId, user.id);
        }
        if (!notification) throw new ApiError(404, "Notification not found.");

        res.status(200).json({
            success: true,
            message: "Notification marked as read.",
            data: notification,
        });
    } catch (error) {
        next(error);
    }
};

// PATCH: Mark one of the signed-in user's notifications as unread.
export const markNotificationAsUnread = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const notificationId = getRouteParam(req.params.notificationId);
        if (!templeId || !notificationId) throw new ApiError(400, "Required route parameters are missing.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementView(permissions);
        const existing = await Notification.findById(notificationId, templeId);
        if (!existing || existing.recipientUserId !== user.id || existing.channel !== "in_app") {
            throw new ApiError(404, "Notification not found.");
        }
        const updated = existing.relatedEntityType?.startsWith("announcement")
            ? await AnnouncementRead.markNotificationAsUnreadAndSync(notificationId, templeId, user.id)
            : await Notification.markAsUnread(notificationId, templeId, user.id);
        if (!updated) throw new ApiError(404, "Notification not found.");
        res.status(200).json({success: true, message: "Notification marked as unread.", data: updated});
    } catch (error) {
        next(error);
    }
};

// PATCH: Mark all of the signed-in user's in-app notifications as read.
export const markAllNotificationsAsRead = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw new ApiError(400, "Temple ID is required.");

        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementView(permissions);

        const notifications = await AnnouncementRead.markAllAsReadAndSyncNotifications(templeId, user.id);
        res.status(200).json({
            success: true,
            message: "Notifications marked as read.",
            count: notifications.length,
            data: notifications,
        });
    } catch (error) {
        next(error);
    }
};
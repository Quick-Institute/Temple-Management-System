import type {NextFunction, Request, Response} from "express";
import {
    requireEventManage,
    requireEventParticipation,
    requireEventView,
    resolveEventPermissions
} from "../middleware/eventPermissions.js";
import ApiError from "../utils/errors.js";
import type {CreateEventInput, EventStatus, UpdateEventInput,} from "../models/Event.js";
import * as Event from "../models/Event.js";
import type {AuthedRequest} from "../middleware/auth.js";
import {canViewEvent, isPublicEvent} from "../services/communicationAudience.js";
import {notifyCommunicationAudience} from "../services/announcementNotification.service.js";
import pool from "../config/database.js";
import {logCommunicationAudit} from "../services/communicationAudit.service.js";
import {randomUUID} from "node:crypto";
import {canTransitionEventStatus, isEventCompletionDue, isEventListSort, type EventListSort} from "../services/eventLifecycle.js";

const EVENT_STATUSES: EventStatus[] = ["draft", "scheduled", "published", "cancelled", "completed"];

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const validateEventAudience = async (
    templeId: string,
    audience: Record<string, unknown>
): Promise<Record<string, unknown>> => {
    const type = typeof audience.type === "string" ? audience.type : "all_families";
    if (!["public", "all_families", "committee", "village", "specific_families"].includes(type)) {
        throw ApiError.badRequest("Invalid event audience type.");
    }
    if (type === "public") return {type: "public"};
    if (type === "village") {
        const village = typeof audience.village === "string" ? audience.village.trim() : "";
        if (!village || village.length > 150) {
            throw ApiError.badRequest("Select a village for this event.");
        }
        const {rowCount} = await pool.query(
            `SELECT 1
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt."id" = $1
               AND LOWER(u.status) = 'active'
               AND u.role IN ('family-user', 'committee-member')
               AND LOWER(BTRIM(COALESCE(u.village, ''))) = LOWER($2)
             LIMIT 1`,
            [templeId, village]
        );
        if (!rowCount) throw ApiError.badRequest("The selected village has no active community accounts in this temple.");
        return {...audience, type, village};
    }
    if (type === "specific_families") {
        const rawIds = Array.isArray(audience.userIds) ? audience.userIds : [];
        if (!rawIds.length || rawIds.length > 500 || rawIds.some((id) => typeof id !== "string" || id.length > 80)) {
            throw ApiError.badRequest("Choose between 1 and 500 active family accounts from this temple.");
        }
        const userIds = [...new Set(rawIds as string[])];
        if (userIds.length !== rawIds.length) throw ApiError.badRequest("The recipient list contains duplicates.");
        const {rows} = await pool.query<{ id: string }>(
            `WITH eligible_users AS (
                 SELECT u."id"::text AS id
                 FROM public.users u
                 WHERE LOWER(u."status") = 'active' AND u."role" = 'family-user'
                   AND u."templeId"::text = $1::text
                 UNION ALL
                 SELECT u.id::text AS id
                 FROM registration.users u
                          JOIN registration.temples rt ON rt.id = u.temple_id
                          JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
                 WHERE pt."id" = $1 AND LOWER(u.status) = 'active' AND u.role = 'family-user'
             )
             SELECT id FROM eligible_users WHERE id = ANY ($2::text[])`,
            [templeId, userIds]
        );
        if (rows.length !== userIds.length) throw ApiError.badRequest("Every selected recipient must be an active family account belonging to this temple.");
        return {...audience, type, userIds};
    }
    return {...audience, type};
};

export const listEventAudienceRecipients = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const templeId = getRouteParam(req, "templeId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventManage(permissions);
        const {rows} = await pool.query<{id: string; firstName: string; lastName: string; village: string | null}>(
            `SELECT u."id"::text AS id, u."firstName" AS "firstName", u."lastName" AS "lastName", NULL::text AS village
             FROM public.users u
             WHERE u."templeId"::text = $1::text AND LOWER(u."status") = 'active' AND u."role" = 'family-user'
             UNION ALL
             SELECT u.id::text AS id, u.first_name AS "firstName", u.last_name AS "lastName", u.village
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt."id" = $1 AND LOWER(u.status) = 'active' AND u.email_verified = TRUE AND u.role = 'family-user'
             ORDER BY "lastName", "firstName"
             LIMIT 500`, [templeId]
        );
        res.json({success: true, data: rows.map(({id, firstName, lastName, village}) => ({id, name: `${firstName} ${lastName}`.trim(), village}))});
    } catch (error) {
        next(error);
    }
};

export const listEventAudienceVillages = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const templeId = getRouteParam(req, "templeId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventManage(permissions);
        const {rows} = await pool.query<{village: string}>(
            `SELECT DISTINCT BTRIM(u.village) AS village
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt."id" = $1 AND LOWER(u.status) = 'active' AND u.email_verified = TRUE
               AND u.role IN ('family-user', 'committee-member')
               AND BTRIM(COALESCE(u.village, '')) <> ''
             ORDER BY village`, [templeId]
        );
        res.json({success: true, data: rows.map((row) => row.village)});
    } catch (error) {
        next(error);
    }
};

const publicEventDetails = (event: Event.EventRow) => ({
    id: event.id,
    title: event.title,
    description: event.description,
    category: event.category,
    venue: event.venue,
    startAt: event.startAt,
    endAt: event.endAt,
    status: event.status,
    publishedAt: event.publishedAt,
});

const permittedEventDetails = (event: Event.EventRow, role: string) => {
    if (role === "templeAdmin" || role === "coAdmin") return Event.publicEvent(event);
    return {
        id: event.id,
        templeId: event.templeId,
        title: event.title,
        description: event.description,
        category: event.category,
        venue: event.venue,
        startAt: event.startAt,
        endAt: event.endAt,
        isRecurring: event.isRecurring,
        recurrenceRule: event.recurrenceRule,
        audience: event.audience.type === "village" ? {
            type: "village",
            village: event.audience.village
        } : {type: event.audience.type ?? "all_families"},
        status: event.status,
        publishedAt: event.publishedAt,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt,
        cancellationReason: event.cancellationReason ?? null,
        publishAt: event.publishAt ?? null,
        registrationRequired: event.registrationRequired,
        capacity: event.capacity,
        waitlistEnabled: event.waitlistEnabled,
        registrationDeadline: event.registrationDeadline,
    };
};

/** GET /api/public/temples/:templeId/events - intentionally unauthenticated and public-only. */
export const listPublicEvents = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const templeId = getRouteParam(req, "templeId");
        if (!templeId) throw ApiError.badRequest("Temple ID is required.");
        const events = (await Event.listByTemple(templeId)).filter(isPublicEvent);
        res.status(200).json({success: true, count: events.length, data: events.map(publicEventDetails)});
    } catch (error) {
        handleError(next, error);
    }
};

/** GET /api/public/temples/:templeId/events/:eventId - returns only the public-safe event shape. */
export const getPublicEvent = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const templeId = getRouteParam(req, "templeId");
        const eventId = getRouteParam(req, "eventId");
        if (!templeId || !eventId) throw ApiError.badRequest("Temple ID and Event ID are required.");
        const event = await Event.findById(templeId, eventId);
        if (!event || !isPublicEvent(event)) throw ApiError.notFound("Event not found.");
        res.status(200).json({success: true, data: publicEventDetails(event)});
    } catch (error) {
        handleError(next, error);
    }
};

const parseDate = (value: unknown): Date | null => {
    if (typeof value !== "string" && !(value instanceof Date)) {
        return null;
    }

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;
};

const getRouteParam = (req: Request, name: string): string => {
    const value = req.params[name];

    if (Array.isArray(value)) {
        return value[0] ?? "";
    }

    return value ?? "";
};
const getUser = (req: Request) => {
    const user = (req as AuthedRequest).user;

    if (!user) {
        throw ApiError.unauthorized("Authentication is required.");
    }

    return user;
};

const validateEventDates = (
    startAt: Date,
    endAt: Date | null
): void => {
    if (endAt && endAt <= startAt) {
        throw ApiError.badRequest(
            "Event end date and time must be after the start date and time.",
            {endAt: "End date and time must be after start date and time."}
        );
    }
};

const handleError = (next: NextFunction, error: unknown) => {
    next(error);
};

/**
 * GET /api/temples/:templeId/events
 */
export const listEvents = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req, "templeId");

        if (!templeId) {
            throw ApiError.badRequest("Temple ID is required.");
        }

        const requestedSort = req.query.sort;
        if (requestedSort !== undefined && !isEventListSort(requestedSort)) {
            throw ApiError.badRequest("Invalid event sort option.");
        }
        const sort: EventListSort = isEventListSort(requestedSort) ? requestedSort : "newest_created";

        const permissions = await resolveEventPermissions(
            req as AuthedRequest,
            templeId
        );
        requireEventView(permissions);

        const events = (await Event.listByTemple(templeId, sort)).filter((event) =>
            canViewEvent(event, permissions.role, user.id, permissions.village)
        );
        res.status(200).json({
            success: true,
            count: events.length,
            data: events.map((event) => permittedEventDetails(event, permissions.role)),
            permissions: {
                canViewEvents: permissions.canViewEvents,
                canManageEvents: permissions.canManageEvents,
                canParticipate: permissions.canParticipate,
            },
        });
    } catch (error) {
        handleError(next, error);
    }
};

/**
 * GET /api/temples/:templeId/events/:eventId
 */
export const getEvent = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req, "templeId");
        const eventId = getRouteParam(req, "eventId");

        if (!templeId || !eventId) {
            throw ApiError.badRequest("Temple ID and Event ID are required.");
        }

        const permissions = await resolveEventPermissions(
            req as AuthedRequest,
            templeId
        );
        requireEventView(permissions);

        const event = await Event.findById(templeId, eventId);

        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) {
            throw ApiError.notFound("Event not found.");
        }
        res.status(200).json({
            success: true,
            data: permittedEventDetails(event, permissions.role),
        });
    } catch (error) {
        handleError(next, error);
    }
};

/**
 * POST /api/temples/:templeId/events
 */
export const createEvent = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req, "templeId");
        const body: unknown = req.body;

        if (!templeId) {
            throw ApiError.badRequest("Temple ID is required.");
        }

        if (!isObject(body)) {
            throw ApiError.badRequest("A valid event request body is required.");
        }

        const permissions = await resolveEventPermissions(
            req as AuthedRequest,
            templeId
        );
        requireEventManage(permissions);

        const errors: Record<string, string> = {};

        const title =
            typeof body.title === "string" ? body.title.trim() : "";

        if (!title) {
            errors.title = "Event title is required.";
        } else if (title.length > 200) {
            errors.title = "Event title cannot exceed 200 characters.";
        }

        const startAt = parseDate(body.startAt);

        if (!startAt) {
            errors.startAt = "A valid event start date and time is required.";
        }

        const endAt =
            body.endAt === undefined || body.endAt === null
                ? null
                : parseDate(body.endAt);

        if (body.endAt !== undefined && body.endAt !== null && !endAt) {
            errors.endAt = "Please provide a valid event end date and time.";
        }

        if (
            typeof body.description === "string" &&
            body.description.length > 10000
        ) {
            errors.description = "Description is too long.";
        }

        if (
            typeof body.category === "string" &&
            body.category.length > 80
        ) {
            errors.category = "Category cannot exceed 80 characters.";
        }

        if (
            typeof body.venue === "string" &&
            body.venue.length > 250
        ) {
            errors.venue = "Venue cannot exceed 250 characters.";
        }
        if (body.registrationRequired !== undefined && typeof body.registrationRequired !== "boolean") errors.registrationRequired = "Registration requirement must be true or false.";
        if (body.waitlistEnabled !== undefined && typeof body.waitlistEnabled !== "boolean") errors.waitlistEnabled = "Waitlist setting must be true or false.";
        if (body.capacity !== undefined && body.capacity !== null && (!Number.isInteger(body.capacity) || Number(body.capacity) < 1)) errors.capacity = "Capacity must be a positive whole number.";
        const registrationDeadline = body.registrationDeadline ? parseDate(body.registrationDeadline) : null;
        if (body.registrationDeadline && !registrationDeadline) errors.registrationDeadline = "Choose a valid registration deadline.";
        if (registrationDeadline && startAt && registrationDeadline >= startAt) errors.registrationDeadline = "Registration must close before the event starts.";

        if (Object.keys(errors).length > 0) {
            throw ApiError.badRequest("Please correct the event details.", errors);
        }

        validateEventDates(startAt!, endAt);

        if (
            body.recurrenceRule !== undefined &&
            !isObject(body.recurrenceRule)
        ) {
            throw ApiError.badRequest(
                "Recurrence rule must be a valid object."
            );
        }

        if (body.audience !== undefined && !isObject(body.audience)) {
            throw ApiError.badRequest("Audience must be a valid object.");
        }
        const validatedAudience = await validateEventAudience(
            templeId,
            isObject(body.audience) ? body.audience : {type: "all_families"}
        );

        const requestedStatus = typeof body.status === "string" && EVENT_STATUSES.includes(body.status as EventStatus) ? body.status as EventStatus : "draft";
        const publishAt = body.publishAt ? parseDate(body.publishAt) : null;
        if (requestedStatus === "scheduled" && (!publishAt || publishAt <= new Date())) throw ApiError.badRequest("Scheduled events need a future publication date.");
        const input: CreateEventInput = {
            templeId,
            title,
            description:
                typeof body.description === "string"
                    ? body.description.trim()
                    : null,
            category:
                typeof body.category === "string"
                    ? body.category.trim()
                    : null,
            venue:
                typeof body.venue === "string"
                    ? body.venue.trim()
                    : null,
            startAt: startAt!,
            endAt,
            isRecurring: body.isRecurring === true,
            recurrenceRule: isObject(body.recurrenceRule)
                ? body.recurrenceRule
                : {},
            audience: validatedAudience,
            status: requestedStatus,
            publishAt,
            registrationRequired: body.registrationRequired === true,
            capacity: typeof body.capacity === "number" ? body.capacity : null,
            waitlistEnabled: body.waitlistEnabled !== false,
            registrationDeadline,
            createdByUserId: user.id,
            createdByRole: user.role,
        };

        const client = await pool.connect();
        let event: Event.EventRow;
        try {
            await client.query("BEGIN");
            event = await Event.create(input, client);
            await client.query(
                `INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
                [randomUUID(), templeId, event.id, user.id, requestedStatus === "scheduled" ? "scheduled" : requestedStatus === "published" ? "published" : "created", JSON.stringify({
                    status: requestedStatus,
                    publishAt
                })]
            );
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
        await logCommunicationAudit({
            req, templeId, entity: "Event", entityId: event.id,
            name: event.title, action: "Created", status: event.status,
        });

        res.status(201).json({
            success: true,
            message: "Event created successfully.",
            data: Event.publicEvent(event),
        });
    } catch (error) {
        handleError(next, error);
    }
};

/**
 * PATCH /api/temples/:templeId/events/:eventId
 */
export const updateEvent = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req, "templeId");
        const eventId = getRouteParam(req, "eventId");
        const body: unknown = req.body;

        if (!templeId || !eventId) {
            throw ApiError.badRequest("Temple ID and Event ID are required.");
        }

        if (!isObject(body)) {
            throw ApiError.badRequest("A valid update request body is required.");
        }

        const permissions = await resolveEventPermissions(
            req as AuthedRequest,
            templeId
        );
        requireEventManage(permissions);

        const existing = await Event.findById(templeId, eventId);

        if (!existing) {
            throw ApiError.notFound("Event not found.");
        }

        const errors: Record<string, string> = {};

        if (Object.hasOwn(body, "title")) {
            if (typeof body.title !== "string" || !body.title.trim()) {
                errors.title = "Event title cannot be empty.";
            } else if (body.title.trim().length > 200) {
                errors.title = "Event title cannot exceed 200 characters.";
            }
        }

        if (
            Object.hasOwn(body, "description") &&
            body.description !== null &&
            typeof body.description !== "string"
        ) {
            errors.description = "Description must be text or null.";
        }

        if (
            Object.hasOwn(body, "category") &&
            body.category !== null &&
            typeof body.category !== "string"
        ) {
            errors.category = "Category must be text or null.";
        }

        if (
            Object.hasOwn(body, "venue") &&
            body.venue !== null &&
            typeof body.venue !== "string"
        ) {
            errors.venue = "Venue must be text or null.";
        }

        if (
            Object.hasOwn(body, "isRecurring") &&
            typeof body.isRecurring !== "boolean"
        ) {
            errors.isRecurring = "Recurring must be true or false.";
        }

        if (
            Object.hasOwn(body, "startAt") &&
            !parseDate(body.startAt)
        ) {
            errors.startAt = "Please provide a valid start date and time.";
        }

        if (
            Object.hasOwn(body, "endAt") &&
            body.endAt !== null &&
            !parseDate(body.endAt)
        ) {
            errors.endAt = "Please provide a valid end date and time or null.";
        }

        if (
            Object.hasOwn(body, "recurrenceRule") &&
            !isObject(body.recurrenceRule)
        ) {
            errors.recurrenceRule = "Recurrence rule must be an object.";
        }

        if (
            Object.hasOwn(body, "audience") &&
            !isObject(body.audience)
        ) {
            errors.audience = "Audience must be an object.";
        }

        if (
            Object.hasOwn(body, "category") &&
            typeof body.category === "string" &&
            body.category.length > 80
        ) {
            errors.category = "Category cannot exceed 80 characters.";
        }

        if (
            Object.hasOwn(body, "venue") &&
            typeof body.venue === "string" &&
            body.venue.length > 250
        ) {
            errors.venue = "Venue cannot exceed 250 characters.";
        }

        if (Object.keys(errors).length > 0) {
            throw ApiError.badRequest("Please correct the event details.", errors);
        }

        const nextStartAt = Object.hasOwn(body, "startAt")
            ? parseDate(body.startAt)!
            : existing.startAt;

        const nextEndAt = Object.hasOwn(body, "endAt")
            ? body.endAt === null
                ? null
                : parseDate(body.endAt)!
            : existing.endAt;

        validateEventDates(nextStartAt, nextEndAt);
        const validatedAudience = Object.hasOwn(body, "audience")
            ? await validateEventAudience(templeId, body.audience as Record<string, unknown>)
            : undefined;

        if (Object.hasOwn(body, "status")) {
            if (
                typeof body.status !== "string" ||
                !EVENT_STATUSES.includes(body.status as EventStatus)
            ) {
                throw ApiError.badRequest("Invalid event status.");
            }
            if (!canTransitionEventStatus(existing.status, body.status as EventStatus)) {
                throw ApiError.badRequest(`An event cannot move from ${existing.status} to ${body.status}.`);
            }
        }
        if (Object.hasOwn(body, "publishAt") && body.publishAt !== null && !parseDate(body.publishAt)) errors.publishAt = "Please provide a valid publication date.";
        if (Object.hasOwn(body, "cancellationReason") && (typeof body.cancellationReason !== "string" || !body.cancellationReason.trim())) errors.cancellationReason = "A cancellation reason is required.";
        if (Object.hasOwn(body, "registrationRequired") && typeof body.registrationRequired !== "boolean") errors.registrationRequired = "Registration requirement must be true or false.";
        if (Object.hasOwn(body, "waitlistEnabled") && typeof body.waitlistEnabled !== "boolean") errors.waitlistEnabled = "Waitlist setting must be true or false.";
        if (Object.hasOwn(body, "capacity") && body.capacity !== null && (!Number.isInteger(body.capacity) || Number(body.capacity) < 1)) errors.capacity = "Capacity must be a positive whole number.";
        const registrationDeadline = body.registrationDeadline === null ? null : body.registrationDeadline === undefined ? undefined : parseDate(body.registrationDeadline);
        if (body.registrationDeadline !== undefined && body.registrationDeadline !== null && !registrationDeadline) errors.registrationDeadline = "Choose a valid registration deadline.";
        const nextEventStart = Object.hasOwn(body, "startAt") ? parseDate(body.startAt) : existing.startAt;
        if (registrationDeadline && nextEventStart && registrationDeadline >= nextEventStart) errors.registrationDeadline = "Registration must close before the event starts.";

        if (Object.keys(errors).length > 0) throw ApiError.badRequest("Please correct the event details.", errors);

        const input: UpdateEventInput = {};

        if (Object.hasOwn(body, "title")) {
            input.title = (body.title as string).trim();
        }

        if (Object.hasOwn(body, "description")) {
            input.description = body.description as string | null;
        }

        if (Object.hasOwn(body, "category")) {
            input.category = body.category as string | null;
        }

        if (Object.hasOwn(body, "venue")) {
            input.venue = body.venue as string | null;
        }

        if (Object.hasOwn(body, "startAt")) {
            input.startAt = nextStartAt;
        }

        if (Object.hasOwn(body, "endAt")) {
            input.endAt = nextEndAt;
        }

        if (Object.hasOwn(body, "isRecurring")) {
            input.isRecurring = body.isRecurring as boolean;
        }

        if (Object.hasOwn(body, "recurrenceRule")) {
            input.recurrenceRule = body.recurrenceRule as Record<string, unknown>;
        }

        if (validatedAudience !== undefined) {
            input.audience = validatedAudience;
        }

        if (Object.hasOwn(body, "status")) {
            input.status = body.status as EventStatus;
            if (input.status === "completed" && !isEventCompletionDue(existing.status, existing.endAt)) {
                throw ApiError.badRequest("An event can be completed after its end time.");
            }
            if (input.status === "scheduled") {
                const publishAt = parseDate(body.publishAt);
                if (!publishAt || publishAt <= new Date()) throw ApiError.badRequest("Scheduled events need a future publication date.");
                input.publishAt = publishAt;
            }
            if (input.status === "cancelled") input.cancellationReason = (body.cancellationReason as string).trim();
        }
        if (Object.hasOwn(body, "publishAt")) input.publishAt = body.publishAt === null ? null : parseDate(body.publishAt)!;
        if (Object.hasOwn(body, "registrationRequired")) input.registrationRequired = body.registrationRequired as boolean;
        if (Object.hasOwn(body, "capacity")) input.capacity = body.capacity as number | null;
        if (Object.hasOwn(body, "waitlistEnabled")) input.waitlistEnabled = body.waitlistEnabled as boolean;
        if (Object.hasOwn(body, "registrationDeadline")) input.registrationDeadline = registrationDeadline ?? null;

        if (Object.keys(input).length === 0) {
            throw ApiError.badRequest("No event fields were provided to update.");
        }

        const client = await pool.connect();
        let updated: Event.EventRow | undefined;
        let eventBefore = existing;
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        let action: string;
        try {
            await client.query("BEGIN");
            const lockedEvent = await Event.findById(templeId, eventId, client, true);
            if (!lockedEvent) throw ApiError.notFound("Event not found.");
            eventBefore = lockedEvent;
            if (input.status && !canTransitionEventStatus(lockedEvent.status, input.status)) {
                throw ApiError.badRequest(`An event cannot move from ${lockedEvent.status} to ${input.status}.`);
            }
            if (input.status === "completed" && !isEventCompletionDue(lockedEvent.status, lockedEvent.endAt)) {
                throw ApiError.badRequest("An event can be completed after its end time.");
            }
            updated = await Event.update(templeId, eventId, input, client);
            if (!updated) throw ApiError.notFound("Event not found.");
            for (const key of ["title", "description", "category", "venue", "startAt", "endAt", "isRecurring", "recurrenceRule", "audience", "status", "publishAt", "cancellationReason", "registrationRequired", "capacity", "waitlistEnabled", "registrationDeadline"] as const) {
                if (Object.hasOwn(input, key)) {
                    const before = (eventBefore as unknown as Record<string, unknown>)[key];
                    const after = (updated as unknown as Record<string, unknown>)[key];
                    if (JSON.stringify(before) !== JSON.stringify(after)) changes[key] = {from: before, to: after};
                }
            }
            action = eventBefore.status !== updated.status
                ? updated.status === "published" ? "published" : updated.status === "scheduled" ? "scheduled" : updated.status === "cancelled" ? "cancelled" : updated.status === "completed" ? "completed" : "updated"
                : "updated";
            await client.query(
                `INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
                [randomUUID(), templeId, updated.id, getUser(req).id, action, JSON.stringify(changes)]
            );
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
        const audienceType = typeof updated.audience.type === "string"
            ? updated.audience.type
            : "all_families";
        if (updated.notificationDispatchPending) {
            const isCancellation = updated.status === "cancelled";
            const isUpdate = updated.notificationDispatchType?.startsWith("event_update:") ?? false;
            try {
                await notifyCommunicationAudience({
                    templeId,
                    entityType: updated.notificationDispatchType ?? (isCancellation ? "event_cancelled" : "event"),
                    entityId: updated.id,
                    title: isCancellation ? `Activity cancelled: ${updated.title}` : isUpdate ? `Activity updated: ${updated.title}` : updated.title,
                    content: isCancellation
                        ? `The temple has cancelled this activity. ${updated.title}`
                        : isUpdate
                            ? "The temple has updated this activity. Open it to see the current details."
                            : updated.description ?? `A new temple activity is scheduled for ${updated.startAt.toISOString()}.`,
                    audienceType,
                    audienceDetails: updated.audience,
                });
                await Event.markNotificationDispatchCompleted(templeId, updated.id);
            } catch (notificationError) {
                console.error("Event notification dispatch failed:", notificationError);
            }
        }

        const auditAction = existing.status !== updated.status
            ? updated.status === "published" ? "Published"
                : updated.status === "cancelled" ? "Cancelled" : "Updated"
            : "Updated";
        await logCommunicationAudit({
            req, templeId, entity: "Event", entityId: updated.id,
            name: updated.title, action: auditAction, status: updated.status,
        });

        res.status(200).json({
            success: true,
            message: "Event updated successfully.",
            data: Event.publicEvent(updated),
        });
    } catch (error) {
        handleError(next, error);
    }
};

/**
 * DELETE /api/temples/:templeId/events/:eventId
 */
export const deleteEvent = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req, "templeId");
        const eventId = getRouteParam(req, "eventId");

        if (!templeId || !eventId) {
            throw ApiError.badRequest("Temple ID and Event ID are required.");
        }

        const permissions = await resolveEventPermissions(
            req as AuthedRequest,
            templeId
        );
        requireEventManage(permissions);

        const client = await pool.connect();
        let existing: Event.EventRow | undefined;
        try {
            await client.query("BEGIN");
            existing = await Event.findById(templeId, eventId, client, true);
            if (!existing) throw ApiError.notFound("Event not found.");
            await client.query(
                `INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
                 VALUES ($1, $2, $3, $4, 'deleted', $5::jsonb)`,
                [randomUUID(), templeId, eventId, getUser(req).id, JSON.stringify({
                    title: existing.title,
                    status: existing.status
                })]
            );
            const deleted = await Event.remove(templeId, eventId, client);
            if (!deleted) throw ApiError.notFound("Event not found.");
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw error;
        } finally {
            client.release();
        }
        await logCommunicationAudit({
            req, templeId, entity: "Event", entityId: eventId,
            name: existing.title, action: "Deleted", status: "deleted",
        });

        res.status(200).json({
            success: true,
            message: "Event deleted successfully.",
        });
    } catch (error) {
        handleError(next, error);
    }
};

export const eventRegistrations = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req), templeId = getRouteParam(req, "templeId"), eventId = getRouteParam(req, "eventId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventView(permissions);
        const event = await Event.findById(templeId, eventId);
        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) throw ApiError.notFound("Event not found.");
        const admin = permissions.canManageEvents;
        const {rows} = await pool.query(
            `WITH users AS (
                 SELECT "id"::text AS id, "firstName" AS first_name, "lastName" AS last_name, "email"
                 FROM public.users
                 UNION ALL
                 SELECT id::text AS id, first_name, last_name, email
                 FROM registration.users
             )
             SELECT r."id",
                    r."eventId",
                    r."userId",
                    r."status",
                    r."createdAt",
                    NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS "participantName",
                    u."email" AS "participantEmail"
             FROM public.event_registrations r
                      LEFT JOIN users u ON u.id = r."userId"
             WHERE r."templeId" = $1
               AND r."eventId" = $2 ${admin ? "" : "AND r.\"userId\" = $3"}
             ORDER BY r."createdAt"`,
            admin ? [templeId, eventId] : [templeId, eventId, user.id]
        );
        res.json({success: true, data: rows});
    } catch (error) {
        next(error);
    }
};

export const registerForEvent = async (req: Request, res: Response, next: NextFunction) => {
    const client = await pool.connect();
    try {
        const user = getUser(req), templeId = getRouteParam(req, "templeId"), eventId = getRouteParam(req, "eventId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventView(permissions);
        requireEventParticipation(permissions);
        let event = await Event.findById(templeId, eventId);
        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) throw ApiError.notFound("Event not found.");
        if (event.status !== "published") throw ApiError.badRequest("Registration is closed for this event.");
        if (event.endAt && event.endAt <= new Date()) throw ApiError.badRequest("Registration is closed because the event has ended.");
        if (event.registrationDeadline && event.registrationDeadline <= new Date()) throw ApiError.badRequest("The registration deadline has passed.");
        await client.query("BEGIN");
        const lockedEvent = await Event.findById(templeId, eventId, client, true);
        if (!lockedEvent || !canViewEvent(lockedEvent, permissions.role, user.id, permissions.village)) throw ApiError.notFound("Event not found.");
        if (lockedEvent.status !== "published") throw ApiError.badRequest("Registration is closed for this event.");
        if (lockedEvent.endAt && lockedEvent.endAt <= new Date()) throw ApiError.badRequest("Registration is closed because the event has ended.");
        if (lockedEvent.registrationDeadline && lockedEvent.registrationDeadline <= new Date()) throw ApiError.badRequest("The registration deadline has passed.");
        event = lockedEvent;
        const existing = await client.query(`SELECT "id"
                                             FROM public.event_registrations
                                             WHERE "templeId" = $1
                                               AND "eventId" = $2
                                               AND "userId" = $3`, [templeId, eventId, user.id]);
        if (existing.rowCount) throw ApiError.badRequest("You already have a registration for this event.");
        const count = await client.query(`SELECT COUNT(*)::int AS count
                                          FROM public.event_registrations
                                          WHERE "templeId" = $1
                                            AND "eventId" = $2
                                            AND "status" = 'registered'`, [templeId, eventId]);
        const full = Boolean(event.capacity && count.rows[0].count >= event.capacity);
        const status = full ? "waitlisted" : "registered";
        if (full && !event.waitlistEnabled) throw ApiError.badRequest("This event has reached capacity.");
        const {rows} = await client.query(`INSERT INTO public.event_registrations("id", "templeId", "eventId", "userId", "status")
                                           VALUES ($1, $2, $3, $4, $5)
                                           RETURNING *`, [randomUUID(), templeId, eventId, user.id, status]);
        await client.query(`INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
                            VALUES ($1, $2, $3, $4, 'registration_created',
                                    $5::jsonb)`, [randomUUID(), templeId, eventId, user.id, JSON.stringify({status})]);
        await client.query(`INSERT INTO public.communication_notifications("id", "templeId", "recipientUserId",
                                                                           "channel", "title", "message",
                                                                           "relatedEntityType", "relatedEntityId",
                                                                           "status")
                            VALUES ($1, $2, $3, 'in_app', $4, $5, 'event_registration', $6,
                                    'sent')`, [randomUUID(), templeId, user.id, status === "registered" ? "Registration confirmed" : "Added to event waitlist", `${event.title}: ${status}.`, eventId]);
        await client.query("COMMIT");
        res.status(201).json({success: true, data: rows[0]});
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {
        });
        next(error);
    } finally {
        client.release();
    }
};

export const cancelRegistration = async (req: Request, res: Response, next: NextFunction) => {
    const client = await pool.connect();
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req, "templeId");
        const eventId = getRouteParam(req, "eventId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventView(permissions);
        requireEventParticipation(permissions);

        await client.query("BEGIN");
        const event = await Event.findById(templeId, eventId, client, true);
        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) throw ApiError.notFound("Event not found.");

        const activeRegistration = await client.query(
            `SELECT "id"
             FROM public.event_registrations
             WHERE "templeId" = $1
               AND "eventId" = $2
               AND "userId" = $3
               AND "status" IN ('registered', 'waitlisted')
                 FOR UPDATE`,
            [templeId, eventId, user.id]
        );
        if (!activeRegistration.rows[0]) throw ApiError.notFound("Active registration not found.");

        const {rows} = await client.query(
            `UPDATE public.event_registrations
             SET "status"='cancelled',
                 "updatedAt"=NOW()
             WHERE "templeId" = $1
               AND "eventId" = $2
               AND "userId" = $3
               AND "status" IN ('registered', 'waitlisted')
             RETURNING *`,
            [templeId, eventId, user.id]
        );
        const cancelledRegistration = rows[0];
        if (!cancelledRegistration) throw ApiError.notFound("Active registration not found.");

        await client.query(
            `INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
             VALUES ($1, $2, $3, $4, 'registration_cancelled', $5::jsonb)`,
            [randomUUID(), templeId, eventId, user.id, JSON.stringify({status: "cancelled"})]
        );
        await client.query(
            `INSERT INTO public.communication_notifications("id", "templeId", "recipientUserId", "channel", "title",
                                                            "message", "relatedEntityType", "relatedEntityId", "status")
             VALUES ($1, $2, $3, 'in_app', 'Registration cancelled', 'Your event registration was cancelled.',
                     'event_registration', $4, 'sent')`,
            [randomUUID(), templeId, user.id, eventId]
        );

        const registered = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count
             FROM public.event_registrations
             WHERE "templeId" = $1
               AND "eventId" = $2
               AND "status" = 'registered'`,
            [templeId, eventId]
        );
        const capacityAvailable = event.capacity === null || registered.rows[0].count < event.capacity;
        if (capacityAvailable) {
            const next = await client.query<{ id: string; userId: string }>(
                `SELECT "id", "userId"
                 FROM public.event_registrations
                 WHERE "templeId" = $1
                   AND "eventId" = $2
                   AND "status" = 'waitlisted'
                 ORDER BY "createdAt", "id"
                 LIMIT 1 FOR UPDATE`,
                [templeId, eventId]
            );
            const candidate = next.rows[0];
            if (candidate) {
                const promoted = await client.query(
                    `UPDATE public.event_registrations
                     SET "status"='registered',
                         "updatedAt"=NOW()
                     WHERE "templeId" = $1
                       AND "eventId" = $2
                       AND "id" = $3
                       AND "status" = 'waitlisted'
                     RETURNING "id"`,
                    [templeId, eventId, candidate.id]
                );
                if (promoted.rowCount) {
                    await client.query(
                        `INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
                         VALUES ($1, $2, $3, $4, 'registration_promoted', $5::jsonb)`,
                        [randomUUID(), templeId, eventId, candidate.userId, JSON.stringify({
                            from: "waitlisted",
                            to: "registered"
                        })]
                    );
                    await client.query(
                        `INSERT INTO public.communication_notifications("id", "templeId", "recipientUserId", "channel",
                                                                        "title", "message", "relatedEntityType",
                                                                        "relatedEntityId", "status")
                         VALUES ($1, $2, $3, 'in_app', 'Event registration confirmed',
                                 'A place is now available and your event registration is confirmed.',
                                 'event_registration', $4, 'sent')`,
                        [randomUUID(), templeId, candidate.userId, eventId]
                    );
                }
            }
        }

        await client.query("COMMIT");
        res.json({success: true, data: cancelledRegistration});
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        next(error);
    } finally {
        client.release();
    }
};

export const saveReminder = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req), templeId = getRouteParam(req, "templeId"), eventId = getRouteParam(req, "eventId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventView(permissions);
        requireEventParticipation(permissions);
        const event = await Event.findById(templeId, eventId);
        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) throw ApiError.notFound("Event not found.");
        const minutes = Number(req.body?.minutesBefore);
        if (![0, 15, 60, 1440, 2880].includes(minutes)) throw ApiError.badRequest("Invalid reminder timing.");
        const {rows} = await pool.query(`INSERT INTO public.event_reminders("id", "templeId", "eventId", "userId", "minutesBefore")
                                         VALUES ($1, $2, $3, $4, $5)
                                         ON CONFLICT("eventId","userId") DO UPDATE SET "minutesBefore"=EXCLUDED."minutesBefore",
                                                                                       "sentAt"=NULL,
                                                                                       "createdAt"=NOW()
                                         RETURNING *`, [randomUUID(), templeId, eventId, user.id, minutes]);
        res.json({success: true, data: rows[0]});
    } catch (error) {
        next(error);
    }
};

export const deleteReminder = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req, "templeId");
        const eventId = getRouteParam(req, "eventId");
        if (!templeId || !eventId) throw ApiError.badRequest("Temple ID and Event ID are required.");

        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventView(permissions);
        requireEventParticipation(permissions);
        const event = await Event.findById(templeId, eventId);
        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) {
            throw ApiError.notFound("Event not found.");
        }

        // Keep the delete scoped to the authenticated user's own reminder and tenant/event.
        await pool.query(
            `DELETE
             FROM public.event_reminders
             WHERE "templeId" = $1
               AND "eventId" = $2
               AND "userId" = $3`,
            [templeId, eventId, user.id]
        );
        res.json({success: true});
    } catch (error) {
        next(error);
    }
};

export const eventHistory = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req), templeId = getRouteParam(req, "templeId"), eventId = getRouteParam(req, "eventId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventManage(permissions);
        const event = await Event.findById(templeId, eventId);
        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) throw ApiError.notFound("Event not found.");
        const {rows} = await pool.query(`SELECT *
                                         FROM public.event_history
                                         WHERE "templeId" = $1
                                           AND "eventId" = $2
                                         ORDER BY "createdAt" DESC`, [templeId, eventId]);
        res.json({success: true, data: rows});
    } catch (error) {
        next(error);
    }
};

export const myEventActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req, "templeId");
        if (!templeId) throw ApiError.badRequest("Temple ID is required.");

        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventView(permissions);
        requireEventParticipation(permissions);

        // Retain the caller's own registration record, but only attach event details when
        // the event is still published and currently visible under its audience rules.
        const registrations = await pool.query(
            `SELECT r."id", r."templeId", r."eventId", r."status", r."createdAt", r."updatedAt"
             FROM public.event_registrations r
             WHERE r."templeId" = $1
               AND r."userId" = $2
             ORDER BY r."createdAt" DESC`,
            [templeId, user.id]
        );
        const visibleEvents = new Map(
            (await Event.listByTemple(templeId))
                .filter((event) => event.status === "published" && canViewEvent(event, permissions.role, user.id, permissions.village))
                .map((event) => [event.id, event])
        );
        const safeRegistrations = registrations.rows.map((registration) => {
            const event = visibleEvents.get(String(registration.eventId));
            if (!event) {
                // The registration is the caller's own personal record. Keep its status and
                // timestamps while withholding all event-identifying details.
                return {
                    id: registration.id,
                    eventId: registration.eventId,
                    status: registration.status,
                    createdAt: registration.createdAt,
                    updatedAt: registration.updatedAt,
                };
            }
            return {
                ...registration,
                title: event.title,
                startAt: event.startAt,
                endAt: event.endAt,
                venue: event.venue,
                eventStatus: event.status,
            };
        });

        const reminders = await pool.query(
            `SELECT r."eventId", r."minutesBefore", r."sentAt"
             FROM public.event_reminders r
             WHERE r."templeId" = $1
               AND r."userId" = $2`,
            [templeId, user.id]
        );
        const safeReminders = reminders.rows.filter((reminder) => visibleEvents.has(String(reminder.eventId)));
        res.status(200).json({success: true, data: {registrations: safeRegistrations, reminders: safeReminders}});
    } catch (error) {
        next(error);
    }
};

export const eventReport = async (req: Request, res: Response, next: NextFunction) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req, "templeId");
        const permissions = await resolveEventPermissions(req as AuthedRequest, templeId);
        requireEventManage(permissions);
        const {rows} = await pool.query(`SELECT e."id",
                                                e."title",
                                                e."status",
                                                e."startAt",
                                                COUNT(DISTINCT r."id") FILTER (WHERE r."status" = 'registered')::int AS registered,
                                                COUNT(DISTINCT r."id") FILTER (WHERE r."status" = 'waitlisted')::int AS waitlisted,
                                                COUNT(DISTINCT a."id") FILTER (WHERE a."status" = 'attended')::int   AS attended,
                                                COUNT(DISTINCT a."id") FILTER (WHERE a."status" = 'absent')::int     AS absent
                                         FROM public.communication_events e
                                                  LEFT JOIN public.event_registrations r ON r."eventId" = e."id"
                                                  LEFT JOIN public.event_attendance a ON a."eventId" = e."id"
                                         WHERE e."templeId" = $1
                                         GROUP BY e."id"
                                         ORDER BY e."startAt" DESC`, [templeId]);
        res.json({success: true, data: rows});
    } catch (error) {
        next(error);
    }
};

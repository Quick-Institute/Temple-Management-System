import type {NextFunction, Request, Response} from "express";
import {
    requireAnnouncementManage,
    requireAnnouncementView,
    resolveCommunicationPermissions,
} from "../middleware/communicationPermissions.js";
import ApiError from "../utils/errors.js";
import type {CreateEventInput, EventStatus, UpdateEventInput,} from "../models/Event.js";
import * as Event from "../models/Event.js";
import type {AuthedRequest} from "../middleware/auth.js";
import {canViewEvent} from "../services/communicationAudience.js";
import {notifyCommunicationAudience} from "../services/announcementNotification.service.js";
import pool from "../config/database.js";
import {logCommunicationAudit} from "../services/communicationAudit.service.js";

const EVENT_STATUSES: EventStatus[] = ["draft", "published", "cancelled"];

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const validateEventAudience = async (
    templeId: string,
    audience: Record<string, unknown>
): Promise<Record<string, unknown>> => {
    const type = typeof audience.type === "string" ? audience.type : "all_families";
    if (!["all_families", "committee", "village", "specific_families"].includes(type)) {
        throw ApiError.badRequest("Invalid event audience type.");
    }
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
             WHERE pt.id = $1
               AND u.status = 'active'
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
            `SELECT u.id::text AS id
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt.id = $1
               AND u.status = 'active'
               AND u.role = 'family-user'
               AND u.id::text = ANY ($2::text[])`,
            [templeId, userIds]
        );
        if (rows.length !== userIds.length) throw ApiError.badRequest("Every selected recipient must be an active family account belonging to this temple.");
        return {...audience, type, userIds};
    }
    return {...audience, type};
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

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const events = (await Event.listByTemple(templeId)).filter((event) =>
            canViewEvent(event, permissions.role, user.id, permissions.village)
        );

        res.status(200).json({
            success: true,
            count: events.length,
            data: events.map(Event.publicEvent),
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

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const event = await Event.findById(templeId, eventId);

        if (!event || !canViewEvent(event, permissions.role, user.id, permissions.village)) {
            throw ApiError.notFound("Event not found.");
        }

        res.status(200).json({
            success: true,
            data: Event.publicEvent(event),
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

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementManage(permissions);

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
            status: "draft",
            createdByUserId: user.id,
            createdByRole: user.role,
        };

        const event = await Event.create(input);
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

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementManage(permissions);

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

        }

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
        }

        if (Object.keys(input).length === 0) {
            throw ApiError.badRequest("No event fields were provided to update.");
        }

        const updated = await Event.update(templeId, eventId, input);

        if (!updated) {
            throw ApiError.notFound("Event not found.");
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

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementManage(permissions);

        const existing = await Event.findById(templeId, eventId);
        if (!existing) throw ApiError.notFound("Event not found.");
        const deleted = await Event.remove(templeId, eventId);
        if (!deleted) throw ApiError.notFound("Event not found.");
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

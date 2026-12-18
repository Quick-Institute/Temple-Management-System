import type {Request, Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import * as TempleRecord from "../models/TempleRecord.js";
import {validateCoAdmin, validateCoAdminPatch, validateTempleRecord} from "../utils/templeRecordValidation.js";
import ApiError from "../utils/errors.js";

/**
 * Temple information pages.
 *
 * GET /api/temple-records          list, with the filters the list page has (status, search)
 * GET /api/temple-records/mine     only the temples the signed-in admin controls
 * GET /api/temple-records/:id      one full record, child collections included
 */

const intParam = (value: unknown, fallback: number): number => {
    const parsed = Number.parseInt(String(value ?? ""), 10);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const strParam = (value: unknown): string | undefined => {
    const text = String(value ?? "").trim();
    return text ? text : undefined;
};

/** Shared by the list and 'mine' handlers. */
const listResponse = async (res: Response, options: TempleRecord.ListOptions) => {
    const limit = Math.min(Math.max(intParam(options.limit, 10), 1), 50);
    const page = Math.max(intParam(options.page, 1), 1);

    const {temples, total, counts} = await TempleRecord.list({...options, page, limit});

    res.json({
        success: true,
        count: temples.length,
        total,
        page,
        limit,
        pages: Math.max(Math.ceil(total / limit), 1),
        counts,
        temples,
    });
};

export const list = async (req: Request, res: Response) => {
    const status = strParam(req.query.status);
    if (status && status !== "all" && !TempleRecord.TEMPLE_STATUSES.includes(status as never)) {
        throw ApiError.badRequest(
            `status must be one of: all, ${TempleRecord.TEMPLE_STATUSES.join(", ")}.`
        );
    }

    await listResponse(res, {
        status,
        search: strParam(req.query.search),
        ownerEmail: strParam(req.query.ownerEmail),
        page: intParam(req.query.page, 1),
        limit: intParam(req.query.limit, 10),
    });
};

/** The temples the signed-in Temple Admin controls - the "My temple" page. */
export const mine = async (req: AuthedRequest, res: Response) => {
    if (!req.user?.email) throw ApiError.unauthorized("Sign in again to see your temples.");

    // Co-Admin is an assignment, not a registration role. Return only the temple whose active
    // assignment matches this authenticated email so the client selects the right tenant.
    if (req.user.role === "committee-member") {
        const assignment = await TempleRecord.coAdminAssignment(req.user.email);
        if (assignment) {
            await listResponse(res, {id: assignment.templeId, limit: intParam(req.query.limit, 10)});
            return;
        }
    }

    if (req.user.role !== "temple-admin" && req.user.role !== "super-admin") {
        const assignment = await TempleRecord.memberTempleAssignment(req.user.id, req.user.email);
        if (assignment) {
            await listResponse(res, {id: assignment.templeId, limit: intParam(req.query.limit, 10)});
            return;
        }
    }

    /*
     * A Super Administrator owns no temple - every temple belongs to the Temple Admins listed in
     * temple_owners - so filtering by their own email would answer with an empty list. That empty
     * answer is worse than it looks: the header switcher then has no temples to work on and the shell
     * falls back to the demo records it ships, which is how a platform administrator ended up looking
     * at a temple that exists only in the browser, with no households and no staff behind it.
     * They administer the platform, so they get the whole register and may open any of it.
     */
    const platformWide = isSuperAdmin(req);

    await listResponse(res, {
        ownerEmail: platformWide ? undefined : req.user.email,
        status: strParam(req.query.status),
        search: strParam(req.query.search),
        /*
         * ?includeScheduled=true keeps a temple whose deletion was confirmed on the list for the
         * three days it can still be restored. Only the caller's own temples are ever returned.
         */
        includeScheduled: String(req.query.includeScheduled ?? "").toLowerCase() === "true",
        page: intParam(req.query.page, 1),
        limit: intParam(req.query.limit, 10),
    });
};

export const one = async (req: Request, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    if (!id) throw ApiError.badRequest("A temple id is required.");

    const temple = await TempleRecord.findById(id);
    if (!temple) throw ApiError.notFound("Temple not found.");

    res.json({success: true, temple});
};

/* ---------------------------------------------------------------------------
 * Writes
 *
 * Who may do what:
 *   - the Temple Admins listed in temple_owners control their own temple;
 *   - the accounts in SUPER_ADMIN_EMAILS (default superadmin@quicksolution.lk) approve requests,
 *     send them back for correction, and may touch any temple.
 * A missing token is 401; a token that is not allowed to touch that temple is 403.
 * ------------------------------------------------------------------------- */

const editable = ["Active", "Pending approval", "Changes requested"];
const droppable = ["Pending approval", "Changes requested"];

const callerEmail = (req: AuthedRequest): string => {
    const email = req.user?.email;
    if (!email) throw ApiError.unauthorized("Sign in again to change a temple.");
    return email.toLowerCase();
};

const superAdmins = (): string[] =>
    (process.env.SUPER_ADMIN_EMAILS ?? "superadmin@quicksolution.lk")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);

/** The token's role, or - for tokens minted before the login existed - one of SUPER_ADMIN_EMAILS. */
const isSuperAdmin = (req: AuthedRequest): boolean => {
    if (req.user?.role === "super-admin") return true;
    const email = (req.user?.email ?? "").toLowerCase();
    return Boolean(email) && superAdmins().includes(email);
};

/** Loads the record and checks the caller may change it. */
const loadForWrite = async (
    req: AuthedRequest,
    id: string,
    options: { superAdmin?: boolean; templeAdminOnly?: boolean } = {}
) => {
    const temple = await TempleRecord.findById(id);
    if (!temple) throw ApiError.notFound("Temple not found.");

    const email = callerEmail(req);

    /* Refused before the super-admin shortcut below, so "only the Temple Admin" really means only. */
    if (options.templeAdminOnly && isSuperAdmin(req)) {
        throw new ApiError(403, "Only this temple's own administrator can manage its Co-Administrators.", {
            code: "TEMPLE_ADMIN_ONLY",
        });
    }

    if (isSuperAdmin(req)) return {temple, email};

    if (options.superAdmin) {
        throw new ApiError(403, "Only the system administrator can do that.", {code: "NOT_ALLOWED"});
    }
    if (!(await TempleRecord.isOwner(id, email))) {
        throw new ApiError(403, "You can only change temples you administer.", {code: "NOT_OWNER"});
    }
    return {temple, email};
};

const assertStatus = (temple: { status: string }, allowed: string[], action: string) => {
    if (!allowed.includes(temple.status)) {
        throw ApiError.conflict(
            `Cannot ${action} a temple that is "${temple.status}". Allowed here: ${allowed.join(", ")}.`
        );
    }
};

/** POST /api/temple-records */
export const create = async (req: AuthedRequest, res: Response) => {
    const email = callerEmail(req);
    const parsed = validateTempleRecord(req.body ?? {});
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);

    const record = parsed.value as TempleRecord.NewRecord;
    const temple = await TempleRecord.create(
        {...record, capacity: record.capacity.map((row, index) => ({...row, id: `cap-${index + 1}`}))},
        email
    );
    res.status(201).json({success: true, message: "Temple submitted for approval.", temple});
};

/** PATCH /api/temple-records/:id */
export const update = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id);
    assertStatus(temple, editable, "edit");

    const body = (req.body ?? {}) as Record<string, unknown>;
    /* Only the fields that were sent are validated and written. */
    const parsed = validateTempleRecord(body, {partial: true});
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);

    if (Object.keys(parsed.value).length === 0) {
        throw ApiError.badRequest("Nothing to update. Send at least one field.");
    }

    const updated = await TempleRecord.update(id, parsed.value);
    res.json({success: true, message: "Temple updated.", temple: updated});
};

/** DELETE /api/temple-records/:id - drops a request that was never approved. */
export const remove = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id);
    assertStatus(temple, droppable, "delete");

    await TempleRecord.remove(id);
    res.json({success: true, message: `Temple request ${id} deleted.`});
};

/** POST /api/temple-records/:id/approve - system administrator only. */
export const approve = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, {superAdmin: true});
    assertStatus(temple, ["Pending approval", "Changes requested"], "approve");

    const registrationId = temple.registrationId ?? (await TempleRecord.nextRegistrationId(temple.name));
    const updated = await TempleRecord.setStatus(id, {
        status: "Active",
        approvedOn: new Date().toISOString().slice(0, 10),
        deletionRequestedOn: null,
        reviewNote: null,
        registrationId,
    });

    res.json({success: true, message: `Approved as ${registrationId}.`, registrationId, temple: updated});
};

/** POST /api/temple-records/:id/request-changes - system administrator only. */
export const requestChanges = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, {superAdmin: true});
    assertStatus(temple, ["Pending approval", "Changes requested", "Active"], "send back");

    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    if (!note) throw ApiError.badRequest("Validation failed.", {note: "Say what needs changing."});

    const updated = await TempleRecord.setStatus(id, {
        status: "Changes requested",
        deletionRequestedOn: null,
        reviewNote: note,
    });
    res.json({success: true, message: "Sent back for changes.", temple: updated});
};

/** POST /api/temple-records/:id/request-deletion */
export const requestDeletion = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id);
    assertStatus(temple, ["Active"], "request deletion of");

    const updated = await TempleRecord.setStatus(id, {
        status: "Deletion requested",
        deletionRequestedOn: new Date().toISOString().slice(0, 10),
        reviewNote: null,
    });
    res.json({success: true, message: "Deletion requested.", temple: updated});
};

/** Today, and the day the three-day window ends - both as the plain dates the columns hold. */
const dayString = (offsetDays = 0): string =>
    new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * POST /api/temple-records/:id/confirm-deletion - system administrator only.
 *
 * Confirming is the decision the temple asked for, so it is not undone by the temple: the record
 * moves to "Deletion scheduled", drops out of its owners' lists at once (the users are disconnected
 * - see the owner filter in the model), and is erased when the three-day window closes. Until then
 * `restoreDeletion` puts everything back exactly as it was.
 */
export const confirmDeletion = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, {superAdmin: true});
    assertStatus(temple, ["Deletion requested"], "delete");

    const deletionScheduledOn = dayString();
    const deleteAfter = dayString(TempleRecord.DELETION_GRACE_DAYS);

    const updated = await TempleRecord.setStatus(id, {
        status: "Deletion scheduled",
        deletionRequestedOn: temple.deletionRequestedOn,
        deletionScheduledOn,
        deleteAfter,
        reviewNote: null,
    });

    res.json({
        success: true,
        message: `Deletion scheduled. The temple is disconnected now and its data is erased on ${deleteAfter}.`,
        deleteAfter,
        temple: updated,
    });
};

/**
 * POST /api/temple-records/:id/restore - takes a confirmed deletion back, inside the window.
 *
 * Two callers: the system administrator (who confirmed it) and the temple's own administrators.
 * The three days exist so the decision can be taken back by either of them, so this is the one
 * write an owner keeps while their temple is "Deletion scheduled". Once `deleteAfter` has passed
 * the record is gone or about to be, and the answer is 409 rather than a half-restored temple.
 */
export const restoreDeletion = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id);
    assertStatus(temple, ["Deletion scheduled"], "restore");

    if (temple.deleteAfter && temple.deleteAfter < dayString()) {
        throw ApiError.conflict(
            `The three-day window closed on ${temple.deleteAfter}: the temple is being erased and can no longer be restored.`
        );
    }

    const updated = await TempleRecord.setStatus(id, {
        status: "Active",
        deletionRequestedOn: null,
        deletionScheduledOn: null,
        deleteAfter: null,
        reviewNote: null,
    });

    res.json({success: true, message: "Deletion cancelled - the temple is Active again.", temple: updated});
};

/** POST /api/temple-records/:id/cancel-deletion */
export const cancelDeletion = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id);
    assertStatus(temple, ["Deletion requested"], "cancel deletion of");

    const updated = await TempleRecord.setStatus(id, {
        status: "Active",
        deletionRequestedOn: null,
        reviewNote: null,
    });
    res.json({success: true, message: "Deletion cancelled.", temple: updated});
};

/* ------------------------------ Co-Administrators -------------------------
 *
 * Co-Administrators are Quick Solutions (PVT) Ltd.'s own staff, so this corner is not the system
 * administrator's to touch: every write below passes {templeAdminOnly: true} to loadForWrite, which
 * means only the Temple Admin named in temple_owners may appoint, change or remove one. A Super
 * Administrator can still read the list - it is part of the record they review - and gets a 403 on
 * every write here, which is what the Settings and Temple Information screens rely on.
 */

const coAdminConflict = async (email: string, templeId: string) => {
    const existing = await TempleRecord.coAdminAssignment(email);
    if (!existing) return;
    if (existing.templeId === templeId) {
        throw ApiError.conflict(`${email} is already a Co-Administrator of this temple.`, {
            email: "Already appointed to this temple.",
        });
    }
    throw ApiError.conflict(
        `${email} is already a Co-Administrator of ${existing.templeName}. One Co-Administrator can serve only one temple.`,
        {email: "Already appointed to another temple."}
    );
};

/** POST /api/temple-records/:id/co-admins */
export const addCoAdmin = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, {templeAdminOnly: true});
    assertStatus(temple, editable, "appoint a Co-Administrator to");

    const parsed = validateCoAdmin((req.body ?? {}) as Record<string, unknown>);
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);

    await coAdminConflict(parsed.value.email, id);
    const coAdmin = await TempleRecord.addCoAdmin(id, parsed.value);
    res.status(201).json({success: true, message: "Co-Administrator appointed.", coAdmin});
};

/** PATCH /api/temple-records/:id/co-admins/:coAdminId */
export const updateCoAdmin = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const coAdminId = String(req.params.coAdminId ?? "").trim();
    const {temple} = await loadForWrite(req, id, {templeAdminOnly: true});
    assertStatus(temple, editable, "change a Co-Administrator of");

    /* PATCH: only the fields that were sent are validated and written, so { "status": "Suspended" }
       changes the status and leaves the person's name, role and email as they were. */
    const parsed = validateCoAdminPatch((req.body ?? {}) as Record<string, unknown>);
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);
    if (parsed.keys.length === 0) {
        throw ApiError.badRequest("Nothing to update. Send at least one field.");
    }

    const current = temple.coAdmins.find((coAdmin) => coAdmin.id === coAdminId);
    if (!current) throw ApiError.notFound("Co-Administrator not found.");

    /* The table holds whole rows, so the patch is merged over what the temple already has. */
    const merged = {
        role: parsed.value.role ?? current.role,
        name: parsed.value.name ?? current.name,
        email: parsed.value.email ?? current.email.toLowerCase(),
        phone: parsed.value.phone !== undefined ? parsed.value.phone : current.phone,
        reference: parsed.value.reference !== undefined ? parsed.value.reference : current.reference,
        status: parsed.value.status ?? current.status,
    };

    if (current.email.toLowerCase() !== merged.email) {
        await coAdminConflict(merged.email, id);
    }

    const coAdmin = await TempleRecord.updateCoAdmin(id, coAdminId, merged);
    res.json({success: true, message: "Co-Administrator updated.", coAdmin});
};

/** DELETE /api/temple-records/:id/co-admins/:coAdminId */
export const removeCoAdmin = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const coAdminId = String(req.params.coAdminId ?? "").trim();
    const {temple} = await loadForWrite(req, id, {templeAdminOnly: true});
    assertStatus(temple, editable, "remove a Co-Administrator from");

    const removed = await TempleRecord.removeCoAdmin(id, coAdminId);
    if (!removed) throw ApiError.notFound("Co-Administrator not found.");

    res.json({success: true, message: "Co-Administrator removed."});
};
/* ---------------------------------------------------------------------------
 * Co-Administrators: the list, and the permission matrix
 * ------------------------------------------------------------------------- */

/**
 * GET /api/temple-records/:id/co-admins
 *
 * One read for the whole section: the people, the modules the matrix has a column for, the levels a
 * cell may take, and whether this caller may change any of it. The screen never has to guess.
 */
export const listCoAdmins = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const temple = await TempleRecord.findById(id);
    if (!temple) throw ApiError.notFound("Temple not found.");

    const email = callerEmail(req);
    const isOwner = await TempleRecord.isOwner(id, email);
    const canManage = isOwner && !isSuperAdmin(req) && editable.includes(temple.status);

    res.json({
        success: true,
        canManage,
        reason: canManage
            ? null
            : !isOwner
                ? "Only this temple's own administrator can manage its Co-Administrators."
                : `Co-Administrators cannot be changed while the temple is "${temple.status}".`,
        coAdmins: temple.coAdmins,
        modules: TempleRecord.CO_ADMIN_MODULES,
        levels: TempleRecord.CO_ADMIN_LEVELS,
    });
};

/**
 * PUT /api/temple-records/:id/co-admins/:coAdminId/permissions
 *
 * Body: { "permissions": { "donations": "view", "events": "full" } }
 *
 * The whole object is replaced, so a module left out is a module taken away. Unknown module names
 * and unknown levels are dropped rather than stored - the matrix can only show the three levels, and
 * silently keeping something else would make the next read disagree with what was saved.
 */
export const updateCoAdminPermissions = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const coAdminId = String(req.params.coAdminId ?? "").trim();
    if (!coAdminId) throw ApiError.badRequest("A Co-Administrator id is required.");

    const {temple} = await loadForWrite(req, id, {templeAdminOnly: true});
    assertStatus(temple, editable, "change the permissions of a Co-Administrator of");

    const current = await TempleRecord.coAdminPermissions(id, coAdminId);
    if (!current) throw ApiError.notFound("Co-Administrator not found.");

    const body = (req.body ?? {}) as Record<string, unknown>;
    const permissions = TempleRecord.normalisePermissions(body.permissions ?? body);

    const coAdmin = await TempleRecord.setCoAdminPermissions(id, coAdminId, permissions);
    if (!coAdmin) throw ApiError.notFound("Co-Administrator not found.");

    res.json({success: true, message: "Permissions saved.", coAdmin});
};

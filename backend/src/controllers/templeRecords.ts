import type {Request, Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import * as TempleRecord from "../models/TempleRecord.js";
import * as User from "../models/User.js";
import * as PlatformSettings from "../models/PlatformSettings.js";
import {validateCoAdmin, validateCoAdminPatch, validateTempleRecord} from "../utils/templeRecordValidation.js";
import ApiError from "../utils/errors.js";
import {
    deletionFlowEnabled,
    requireCapability,
    resolveTempleAccess,
    scopeEmail,
    superAdminMayEditProfiles,
    type TempleAccess,
} from "../middleware/templeAccess.js";
import {logAuditTrail, resolveAuditActor} from "../services/audit.service.js";

/**
 * Temple information pages.
 *
 * GET  /api/temple-records            the register: everything the caller is allowed to administer
 * GET  /api/temple-records/mine       the caller's own temples (owned or appointed to)
 * GET  /api/temple-records/:id        one full record, child collections included
 * GET  /api/temple-directory          PUBLIC: approved temples, public fields only - no sign-in
 *
 * Who may do what is decided in src/middleware/templeAccess.ts from the proposal's permissions
 * matrix (§14.3) and access-control rules (§14.4), and applied here on every handler. The UI reads
 * the same answer back from the `access` object each response carries, so a button is never offered
 * for an operation the API would refuse.
 */

const intParam = (value: unknown, fallback: number): number => {
    const parsed = Number.parseInt(String(value ?? ""), 10);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const strParam = (value: unknown): string | undefined => {
    const text = String(value ?? "").trim();
    return text ? text : undefined;
};

/** The capabilities, in the shape the screens read. Sent with every record response. */
const accessPayload = (access: TempleAccess) => ({
    relationship: access.relationship,
    isSuperAdmin: access.isSuperAdmin,
    isOwner: access.isOwner,
    isCoAdmin: access.isCoAdmin,
    permissions: access.permissions,
    canView: access.canView,
    canEdit: access.canEdit,
    canManageCoAdmins: access.canManageCoAdmins,
    canManageStatus: access.canManageStatus,
    canConfirmDeletion: access.canConfirmDeletion,
    reason: access.reason,
});

/**
 * Shared by the list and 'mine' handlers.
 *
 * Every row carries the caller's own capabilities for that temple, in the same shape `one` returns,
 * so a screen never has to guess from the role whether to show Edit or the review buttons - and a
 * Co-Administrator without a grant is not offered one.
 */
const listResponse = async (req: AuthedRequest, res: Response, options: TempleRecord.ListOptions) => {
    const limit = Math.min(Math.max(intParam(options.limit, 10), 1), 50);
    const page = Math.max(intParam(options.page, 1), 1);

    const {temples, total, counts} = await TempleRecord.list({...options, page, limit});

    /* One lookup per distinct temple on the page (the platform role needs none). */
    const resolved = new Map<string, TempleAccess>();
    const accessFor = async (id: string): Promise<TempleAccess> => {
        const existing = resolved.get(id);
        if (existing) return existing;
        const access = await resolveTempleAccess(req.user, id);
        resolved.set(id, access);
        return access;
    };

    const rows = await Promise.all(
        temples.map(async (temple) => ({...temple, access: accessPayload(await accessFor(temple.id))}))
    );

    res.json({
        success: true,
        count: rows.length,
        total,
        page,
        limit,
        pages: Math.max(Math.ceil(total / limit), 1),
        counts,
        temples: rows,
    });
};

/**
 * GET /api/temple-records
 *
 * Signed-in only. The register used to answer anybody - applicant names, phone numbers and full
 * temple records included - which is the hole proposal §14.4 rule 1 closes: every protected
 * operation is authorized on the backend.
 *
 * What a caller gets back is scoped to their relationship:
 *   - Super Administrator: the whole register, for registration review (read-only);
 *   - Temple Admin / Co-Administrator: the temples they are attached to, nothing else;
 *   - anybody else: 403. Public information lives on GET /api/temple-directory.
 */
export const list = async (req: AuthedRequest, res: Response) => {
    const status = strParam(req.query.status);
    if (status && status !== "all" && !TempleRecord.TEMPLE_STATUSES.includes(status as never)) {
        throw ApiError.badRequest(
            `status must be one of: all, ${TempleRecord.TEMPLE_STATUSES.join(", ")}.`
        );
    }

    const user = req.user;
    if (!user?.email) throw ApiError.unauthorized("Sign in to read the temple register.");

    const platformWide = user.role === "super-admin";

    /*
     * A Temple Admin asking for somebody else's register is not an error worth shouting about - it is
     * simply not their data - so the scope filter is applied rather than a 403: they get the temples
     * they administer or were appointed to. Asking for an explicit ownerEmail that is not their own is
     * refused, because that is a request *for* other people's records.
     */
    const ownerEmail = strParam(req.query.ownerEmail);
    if (!platformWide && ownerEmail && ownerEmail.toLowerCase() !== user.email.toLowerCase()) {
        throw new ApiError(403, "You can only read the temples you administer.", {
            code: "TEMPLE_SCOPE_DENIED",
        });
    }

    if (!platformWide) {
        const ownsSomething =
            (await TempleRecord.list({assignedTo: scopeEmail(user), limit: 1})).total > 0;
        if (!ownsSomething) {
            throw new ApiError(
                403,
                "You are not an administrator of any temple. Public temple information is available from /api/temple-directory.",
                {code: "TEMPLE_SCOPE_DENIED"}
            );
        }
    }

    await listResponse(req, res, {
        status,
        search: strParam(req.query.search),
        /* Platform role: whatever owner filter it asked for. Otherwise: everything they are attached to. */
        ownerEmail: platformWide ? ownerEmail : undefined,
        assignedTo: platformWide ? undefined : scopeEmail(user),
        includeScheduled: String(req.query.includeScheduled ?? "").toLowerCase() === "true",
        page: intParam(req.query.page, 1),
        limit: intParam(req.query.limit, 10),
    });
};

/**
 * GET /api/temple-records/mine - the "My temple" page.
 *
 * Owned temples *and* temples the caller is an active Co-Administrator of. The Co-Administrator case
 * is why this no longer filters on temple_owners alone: an appointment gave them a dashboard with no
 * temple in it.
 */
export const mine = async (req: AuthedRequest, res: Response) => {
    if (!req.user?.email) throw ApiError.unauthorized("Sign in again to see your temples.");
    // This response determines the authenticated user's tenant. Never let an intermediary or
    // browser reuse it for another session or treat a stale validator response as assignment data.
    res.setHeader("Cache-Control", "private, no-store");

    /* Temple Admins have one canonical tenant on public.users. Other owner rows sharing this
       email must not broaden the tenant list returned to the dashboard. */
    if (req.user.role === "temple-admin") {
        const account = await User.findById(req.user.id);
        await listResponse(req, res, {
            id: account?.temple_id ?? "__unassigned__",
            assignedTo: scopeEmail(req.user),
            status: strParam(req.query.status),
            search: strParam(req.query.search),
            includeScheduled: String(req.query.includeScheduled ?? "").toLowerCase() === "true",
            page: intParam(req.query.page, 1),
            limit: intParam(req.query.limit, 10),
        });
        return;
    }

    // Co-Admin is an assignment, not a registration role. Return only the temple whose active
    // assignment matches this authenticated email so the client selects the right tenant.
    if (req.user.role === "committee-member") {
        const assignment = await TempleRecord.coAdminAssignment(req.user.email);
        if (assignment) {
            await listResponse(req, res, {id: assignment.templeId, limit: intParam(req.query.limit, 10)});
            return;
        }
    }

    if (req.user.role !== "temple-admin" && req.user.role !== "super-admin") {
        const assignment = await TempleRecord.memberTempleAssignment(req.user.id, req.user.email);
        if (assignment) {
            await listResponse(req, res, {id: assignment.templeId, limit: intParam(req.query.limit, 10)});
            return;
        }
    }

    /*
     * A Super Administrator owns no temple, so filtering by their own email would answer with an
     * empty list - and the header switcher would then fall back to the demo records it ships. They
     * administer the platform, so they get the whole register and may open any of it.
     */
    const platformWide = req.user.role === "super-admin";

    await listResponse(req, res, {
        /* `assignedTo` covers owned temples *and* Co-Administrator appointments - not both filters. */
        assignedTo: platformWide ? undefined : scopeEmail(req.user),
        status: strParam(req.query.status),
        search: strParam(req.query.search),
        /*
         * ?includeScheduled=true keeps a temple whose deletion was confirmed on the list for the
         * three days it can still be restored.
         */
        includeScheduled: String(req.query.includeScheduled ?? "").toLowerCase() === "true",
        page: intParam(req.query.page, 1),
        limit: intParam(req.query.limit, 10),
    });
};

/**
 * GET /api/temple-directory - the public half, no sign-in required.
 *
 * Approved temples only, and only the fields the proposal treats as public. This replaces the
 * anonymous full-record read: a family choosing a destination temple, a QR landing page or a public
 * profile all use this, and none of them receive banking details, owners or committee members.
 */
export const directory = async (req: Request, res: Response) => {
    const {temples, total} = await TempleRecord.directory({
        search: strParam(req.query.search),
        page: intParam(req.query.page, 1),
        limit: intParam(req.query.limit, 50),
    });

    res.json({success: true, count: temples.length, total, temples});
};

/** Loads a record and the caller's capabilities, refusing callers with no relationship at all. */
const loadWithAccess = async (req: AuthedRequest, id: string) => {
    if (!req.user?.email) throw ApiError.unauthorized("Sign in to open a temple record.");

    const temple = await TempleRecord.findById(id);
    if (!temple) throw ApiError.notFound("Temple not found.");

    const access = await resolveTempleAccess(req.user, id);
    return {temple, access};
};

/** GET /api/temple-records/:id - one full record, for the detail and edit screens. */
export const one = async (req: AuthedRequest, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = String(req.params.id ?? "").trim();
    if (!id) throw ApiError.badRequest("A temple id is required.");

    const {temple, access} = await loadWithAccess(req, id);
    requireCapability(access, "view");

    /*
     * §14.4 rule 12: the platform role's access to private temple information is for operational
     * oversight and must be recorded. A Super Administrator opening a temple's record is the one
     * read worth an audit line.
     */
    if (access.isSuperAdmin) {
        const actor = await resolveAuditActor(req);
        await logAuditTrail({
            templeId: temple.id,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Temple",
            targetName: temple.name,
            targetId: temple.id,
            action: "Viewed",
            reason: "Platform oversight read of a temple record",
            statusBadge: temple.status,
        });
    }

    res.json({success: true, temple, access: accessPayload(access)});
};

/* ---------------------------------------------------------------------------
 * Writes
 *
 * Who may do what (§14.3, §14.4):
 *   - the Temple Admins listed in temple_owners administer their own temple;
 *   - a Co-Administrator may read it always, and change it only with an explicit
 *     "templeProfile": "full" grant from that Temple Admin;
 *   - the accounts in SUPER_ADMIN_EMAILS (default superadmin@quicksolution.lk) approve, reject,
 *     suspend and send back - platform decisions - but do not edit a temple's information unless
 *     SUPER_ADMIN_TEMPLE_WRITE is switched on (§14.4 rule 12);
 *   - everybody else gets 403. A missing token is 401.
 * ------------------------------------------------------------------------- */

const editable = ["Active", "Pending approval", "Changes requested"];
const droppable = ["Pending approval", "Changes requested", "Rejected"];

const callerEmail = (req: AuthedRequest): string => {
    const email = req.user?.email;
    if (!email) throw ApiError.unauthorized("Sign in again to change a temple.");
    return email.toLowerCase();
};

/** Loads the record and refuses the caller unless they hold `capability` over it. */
const loadForWrite = async (
    req: AuthedRequest,
    id: string,
    capability: "edit" | "coAdmins" | "status" | "deletion" = "edit"
) => {
    const {temple, access} = await loadWithAccess(req, id);
    requireCapability(access, capability);
    return {temple, access, email: callerEmail(req)};
};

const assertStatus = (temple: { status: string }, allowed: string[], action: string) => {
    if (!allowed.includes(temple.status)) {
        throw ApiError.conflict(
            `Cannot ${action} a temple that is "${temple.status}". Allowed here: ${allowed.join(", ")}.`
        );
    }
};

/** One audit line per lifecycle decision - §14.4 rule 7, FR-14. */
const auditStatusChange = async (
    req: AuthedRequest,
    temple: { id: string; name: string },
    action:
        | "Created"
        | "Updated"
        | "Deleted"
        | "Deactivated"
        | "Reactivated"
        | "Approved"
        | "Rejected"
        | "Suspended"
        | "RoleChanged",
    reason: string,
    statusBadge: string
) => {
    const actor = await resolveAuditActor(req);
    await logAuditTrail({
        templeId: temple.id,
        adminName: actor.adminName,
        adminRole: actor.adminRole,
        targetType: "Temple",
        targetName: temple.name,
        targetId: temple.id,
        action,
        reason,
        statusBadge,
    });
};

/**
 * POST /api/temple-records
 *
 * Only a Temple Admin submits a temple (§10.2.1: "the Temple Admin shall submit and maintain temple
 * information through the approved workflow"). The UI has always hidden the form from other roles;
 * this is the check that makes it true for anybody calling the API directly. The account must also
 * be approved - a pending Temple Admin account cannot register a temple before the office has let
 * them in.
 */
export const create = async (req: AuthedRequest, res: Response) => {
    const user = req.user;
    if (!user?.email) throw ApiError.unauthorized("Sign in to submit a temple.");

    if (user.role !== "temple-admin") {
        throw new ApiError(
            403,
            user.role === "super-admin"
                ? "A Super Administrator reviews and approves temple registrations; the submission itself comes from the temple's own Temple Admin (proposal §10.2.1)."
                : "Only a Temple Admin can submit a temple registration.",
            {code: "TEMPLE_CREATE_DENIED"}
        );
    }

    const email = callerEmail(req);
    const parsed = validateTempleRecord(req.body ?? {});
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);

    /*
     * A temple that is already on the register is maintained, not submitted twice. A Rejected request
     * is the one exception: it is closed, so the temple may submit the registration again.
     */
    const existing = await TempleRecord.list({ownerEmail: email, status: "all", limit: 50});
    if (existing.temples.some((row) => row.status !== "Rejected")) {
        throw ApiError.conflict(
            "This account already has a temple on the register. Update that temple's information instead of submitting a second one.",
            {email: "Already the Temple Admin of a temple."}
        );
    }

    const record = parsed.value as TempleRecord.NewRecord;
    const temple = await TempleRecord.create(
        {...record, capacity: record.capacity.map((row, index) => ({...row, id: `cap-${index + 1}`}))},
        email
    );

    /* Ownership and the pending status are assigned by the model itself, after validation here. */
    await auditStatusChange(req, temple, "Created", "Temple submitted for approval", temple.status);

    res.status(201).json({
        success: true,
        message: "Temple submitted for approval.",
        temple,
        access: accessPayload(await resolveTempleAccess(user, temple.id)),
    });
};

/** PATCH /api/temple-records/:id */
export const update = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple, access} = await loadForWrite(req, id, "edit");
    assertStatus(temple, editable, "edit");

    const body = (req.body ?? {}) as Record<string, unknown>;
    /* Only the fields that were sent are validated and written. */
    const parsed = validateTempleRecord(body, {partial: true});
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);

    if (Object.keys(parsed.value).length === 0) {
        throw ApiError.badRequest("Nothing to update. Send at least one field.");
    }

    const updated = await TempleRecord.update(id, parsed.value);

    /*
     * A Super Administrator reaching this point is doing so under SUPER_ADMIN_TEMPLE_WRITE - the
     * exception §14.4 rule 12 asks to be explicit and recorded, so it gets its own audit line.
     */
    if (access.isSuperAdmin && superAdminMayEditProfiles()) {
        await auditStatusChange(req, temple, "Updated", "Platform support edit (SUPER_ADMIN_TEMPLE_WRITE)", temple.status);
    }

    res.json({success: true, message: "Temple updated.", temple: updated, access: accessPayload(access)});
};

/** DELETE /api/temple-records/:id - drops a request that was never approved. */
export const remove = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple, access} = await loadForWrite(req, id, "edit");
    assertStatus(temple, droppable, "delete");

    /*
     * Dropping a request is the submitting Temple Admin's decision. A Super Administrator refuses a
     * registration with reject (which keeps the record and its history) rather than erasing it, so
     * this stays with the temple unless the deployment explicitly allows the platform role to write.
     */
    if (access.isSuperAdmin && !superAdminMayEditProfiles()) {
        throw new ApiError(
            403,
            "Reject the registration instead: a Super Administrator does not erase a temple's record (proposal §14.3).",
            {code: "TEMPLE_EDIT_DENIED"}
        );
    }

    await TempleRecord.remove(id);
    await auditStatusChange(req, temple, "Deleted", "Unapproved temple request withdrawn", temple.status);
    res.json({success: true, message: `Temple request ${id} deleted.`});
};

/* ---------------------------- registration status --------------------------
 * FR-06: "The system shall allow the Super Administrator ... to manage temple registration statuses
 * such as Pending, Approved, Rejected, or Suspended." Approval, rejection, suspension and
 * reinstatement are platform decisions; the temple's own administrator only ever sees the result.
 * ------------------------------------------------------------------------- */

/** POST /api/temple-records/:id/approve - pending/changes-requested -> Approved (stored as Active). */
export const approve = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "status");
    assertStatus(temple, ["Pending approval", "Changes requested"], "approve");

    const registrationId = temple.registrationId ?? (await TempleRecord.nextRegistrationId(temple.name));
    const updated = await TempleRecord.setStatus(id, {
        status: "Active",
        approvedOn: new Date().toISOString().slice(0, 10),
        deletionRequestedOn: null,
        reviewNote: null,
        registrationId,
    });

    await auditStatusChange(req, temple, "Approved", `Registration approved as ${registrationId}`, "Active");

    res.json({
        success: true,
        message: `Approved as ${registrationId}.`,
        registrationId,
        temple: updated,
    });
};

/** POST /api/temple-records/:id/reject - pending/changes-requested -> Rejected, with a reason. */
export const reject = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "status");
    assertStatus(temple, ["Pending approval", "Changes requested"], "reject");

    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    if (!note) {
        throw ApiError.badRequest("Validation failed.", {note: "Say why the registration was refused."});
    }

    const updated = await TempleRecord.setStatus(id, {
        status: "Rejected",
        deletionRequestedOn: null,
        reviewNote: note,
    });

    await auditStatusChange(req, temple, "Rejected", note, "Rejected");

    res.json({success: true, message: "Registration rejected.", temple: updated});
};

/** POST /api/temple-records/:id/request-changes - approved/pending -> Changes requested, with a note. */
export const requestChanges = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "status");
    assertStatus(
        temple,
        ["Pending approval", "Changes requested", "Active"],
        "send back"
    );

    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    if (!note) throw ApiError.badRequest("Validation failed.", {note: "Say what needs changing."});

    const updated = await TempleRecord.setStatus(id, {
        status: "Changes requested",
        deletionRequestedOn: null,
        reviewNote: note,
    });

    await auditStatusChange(req, temple, "Updated", `Sent back for changes: ${note}`, "Changes requested");

    res.json({success: true, message: "Sent back for changes.", temple: updated});
};

/** POST /api/temple-records/:id/suspend - Approved -> Suspended. Access is withdrawn, data kept. */
export const suspend = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "status");
    assertStatus(temple, ["Active"], "suspend");

    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    const updated = await TempleRecord.setStatus(id, {
        status: "Suspended",
        deletionRequestedOn: null,
        reviewNote: note || null,
    });

    await auditStatusChange(req, temple, "Suspended", note || "Temple suspended by the platform", "Suspended");

    res.json({success: true, message: "Temple suspended.", temple: updated});
};

/** POST /api/temple-records/:id/reinstate - Suspended -> Approved. */
export const reinstate = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "status");
    assertStatus(temple, ["Suspended"], "reinstate");

    const updated = await TempleRecord.setStatus(id, {
        status: "Active",
        deletionRequestedOn: null,
        reviewNote: null,
    });

    await auditStatusChange(req, temple, "Reactivated", "Suspension lifted", "Active");

    res.json({success: true, message: "Temple reinstated.", temple: updated});
};

/* ------------------------------- deletion ---------------------------------
 * The proposal does not define a deletion lifecycle, a three-day window or a restore right. This
 * flow therefore ships as *provisional*: it is audited on every step and TEMPLE_DELETION_FLOW=disabled
 * turns it off entirely until the policy is signed off, without a code change.
 * ------------------------------------------------------------------------- */

const requireDeletionFlow = () => {
    if (!deletionFlowEnabled()) {
        throw new ApiError(
            403,
            "The temple deletion lifecycle is not part of the approved scope on this deployment (TEMPLE_DELETION_FLOW=disabled).",
            {code: "DELETION_FLOW_DISABLED"}
        );
    }
};

/** POST /api/temple-records/:id/request-deletion - the temple asks the platform to remove it. */
export const requestDeletion = async (req: AuthedRequest, res: Response) => {
    requireDeletionFlow();
    const id = String(req.params.id ?? "").trim();
    /* Asking is the temple's own act - it needs the right to maintain the temple, not the platform's. */
    const {temple} = await loadForWrite(req, id, "edit");
    assertStatus(temple, ["Active"], "request deletion of");

    const updated = await TempleRecord.setStatus(id, {
        status: "Deletion requested",
        deletionRequestedOn: new Date().toISOString().slice(0, 10),
        reviewNote: null,
    });

    await auditStatusChange(req, temple, "Deactivated", "Temple requested deletion", "Deletion requested");

    res.json({success: true, message: "Deletion requested.", temple: updated});
};

/** Today, and the day the three-day window ends - both as the plain dates the columns hold. */
const dayString = (offsetDays = 0): string =>
    new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * POST /api/temple-records/:id/confirm-deletion - system administrator only.
 *
 * Confirming is the decision the temple asked for, so it is not undone by the temple: the record
 * moves to "Deletion scheduled", drops out of its owners' lists at once, and is erased when the
 * three-day window closes. Until then `restoreDeletion` puts everything back exactly as it was.
 */
export const confirmDeletion = async (req: AuthedRequest, res: Response) => {
    requireDeletionFlow();
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "deletion");
    assertStatus(temple, ["Deletion requested"], "delete");

    const deletionScheduledOn = dayString();
    /*
     * The window is the platform's, not this file's: a Super Administrator who needs longer than
     * three days to be sure of a deletion changes it on Platform Settings, and the next confirmed
     * deletion uses it. Already-scheduled temples keep the date they were promised.
     */
    const deleteAfter = dayString(await PlatformSettings.deletionGraceDays());

    const updated = await TempleRecord.setStatus(id, {
        status: "Deletion scheduled",
        deletionRequestedOn: temple.deletionRequestedOn,
        deletionScheduledOn,
        deleteAfter,
        reviewNote: null,
    });

    await auditStatusChange(
        req,
        temple,
        "Deleted",
        `Deletion confirmed, data erased on ${deleteAfter}`,
        "Deletion scheduled"
    );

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
 */
export const restoreDeletion = async (req: AuthedRequest, res: Response) => {
    requireDeletionFlow();
    const id = String(req.params.id ?? "").trim();
    const {temple, access} = await loadWithAccess(req, id);
    /*
     * Two callers: the Super Administrator who confirmed it (deletion capability), and the temple's
     * own administrators taking their request back inside the window (their edit right).
     */
    requireCapability(access, access.canConfirmDeletion ? "deletion" : "edit");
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

    await auditStatusChange(req, temple, "Reactivated", "Deletion taken back inside the window", "Active");

    res.json({success: true, message: "Deletion cancelled - the temple is Active again.", temple: updated});
};

/** POST /api/temple-records/:id/cancel-deletion */
export const cancelDeletion = async (req: AuthedRequest, res: Response) => {
    requireDeletionFlow();
    const id = String(req.params.id ?? "").trim();
    const {temple} = await loadForWrite(req, id, "edit");
    assertStatus(temple, ["Deletion requested"], "cancel deletion of");

    const updated = await TempleRecord.setStatus(id, {
        status: "Active",
        deletionRequestedOn: null,
        reviewNote: null,
    });

    await auditStatusChange(req, temple, "Reactivated", "Deletion request withdrawn", "Active");

    res.json({success: true, message: "Deletion cancelled.", temple: updated});
};

/* ------------------------------ Co-Administrators -------------------------
 *
 * Decided by the Temple Admin alone (§14.4 rule 4: "Only the authorized Temple Admin may appoint or
 * remove a Co-Administrator"). Every write here needs canManageCoAdmins, which no other role has -
 * not the Co-Administrator, and not the Super Administrator.
 * ------------------------------------------------------------------------- */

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
    const {temple} = await loadForWrite(req, id, "coAdmins");
    assertStatus(temple, editable, "appoint a Co-Administrator to");

    const parsed = validateCoAdmin((req.body ?? {}) as Record<string, unknown>);
    if (!parsed.ok) throw ApiError.badRequest("Validation failed.", parsed.errors);

    await coAdminConflict(parsed.value.email, id);
    const coAdmin = await TempleRecord.addCoAdmin(id, parsed.value);

    await auditStatusChange(req, temple, "RoleChanged", `Appointed Co-Administrator ${parsed.value.email}`, temple.status);

    res.status(201).json({success: true, message: "Co-Administrator appointed.", coAdmin});
};

/** PATCH /api/temple-records/:id/co-admins/:coAdminId */
export const updateCoAdmin = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const coAdminId = String(req.params.coAdminId ?? "").trim();
    const {temple} = await loadForWrite(req, id, "coAdmins");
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
    await auditStatusChange(req, temple, "RoleChanged", `Updated Co-Administrator ${merged.email}`, temple.status);

    res.json({success: true, message: "Co-Administrator updated.", coAdmin});
};

/** DELETE /api/temple-records/:id/co-admins/:coAdminId */
export const removeCoAdmin = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const coAdminId = String(req.params.coAdminId ?? "").trim();
    const {temple} = await loadForWrite(req, id, "coAdmins");
    assertStatus(temple, editable, "remove a Co-Administrator from");

    const removed = await TempleRecord.removeCoAdmin(id, coAdminId);
    if (!removed) throw ApiError.notFound("Co-Administrator not found.");

    await auditStatusChange(req, temple, "RoleChanged", "Co-Administrator removed", temple.status);

    res.json({success: true, message: "Co-Administrator removed."});
};

/**
 * GET /api/temple-records/:id/co-admins
 *
 * One read for the whole section: the people, the modules the matrix has a column for, the levels a
 * cell may take, and whether this caller may change any of it.
 */
export const listCoAdmins = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const {temple, access} = await loadWithAccess(req, id);
    requireCapability(access, "view");

    const canManage = access.canManageCoAdmins && editable.includes(temple.status);

    res.json({
        success: true,
        canManage,
        reason: canManage
            ? null
            : !access.canManageCoAdmins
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
 * Body: { "permissions": { "donations": "view", "templeProfile": "full" } }
 *
 * The whole object is replaced, so a module left out is a module taken away.
 */
export const updateCoAdminPermissions = async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id ?? "").trim();
    const coAdminId = String(req.params.coAdminId ?? "").trim();
    if (!coAdminId) throw ApiError.badRequest("A Co-Administrator id is required.");

    const {temple} = await loadForWrite(req, id, "coAdmins");
    assertStatus(temple, editable, "change the permissions of a Co-Administrator of");

    const current = await TempleRecord.coAdminPermissions(id, coAdminId);
    if (!current) throw ApiError.notFound("Co-Administrator not found.");

    const body = (req.body ?? {}) as Record<string, unknown>;
    const permissions = TempleRecord.normalisePermissions(body.permissions ?? body);

    const coAdmin = await TempleRecord.setCoAdminPermissions(id, coAdminId, permissions);
    if (!coAdmin) throw ApiError.notFound("Co-Administrator not found.");

    await auditStatusChange(req, temple, "RoleChanged", `Permissions changed for ${current.email}`, temple.status);

    res.json({success: true, message: "Permissions saved.", coAdmin});
};

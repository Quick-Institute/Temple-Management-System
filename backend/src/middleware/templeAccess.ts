import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import {
    CO_ADMIN_MODULES,
    type CoAdminModule,
    type CoAdminPermissions,
    normalisePermissions,
    permissionLevel,
} from "../models/TempleRecord.js";
import type {AuthedRequest} from "./auth.js";

type AuthenticatedUser = NonNullable<AuthedRequest["user"]>;

/* ---------------------------------------------------------------------------
 * Who may touch one temple, and what exactly they may do with it
 *
 * Proposal §14.3 (Initial Permissions Matrix) and §14.4 (Access-Control Rules) fix the baseline:
 *
 *   Super Administrator   "Manage temple information: Limited platform-level access"
 *                         "Manage temple registration status: Full"
 *                         "View and manage temple records: No access by default"
 *   Temple Admin          "Manage temple information: Full, within assigned temple"
 *   Co-Administrator      "Limited, if authorized"
 *   Religious/committee   "Limited, if authorized"
 *   Family / community    "Own account / public information"
 *
 * Three rules follow from that and are enforced here rather than on a screen:
 *
 *   1. Reading a full record (banking, owners, documents, committee) needs a relationship with the
 *      temple. Being signed in is not a relationship - §14.4 rule 1.
 *   2. Writing a temple profile needs a *granted* right, not a role that merely sounds senior. The
 *      Super Administrator is therefore read-only on temple profiles unless the deployment turns on
 *      SUPER_ADMIN_TEMPLE_WRITE for a named operational reason (§14.4 rule 12).
 *   3. A Co-Administrator gets what the Temple Admin granted in the permission matrix, nothing more.
 *      No grant means no edit, and the same answer comes back to the screen so it can hide the
 *      action instead of offering one the API will refuse.
 * ------------------------------------------------------------------------- */

/** The module in the Co-Administrator matrix that covers temple information (§FR-10). */
export const TEMPLE_PROFILE_MODULE = "templeProfile" as const;

export type TempleRelationship =
    | "super-admin"
    | "temple-admin"
    | "co-admin"
    | "committee-member"
    | "family-user"
    | "none";

export interface TempleAccess {
    relationship: TempleRelationship;
    isSuperAdmin: boolean;
    isOwner: boolean;
    isCoAdmin: boolean;
    /** 'Active' | 'Invited' | 'Suspended' for an appointed Co-Administrator, else null. */
    coAdminStatus: string | null;
    /** The Co-Administrator matrix, empty for everybody else. */
    permissions: CoAdminPermissions;
    /** May read the full record - private fields included. */
    canView: boolean;
    /** May change the temple profile / temple records. */
    canEdit: boolean;
    /** May appoint, change or remove Co-Administrators (proposal: Temple Admin only). */
    canManageCoAdmins: boolean;
    /** May approve, reject, suspend, reinstate or send back (proposal: Super Administrator). */
    canManageStatus: boolean;
    /**
     * May *confirm* a deletion - the step that disconnects a live temple and erases it three days
     * later. Only the platform role holds it: an ordinary temple account may ask for a deletion and
     * take the request back, but it cannot erase an approved temple on its own.
     */
    canConfirmDeletion: boolean;
    /** Why the caller may not do something - shown in the UI, and in the 403 body. */
    reason: string | null;
}

/** Turn an env switch on: "1", "true", "yes", "on". Everything else, including empty, is off. */
const switchedOn = (name: string): boolean =>
    /^(1|true|yes|on)$/i.test((process.env[name] ?? "").trim());

/**
 * Whether the Super Administrator may edit temple profiles on this deployment.
 *
 * Off by default: §14.3 gives the platform role *limited* access to temple information and no
 * automatic right to edit a temple's records. A deployment that needs it for support work turns on
 * SUPER_ADMIN_TEMPLE_WRITE and every use is written to the audit log by the controller.
 */
export const superAdminMayEditProfiles = (): boolean => switchedOn("SUPER_ADMIN_TEMPLE_WRITE");

/**
 * Whether the temple deletion lifecycle (request → confirm → three-day window → erase) is part of
 * the approved scope on this deployment.
 *
 * The proposal does not define a hard-deletion window, so the flow ships as *provisional*: it works,
 * it is audited, and it can be switched off with TEMPLE_DELETION_FLOW=disabled until the policy is
 * signed off, without touching the code.
 */
export const deletionFlowEnabled = (): boolean =>
    (process.env.TEMPLE_DELETION_FLOW ?? "provisional").trim().toLowerCase() !== "disabled";

const none = (
    relationship: TempleRelationship,
    reason: string | null,
    extra: Partial<TempleAccess> = {}
): TempleAccess => ({
    relationship,
    isSuperAdmin: false,
    isOwner: false,
    isCoAdmin: false,
    coAdminStatus: null,
    permissions: {},
    canView: false,
    canEdit: false,
    canManageCoAdmins: false,
    canManageStatus: false,
    canConfirmDeletion: false,
    reason,
    ...extra,
});

const superAdminAccess = (): TempleAccess => {
    const mayWrite = superAdminMayEditProfiles();
    return {
        relationship: "super-admin",
        isSuperAdmin: true,
        isOwner: false,
        isCoAdmin: false,
        coAdminStatus: null,
        permissions: {},
        canView: true,
        canEdit: mayWrite,
        canManageCoAdmins: false,
        canManageStatus: true,
        canConfirmDeletion: deletionFlowEnabled(),
        reason: mayWrite
            ? null
            : "A Super Administrator reviews registration and status. Changing a temple's own " +
            "information stays with that temple's Temple Admin (proposal §14.3).",
    };
};

type AccessRow = {
    isOwner: boolean;
    coAdminStatus: string | null;
    permissions: unknown;
};

/**
 * Resolves the caller's relationship with one temple, and the capabilities that follow from it.
 * Never throws for "no relationship" - the caller decides whether that is a 403 (record reads and
 * writes) or simply a filtered list.
 */
export const resolveTempleAccess = async (
    user: AuthenticatedUser | undefined,
    templeId: string
): Promise<TempleAccess> => {
    if (!user?.email) {
        return none("none", "Sign in to open this temple's record.");
    }

    if (user.role === "super-admin") return superAdminAccess();

    const {rows} = await pool.query<AccessRow>(
        `SELECT EXISTS (SELECT 1
                        FROM public."temple_owners" o
                        WHERE o."templeId" = $1
                          AND LOWER(o."email") = LOWER($2)) AS "isOwner",
                (SELECT c."status"
                 FROM public."temple_co_admins" c
                 WHERE c."templeId" = $1
                   AND LOWER(c."email") = LOWER($2)
                 LIMIT 1)                                   AS "coAdminStatus",
                (
                    /* NOT NULL DEFAULT '{}'::jsonb in db/temple-records.sql, so no COALESCE is needed. */
                    SELECT c."permissions"
                    FROM public."temple_co_admins" c
                    WHERE c."templeId" = $1
                      AND LOWER(c."email") = LOWER($2)
                    LIMIT 1)                                AS "permissions"`,
        [templeId, user.email]
    );

    const row = rows[0];
    const isOwner = Boolean(row?.isOwner) && user.role === "temple-admin";
    const coAdminStatus = row?.coAdminStatus ?? null;

    if (isOwner) {
        return {
            relationship: "temple-admin",
            isSuperAdmin: false,
            isOwner: true,
            isCoAdmin: false,
            coAdminStatus,
            permissions: {},
            canView: true,
            canEdit: true,
            canManageCoAdmins: true,
            canManageStatus: false,
            canConfirmDeletion: false,
            reason: null,
        };
    }

    /* An appointment that is not active is not an authorization: invited and suspended are both out. */
    if (coAdminStatus && coAdminStatus !== "Active") {
        return none(
            "co-admin",
            `Your Co-Administrator appointment at this temple is "${coAdminStatus}". Ask the Temple Admin to activate it.`,
            {isCoAdmin: true, coAdminStatus}
        );
    }

    if (coAdminStatus === "Active") {
        const permissions = normalisePermissions(row?.permissions);
        /*
         * An appointment made before the permission matrix existed has no grants stored at all. It
         * still identifies a Co-Administrator the Temple Admin appointed, so reading the temple they
         * were appointed to is assumed - otherwise their own dashboard would 403 - but *writing* is
         * not: that needs an explicit "templeProfile": "full" grant (§14.4 rule 6).
         */
        const level = permissionLevel(
            Object.keys(permissions).length ? permissions : {[TEMPLE_PROFILE_MODULE]: "view"},
            TEMPLE_PROFILE_MODULE
        );

        const canView = level === "view" || level === "full";
        const canEdit = level === "full";

        return {
            relationship: "co-admin",
            isSuperAdmin: false,
            isOwner: false,
            isCoAdmin: true,
            coAdminStatus,
            permissions,
            canView,
            canEdit,
            canManageCoAdmins: false,
            canManageStatus: false,
            canConfirmDeletion: false,
            reason: canEdit
                ? null
                : canView
                    ? "Your appointment gives you view access to this temple's information. Ask the Temple Admin for edit access."
                    : "The Temple Admin has not granted you access to this temple's information.",
        };
    }

    if (user.role === "committee-member") {
        return none(
            "committee-member",
            "Committee and religious representatives see public temple information. A temple's private record is restricted to its own administrators (proposal §14.3)."
        );
    }

    if (user.role === "family-user") {
        return none(
            "family-user",
            "Family accounts see their own details and public temple information, not temple administration records."
        );
    }

    return none("none", "You are not an administrator of this temple.");
};

/** The relationship the caller has with a temple, for list scoping: their sign-in email. */
export const scopeEmail = (user: AuthenticatedUser | undefined): string | undefined =>
    user?.email ? user.email.toLowerCase() : undefined;

/** Throws the 403 that matches a capability, with a body the screen can print and act on. */
export const requireCapability = (
    access: TempleAccess,
    capability: "view" | "edit" | "coAdmins" | "status" | "deletion"
): void => {
    const allowed =
        capability === "view"
            ? access.canView
            : capability === "edit"
                ? access.canEdit
                : capability === "coAdmins"
                    ? access.canManageCoAdmins
                    : capability === "status"
                        ? access.canManageStatus
                        : access.canConfirmDeletion;

    if (allowed) return;

    const codes = {
        view: "TEMPLE_VIEW_DENIED",
        edit: "TEMPLE_EDIT_DENIED",
        coAdmins: "TEMPLE_ADMIN_ONLY",
        status: "NOT_ALLOWED",
        deletion: "NOT_ALLOWED",
    } as const;

    const messages = {
        view: "You do not have permission to read this temple's record.",
        edit: "You do not have permission to change this temple's information.",
        coAdmins: "Only this temple's own administrator can manage its Co-Administrators.",
        status: "Only the Super Administrator manages temple registration status.",
        deletion: "Only the Super Administrator can confirm or restore a temple deletion.",
    } as const;

    throw new ApiError(403, access.reason ? `${messages[capability]} ${access.reason}` : messages[capability], {
        code: codes[capability],
    });
};

/* ---------------------------------------------------------------------------
 * The older, narrower question: "may this account work inside this temple at all?"
 *
 * Used by the event/attendance controllers, which predate the permission matrix. Kept exactly as it
 * behaved - super administrator, owner, or an active Co-Administrator - so those modules keep
 * working while the temple-record endpoints move to the capability model above.
 * ------------------------------------------------------------------------- */

export interface TempleAccessResult {
    isOwner: boolean;
    isSuperAdmin: boolean;
}

export const checkTempleAccess = async (
    templeId: string,
    user: AuthenticatedUser
): Promise<TempleAccessResult> => {
    const isSuperAdmin = user.role === "super-admin";

    if (isSuperAdmin) {
        return {
            isOwner: true,
            isSuperAdmin: true,
        };
    }

    const {rows} = await pool.query<{
        is_owner: boolean;
        is_active_co_admin: boolean;
    }>(
        `SELECT EXISTS (SELECT 1
                        FROM public."temple_owners"
                        WHERE "templeId" = $1
                          AND LOWER("email") = LOWER($2)) AS is_owner,
                EXISTS (SELECT 1
                        FROM public."temple_co_admins"
                        WHERE "templeId" = $1
                          AND LOWER("email") = LOWER($2)
                          AND "status" = 'Active')        AS is_active_co_admin`,
        [templeId, user.email]
    );

    const access = rows[0];

    if (!access || (!access.is_owner && !access.is_active_co_admin)) {
        throw new ApiError(
            403,
            "You do not have permission to access this temple.",
            {code: "TEMPLE_ACCESS_DENIED"}
        );
    }

    return {
        isOwner: access.is_owner,
        isSuperAdmin: false,
    };
};

/** The modules the Co-Administrator matrix covers, re-exported so a controller needs one import. */
export {CO_ADMIN_MODULES};
/* ---------------------------------------------------------------------------
 * "May this account use this module, in this temple, at this level?"
 *
 * The Dana, suggestion, report and transfer modules each answered a narrower question on their own -
 * some checked only `isOwner`, some checked nothing at all - so a Co-Administrator the Temple Admin
 * had explicitly granted a module could not use it, while an endpoint that never asked could be used
 * by anybody. This is the one answer they all use now:
 *
 *   Temple Admin (owner)   the module, at every level - it is their temple
 *   Co-Administrator       only what the matrix grants: `view` reads, `full` reads and writes
 *   Super Administrator    reads, for the oversight the platform role exists for; writes only where
 *                          the caller allows it (Dana keeps the platform role as it was, so an
 *                          operator is not locked out of a deployment they administer)
 *   Committee, family      nothing - `resolveTempleAccess` already explains why
 *
 * A refusal is a 403 whose message names the grant that is missing, so the screen can print it and
 * the Temple Admin knows what to tick.
 * ------------------------------------------------------------------------- */

export type ModuleLevel = "view" | "full";

export const assertTempleModule = async (
    user: AuthenticatedUser | undefined,
    templeId: string,
    module: CoAdminModule,
    need: ModuleLevel,
    options: { superAdminMayWrite?: boolean } = {}
): Promise<TempleAccess> => {
    if (!user?.email) throw new ApiError(401, "Sign in to use this temple's modules.");

    const access = await resolveTempleAccess(user, templeId);

    if (access.isSuperAdmin) {
        if (need === "view" || options.superAdminMayWrite !== false) return access;
        throw new ApiError(403, "The Super Administrator reads temple records for oversight and does not change them.", {
            code: "NOT_ALLOWED",
        });
    }

    if (access.isOwner) return access;

    if (access.isCoAdmin && access.coAdminStatus === "Active") {
        const level = permissionLevel(access.permissions, module);
        if (level === "full" || (need === "view" && level === "view")) return access;

        throw new ApiError(
            403,
            level === "view"
                ? `Your Co-Administrator appointment gives you view access to this temple's ${module} module. Ask the Temple Admin for full access.`
                : `The Temple Admin has not granted you access to this temple's ${module} module.`,
            {code: "MODULE_NOT_GRANTED"}
        );
    }

    throw new ApiError(
        403,
        access.reason ?? access.reason === null
            ? `You are not an administrator of this temple, so its ${module} module is not available to you.`
            : access.reason,
        {code: "NOT_ALLOWED"}
    );
};
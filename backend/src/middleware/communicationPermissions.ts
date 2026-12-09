
import type { AuthedRequest } from "./auth.js";
import pool from "../config/database.js";

export type CommunicationRole =
    | "superAdmin"
    | "templeAdmin"
    | "coAdmin"
    | "religiousRepresentative"
    | "committeeRepresentative"
    | "family";

export type PermissionLevel = "full" | "ownTemple" | "limited" | "none";

export interface CommunicationPermissionResult {
    role: CommunicationRole;
    manageAnnouncements: PermissionLevel;
    templeId: string;
}

type RegistrationUser = {
    id: string;
    role: string;
    designation: string | null;
    temple_id: string | null;
};

const getAuthenticatedUser = (req: AuthedRequest) => {
    if (!req.user) {
        throw new Error("Authenticated user not found.");
    }

    return req.user;
};

export const resolveCommunicationPermissions = async (
    req: AuthedRequest,
    templeId: string
): Promise<CommunicationPermissionResult> => {
    const user = getAuthenticatedUser(req);

    // Super Administrator
    if (user.role === "super-admin") {
        return {
            role: "superAdmin",
            manageAnnouncements: "full",
            templeId,
        };
    }

    // Retrieve the authenticated user's registration details.
    const { rows } = await pool.query<RegistrationUser>(
        `SELECT id, role, designation, temple_id
         FROM registration.users
         WHERE id = $1
           AND LOWER(email) = LOWER($2)
           AND status = 'active'
         LIMIT 1`,
        [user.id, user.email]
    );

    const registrationUser = rows[0];

    if (!registrationUser) {
        return {
            role: "family",
            manageAnnouncements: "none",
            templeId,
        };
    }

    // Check whether this user is an active Co-Administrator
    // assigned to the requested temple.
    const coAdminResult = await pool.query(
        `SELECT 1
         FROM public."temple_co_admins"
         WHERE "templeId" = $1
           AND LOWER("email") = LOWER($2)
           AND "status" = 'Active'
         LIMIT 1`,
        [templeId, user.email]
    );

    if (coAdminResult.rows.length > 0) {
        return {
            role: "coAdmin",
            manageAnnouncements: "limited",
            templeId,
        };
    }

    // Verify that the registration account belongs to this temple.
    const templeResult = await pool.query(
        `SELECT 1
         FROM public."temples"
         WHERE "id" = $1
           AND "registrationId" = $2
         LIMIT 1`,
        [templeId, registrationUser.temple_id]
    );

    const belongsToTemple = templeResult.rows.length > 0;

    if (!belongsToTemple) {
        return {
            role: "family",
            manageAnnouncements: "none",
            templeId,
        };
    }

    // Temple Admin: must also be the registered temple owner.
    if (registrationUser.role === "temple-admin") {
        const ownerResult = await pool.query(
            `SELECT 1
             FROM public."temple_owners"
             WHERE "templeId" = $1
               AND LOWER("email") = LOWER($2)
             LIMIT 1`,
            [templeId, user.email]
        );

        if (ownerResult.rows.length > 0) {
            return {
                role: "templeAdmin",
                manageAnnouncements: "ownTemple",
                templeId,
            };
        }
    }

    // Religious Representative
    if (
        registrationUser.role === "committee-member" &&
        registrationUser.designation?.trim().toLowerCase() ===
            "authorized religious representative"
    ) {
        return {
            role: "religiousRepresentative",
            manageAnnouncements: "limited",
            templeId,
        };
    }

    // Committee / Donor Representative
    if (registrationUser.role === "committee-member") {
        return {
            role: "committeeRepresentative",
            manageAnnouncements: "limited",
            templeId,
        };
    }

    // Family / Community User
    if (registrationUser.role === "family-user") {
        return {
            role: "family",
            manageAnnouncements: "limited",
            templeId,
        };
    }

    return {
        role: "family",
        manageAnnouncements: "none",
        templeId,
    };
};
import ApiError from "../utils/errors.js";

export const requireAnnouncementView = (
    permissions: CommunicationPermissionResult
): void => {
    if (permissions.manageAnnouncements === "none") {
        throw new ApiError(
            403,
            "You do not have permission to view announcements.",
            { code: "ANNOUNCEMENT_VIEW_DENIED" }
        );
    }
};

export const requireAnnouncementManage = (
    permissions: CommunicationPermissionResult
): void => {
    const allowed =
        permissions.manageAnnouncements === "full" ||
        permissions.manageAnnouncements === "ownTemple";

    if (!allowed) {
        throw new ApiError(
            403,
            "You do not have permission to manage announcements.",
            { code: "ANNOUNCEMENT_MANAGE_DENIED" }
        );
    }
};
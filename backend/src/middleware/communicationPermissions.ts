import type {AuthedRequest} from "./auth.js";
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";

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
    village: string | null;
}

type RegistrationUser = {
    id: string;
    role: string;
    designation: string | null;
    temple_id: string | null;
    village: string | null;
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

    // Super Administrator has platform-level capabilities only. Tenant Communications
    // endpoints must not infer tenant access from the platform role.
    if (user.role === "super-admin") {
        return {
            role: "superAdmin",
            manageAnnouncements: "none",
            templeId,
            village: null,
        };
    }

    // Retrieve the authenticated user's registration details.
    const {rows} = await pool.query<RegistrationUser>(
        `SELECT id, role, designation, temple_id, village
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
            village: null,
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
            manageAnnouncements: "ownTemple",
            templeId,
            village: null,
        };
    }

    // Temple Admin accounts initially have no registration.temple_id because they register a new
    // temple themselves. Authorize that role by the explicit owner assignment instead.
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
                village: registrationUser.village,
            };
        }
    }

    // Member accounts use public.temples UUIDs; map through the shared temple code rather
    // than comparing the UUID to the separate public temple registrationId string.
    const templeResult = await pool.query(
        `SELECT 1
         FROM public."temples" pt
                  JOIN registration.temples rt ON LOWER(rt.code) = LOWER(pt.code)
         WHERE pt."id" = $1
           AND rt.id = $2
         LIMIT 1`,
        [templeId, registrationUser.temple_id]
    );

    if (templeResult.rows.length === 0) {
        return {
            role: "family",
            manageAnnouncements: "none",
            templeId,
            village: registrationUser.village,
        };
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
            village: registrationUser.village,
        };
    }

    // Committee / Donor Representative
    if (registrationUser.role === "committee-member") {
        return {
            role: "committeeRepresentative",
            manageAnnouncements: "limited",
            templeId,
            village: registrationUser.village,
        };
    }

    // Family / Community User
    if (registrationUser.role === "family-user") {
        return {
            role: "family",
            manageAnnouncements: "limited",
            templeId,
            village: registrationUser.village,
        };
    }

    return {
        role: "family",
        manageAnnouncements: "none",
        templeId,
        village: registrationUser.village,
    };
};

export const requireAnnouncementView = (
    permissions: CommunicationPermissionResult
): void => {
    if (permissions.manageAnnouncements === "none") {
        throw new ApiError(
            403,
            "You do not have permission to view announcements.",
            {code: "ANNOUNCEMENT_VIEW_DENIED"}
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
            {code: "ANNOUNCEMENT_MANAGE_DENIED"}
        );
    }
};

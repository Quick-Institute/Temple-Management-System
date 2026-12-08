
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import type { AuthedRequest } from "./auth.js";

type AuthenticatedUser = NonNullable<AuthedRequest["user"]>;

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

    const { rows } = await pool.query<{
        is_owner: boolean;
        is_active_co_admin: boolean;
    }>(
        `SELECT
            EXISTS (
                SELECT 1
                FROM public."temple_owners"
                WHERE "templeId" = $1
                  AND LOWER("email") = LOWER($2)
            ) AS is_owner,
            EXISTS (
                SELECT 1
                FROM public."temple_co_admins"
                WHERE "templeId" = $1
                  AND LOWER("email") = LOWER($2)
                  AND "status" = 'Active'
            ) AS is_active_co_admin`,
        [templeId, user.email]
    );

    const access = rows[0];

    if (!access || (!access.is_owner && !access.is_active_co_admin)) {
        throw new ApiError(
            403,
            "You do not have permission to access this temple.",
            { code: "TEMPLE_ACCESS_DENIED" }
        );
    }

    return {
        isOwner: access.is_owner,
        isSuperAdmin: false,
    };
};

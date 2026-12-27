import {Request, Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import {resolveTempleAccess} from "../middleware/templeAccess.js";
import {permissionLevel} from "../models/TempleRecord.js";
import bcrypt from "bcrypt";
import pool from "../config/database.js";
import {logAuditTrail, resolveAuditActor} from "../services/audit.service.js";
import {normalisePhone, PHONE_MESSAGE} from "../utils/phone.js";
import {
    syncPublicUserAccount,
    updatePublicUserAccountByEmail,
    updatePublicUserAccountStatus,
} from "../services/temple.service.js";

// GET /api/users - List users with search & filters (FR-08, FR-09)
/**
 * The users table is the one account table for the whole system and its columns are
 * camelCase; legacy rows are normalized here while the module's API speaks camelCase. Every response
 * keeps the shape the screens already use.
 */
const COLUMN_TO_API: Record<string, string> = {
    temple_id: "templeId",
    first_name: "firstName",
    last_name: "lastName",
    password_hash: "passwordHash",
    committee_name: "committeeName",
    custom_committee_name: "customCommitteeName",
    custom_designation: "customDesignation",
    is_permanent: "isPermanent",
    avatar_bg: "avatarBg",
    avatar_color: "avatarColor",
    deactivate_reason: "deactivateReason",
    deactivate_notes: "deactivateNotes",
    deactivate_notify_email: "deactivateNotifyEmail",
    deactivated_at: "deactivatedAt",
    perm_family: "permFamily",
    perm_dana: "permDana",
    perm_notices: "permNotices",
    perm_finance: "permFinance",
    created_at: "createdAt",
    updated_at: "updatedAt",
};

const toApiUser = (row: Record<string, unknown>): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(row)) {
        if (key === "password_hash" || key === "password_hash") continue;
        out[COLUMN_TO_API[key] ?? key] = value;
    }
    return out;
};

const mayManageUsers = async (req: Request, templeId: string, edit: boolean, targetRole?: string): Promise<boolean> => {
    const user = (req as AuthedRequest).user;
    if (!user) return false;
    if (user.role === "super-admin") return true;
    const access = await resolveTempleAccess(user, templeId);
    if (access.relationship === "temple-admin") return true;
    if (access.relationship !== "co-admin" || !targetRole) return false;
    const module = targetRole === "family-user" ? "families" : targetRole === "committee-member" ? "members" : null;
    if (!module) return false;
    const grant = permissionLevel(access.permissions, module);
    return edit ? grant === "full" : grant !== "none";
};

/* Typed as AuthedRequest because the router requires and resolves a valid token. */
export async function getUsers(req: AuthedRequest, res: Response) {
    try {
        const {q, committee, status, templeCode, templeName, templeId} = req.query;

        const caller = req.user;
        if (!caller) return res.status(401).json({success: false, message: "Authentication required."});

        let queryText = `
            SELECT u."id",
                   u."temple_id",
                   t."name" as "templeName",
                   t."code" as "templeCode",
                   u."first_name",
                   u."last_name",
                   u."name",
                   u."alias",
                   u."email",
                   u."phone",
                   u."nic",
                   u."committee_name",
                   u."custom_committee_name",
                   u."designation",
                   u."custom_designation",
                   u."role",
                   u."status",
                   u."is_permanent",
                   u."avatar",
                   u."avatar_bg",
                   u."avatar_color",
                   u."perm_family",
                   u."perm_dana",
                   u."perm_notices",
                   u."perm_finance",
                   u."deactivate_reason",
                   u."deactivate_notes",
                   u."deactivate_notify_email",
                   u."deactivated_at",
                   u."created_at",
                   u."updated_at"
            FROM users u
                     LEFT JOIN temples t ON u."temple_id" = t."id"
        `;

        const queryParams: unknown[] = [];
        /* Every filter appends here and the WHERE clause is assembled once at the end, so a request
         * with no filters runs the bare query instead of a predicate that is always true. The order of
         * the pushes fixes the $n each condition points at. */
        const where: string[] = [];

        if (caller.role !== "super-admin") {
            if (typeof templeId !== "string" || !templeId.trim()) {
                return res.status(400).json({success: false, message: "A temple ID is required."});
            }
            const mayViewFamilyUsers = await mayManageUsers(req, templeId.trim(), false, "family-user");
            const mayViewCommitteeUsers = await mayManageUsers(req, templeId.trim(), false, "committee-member");
            if (!mayViewFamilyUsers && !mayViewCommitteeUsers) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to view users for this temple."
                });
            }
            queryParams.push(templeId.trim());
            where.push(`u."temple_id" = $${queryParams.length}`);
            const mayViewAllUserRoles = await mayManageUsers(req, templeId.trim(), false, "temple-admin");
            if (!mayViewAllUserRoles) {
                const visibleRoles = [
                    ...(mayViewFamilyUsers ? ["family-user"] : []),
                    ...(mayViewCommitteeUsers ? ["committee-member"] : []),
                ];
                queryParams.push(visibleRoles);
                where.push(`u."role" = ANY($${queryParams.length}::text[])`);
            }
        }

        // Filter by Temple Code (FR-09 multi-tenancy) - completely dynamic per active temple
        if (caller.role === "super-admin" && (templeCode || templeName || templeId)) {
            const templeConditions: string[] = [];
            if (templeCode && typeof templeCode === "string" && templeCode.trim() !== "") {
                queryParams.push(templeCode.trim());
                templeConditions.push(`LOWER(t."code") = LOWER($${queryParams.length})`);
            }
            if (templeName && typeof templeName === "string" && templeName.trim() !== "") {
                queryParams.push(templeName.trim());
                templeConditions.push(`LOWER(t."name") = LOWER($${queryParams.length})`);
            }
            if (templeId && typeof templeId === "string" && templeId.trim() !== "") {
                queryParams.push(templeId.trim());
                templeConditions.push(`t."id" = $${queryParams.length}`);
            }
            if (templeConditions.length > 0) {
                /*
                 * A Super Administrator belongs to no temple. The platform administrator needs to see
                 * that row on a temple-scoped screen - it is one of the accounts they manage - but
                 * nobody else does: to a Temple Admin or a Co-Administrator the system account is
                 * somebody else's staff, and listing it in every temple made every roster look like it
                 * was run by the system administrator.
                 */
                const systemAccounts = req.user?.role === "super-admin" ? ` OR u."role" = 'super-admin'` : "";
                where.push(`(${templeConditions.join(" OR ")}${systemAccounts})`);
            }
        }

        // Filter by Committee
        if (committee && typeof committee === "string" && committee !== "all") {
            queryParams.push(committee);
            where.push(`u."committee_name" = $${queryParams.length}`);
        }

        // Filter by Status
        if (status && typeof status === "string" && status !== "all") {
            if (status === "active") {
                where.push(`(u."status" = 'active' OR u."status" = 'permanent')`);
            } else if (status === "deactivated") {
                where.push(`u."status" = 'deactivated'`);
            }
        }

        // Search query (name, email, phone, designation, committee)
        if (q && typeof q === "string" && q.trim() !== "") {
            const searchTerm = `%${q.trim().toLowerCase()}%`;
            queryParams.push(searchTerm);
            const idx = queryParams.length;
            where.push(`(
        LOWER(u."name") LIKE $${idx} OR
        LOWER(u."email") LIKE $${idx} OR
        LOWER(COALESCE(u."phone", '')) LIKE $${idx} OR
        LOWER(COALESCE(u."nic", '')) LIKE $${idx} OR
        LOWER(u."designation") LIKE $${idx} OR
        LOWER(u."committee_name") LIKE $${idx}
      )`);
        }

        if (where.length > 0) queryText += ` WHERE ${where.join(" AND ")}`;
        queryText += ` ORDER BY u."id" ASC`;

        const result = await pool.query(queryText, queryParams);

        res.json({
            success: true,
            count: result.rows.length,
            data: result.rows.map(toApiUser),
        });
    } catch (error) {
        console.error("Error fetching users:", error);
        res.status(500).json({success: false, message: "Internal server error fetching users"});
    }
}

// GET /api/users/:id - Get single user
export async function getUserById(req: Request, res: Response) {
    try {
        const userId = String(req.params.id);
        /* ids are UUIDs in the public schema; reject malformed IDs before they reach PostgreSQL. */
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
            return res.status(400).json({success: false, message: "Invalid user ID"});
        }

        const result = await pool.query(
            `SELECT u.*,
                    t."name" as "templeName",
                    t."code" as "templeCode"
             FROM users u
                      LEFT JOIN temples t ON u."temple_id" = t."id"
             WHERE u."id" = $1
             LIMIT 1`,
            [userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({success: false, message: "User not found"});
        }

        const user = toApiUser(result.rows[0]);
        const caller = (req as AuthedRequest).user;
        if (!caller) return res.status(401).json({success: false, message: "Authentication required."});
        if (!(await mayManageUsers(req, String(user.templeId ?? ""), false, String(user.role ?? "")))) {
            return res.status(403).json({success: false, message: "You do not have permission to view this user."});
        }

        res.json({success: true, data: user});
    } catch (error) {
        console.error("Error fetching user by ID:", error);
        res.status(500).json({success: false, message: "Internal server error"});
    }
}

/* The screens send role names in several shapes ("official", "committee", "temple_admin",
 * "super-admin"). users.role has one vocabulary, so every write goes through here first. */
type AccountRole = "super-admin" | "temple-admin" | "committee-member" | "family-user";

const normaliseRole = (raw: unknown): AccountRole | null => {
    const value = String(raw ?? "").trim().toLowerCase().replace(/[_\s]+/g, "-");
    if (["super-admin", "superadmin", "system-admin", "sysadmin"].includes(value)) return "super-admin";
    if (["temple-admin", "templeadmin", "admin"].includes(value)) return "temple-admin";
    if (["family-user", "family"].includes(value)) return "family-user";
    if (["committee-member", "committee", "official", "member"].includes(value)) return "committee-member";
    return null;
};

// POST /api/users - Create User (FR-01, FR-08, FR-14)
export async function createUser(req: AuthedRequest, res: Response) {
    try {
        const {
            templeName,
            templeCode,
            firstName,
            lastName,
            email,
            phoneNumber,
            phone,
            nic,
            nic_id,
            password,
            committeeName,
            customCommitteeName,
            designation,
            customDesignation,
            role = "official",
            permFamily = true,
            permDana = true,
            permNotices = true,
            permFinance = false,
        } = req.body;

        // Validation
        if (!firstName || !lastName || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "First name, last name, email, and password are required.",
            });
        }

        const cleanEmail = email.trim().toLowerCase();

        /*
         * A phone number is ten digits and belongs to one account. It is stored normalised, so
         * "+94 77 123 4567" and "0771234567" cannot both exist (see utils/phone.ts and the unique
         * index on users.phone).
         */
        const phoneInput = String(phoneNumber || phone || "").trim();
        if (phoneInput && !normalisePhone(phoneInput)) {
            return res.status(400).json({
                success: false,
                message: PHONE_MESSAGE,
                errors: {phone: PHONE_MESSAGE},
            });
        }
        const cleanPhone = phoneInput ? normalisePhone(phoneInput)! : "";
        const cleanNic = (nic || nic_id || "").trim();
        const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();

        /*
         * Only a Super Administrator may mint another Super Administrator, and that account is
         * system-wide: it belongs to no temple, so it must not be attached to one (an empty temple
         * payload used to create a placeholder temple called "Buddhist Temple").
         */
        const accountRole = normaliseRole(role);
        if (!accountRole) {
            return res.status(400).json({
                success: false,
                message: `Unknown role "${role}". Use super-admin, temple-admin, committee-member or family-user.`,
            });
        }
        if (accountRole === "super-admin" && req.user?.role !== "super-admin") {
            return res.status(403).json({
                success: false,
                message: "Only a Super Administrator can create another Super Administrator.",
            });
        }
        const isSuperAdmin = accountRole === "super-admin";

        let templeId: string | null = null;
        if (!isSuperAdmin) {
            const templeResult = await pool.query<{ id: string }>(
                `SELECT "id"
                 FROM public."temples"
                 WHERE (LOWER("code") = LOWER($1) AND $1 <> '')
                    OR (LOWER("name") = LOWER($2) AND $2 <> '')
                 LIMIT 1`,
                [String(templeCode || "").trim(), String(templeName || "").trim()]
            );
            templeId = templeResult.rows[0]?.id ?? null;
            if (!templeId) return res.status(400).json({success: false, message: "Select an existing temple."});
            if (!(await mayManageUsers(req, templeId, true, accountRole))) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to manage users for this temple."
                });
            }
        }

        // Check duplicate email
        const existingEmail = await pool.query(
            `SELECT "id"
             FROM users
             WHERE LOWER("email") = $1
             LIMIT 1`,
            [cleanEmail]
        );
        if (existingEmail.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: `An official with email "${cleanEmail}" already exists in the system.`,
            });
        }

        // Check duplicate phone: one number, one person
        if (cleanPhone) {
            const existingPhone = await pool.query(
                `SELECT "id", "name"
                 FROM users
                 WHERE phone = $1
                 LIMIT 1`,
                [cleanPhone]
            );
            if (existingPhone.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: `Phone number (${cleanPhone}) is already registered under "${existingPhone.rows[0].name}".`,
                    errors: {phone: "This phone number is already registered to another account."},
                });
            }
        }

        // Check duplicate NIC if provided
        if (cleanNic) {
            const existingNic = await pool.query(
                `SELECT "id", "name"
                 FROM users
                 WHERE LOWER("nic") = LOWER($1)
                 LIMIT 1`,
                [cleanNic]
            );
            if (existingNic.rows.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: `National ID (${cleanNic}) is already registered under official "${existingNic.rows[0].name}".`,
                });
            }
        }

        // Resolve Temple ID dynamically from request payload
        if (isSuperAdmin) templeId = null;

        const effectiveCommittee = isSuperAdmin
            ? "System Administration"
            : committeeName || "Dayaka Sabhawa";
        const effectiveDesignation = isSuperAdmin
            ? "Super Administrator"
            : designation || "Committee Member";

        // Hash Password (FR-01)
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // Initials Avatar
        const avatar = `${firstName[0] || ""}${lastName[0] || ""}`.toUpperCase() || "U";
        const avatarBg = "bg-emerald-100";
        const avatarColor = "text-emerald-800";

        const insertResult = await pool.query(
            `INSERT INTO users ("temple_id", "first_name", "last_name", "name", "alias", "email", "phone", "nic",
                                "password_hash", "committee_name", "custom_committee_name", "designation",
                                "custom_designation",
                                "role", "status", "is_permanent", "avatar", "avatar_bg", "avatar_color",
                                "perm_family", "perm_dana", "perm_notices", "perm_finance", "created_at", "updated_at")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                     $9, $10, $11, $12, $13,
                     $14, 'active', false, $15, $16, $17,
                     $18, $19, $20, $21, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             RETURNING *`,
            [
                templeId,
                firstName.trim(),
                lastName.trim(),
                fullName,
                "",
                cleanEmail,
                cleanPhone,
                cleanNic,
                passwordHash,
                effectiveCommittee,
                customCommitteeName || null,
                effectiveDesignation,
                customDesignation || null,
                accountRole,
                avatar,
                avatarBg,
                avatarColor,
                permFamily,
                permDana,
                permNotices,
                permFinance,
            ]
        );

        /* RETURNING * uses the live camelCase columns; toApiUser also strips the password hash. */
        const newUser = toApiUser(insertResult.rows[0]);

        if (!isSuperAdmin) {
            await syncPublicUserAccount({
                role: accountRole,
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                email: cleanEmail,
                phone: cleanPhone,
                passwordHash,
                templeId,
                templeCode: templeCode || null,
                templeName: templeName || null,
                designation: effectiveDesignation,
                committee: effectiveCommittee,
                nic: cleanNic || null,
                status: "active",
            });
        }

        const actor = await resolveAuditActor(req);

        // Log Audit Trail (FR-14)
        await logAuditTrail({
            templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "User",
            targetName: fullName,
            targetId: `USR-${newUser.id}`,
            action: "Created",
            reason: isSuperAdmin
                ? "Granted Super Administrator (system-wide) access"
                : `Assigned as ${newUser.designation} (${newUser.committeeName})`,
            statusBadge: "active",
        });

        res.status(201).json({
            success: true,
            message: `Official "${fullName}" created successfully!`,
            data: newUser,
        });
    } catch (error) {
        console.error("Error creating user:", error);
        res.status(500).json({success: false, message: "Internal server error creating user"});
    }
}

// PUT /api/users/:id - Edit User & Position/Permissions (FR-08, FR-14)
export async function updateUser(req: Request, res: Response) {
    try {
        const userId = String(req.params.id);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
            return res.status(400).json({success: false, message: "Invalid user ID"});
        }

        const {
            firstName,
            lastName,
            email,
            phone,
            nic,
            committeeName,
            customCommitteeName,
            designation,
            customDesignation,
            role,
            permFamily,
            permDana,
            permNotices,
            permFinance,
            newPassword,
        } = req.body;

        const existingRes = await pool.query(`SELECT *
                                              FROM users
                                              WHERE "id" = $1
                                              LIMIT 1`, [userId]);
        if (existingRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "User not found"});
        }
        const current = toApiUser(existingRes.rows[0]);
        const currentRole = String(current.role ?? "");
        if (!(await mayManageUsers(req, String(current.templeId ?? ""), true, currentRole))) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to manage users for this temple."
            });
        }

        let nextRole: AccountRole | undefined;
        if (role !== undefined) {
            nextRole = normaliseRole(role) ?? undefined;
            if (!nextRole) return res.status(400).json({success: false, message: "A valid user role is required."});
            if (nextRole === "super-admin" && (req as AuthedRequest).user?.role !== "super-admin") {
                return res.status(403).json({
                    success: false,
                    message: "Only a Super Administrator can assign the Super Administrator role."
                });
            }
            if (!(await mayManageUsers(req, String(current.templeId ?? ""), true, nextRole))) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to assign this role for the temple."
                });
            }
        }

        const fullName = `${(firstName || current.firstName).trim()} ${(lastName || current.lastName).trim()}`.trim();

        // Check email clash
        if (email && email.trim().toLowerCase() !== current.email.toLowerCase()) {
            const emailClash = await pool.query(
                `SELECT "id"
                 FROM users
                 WHERE LOWER("email") = $1
                   AND "id" != $2
                 LIMIT 1`,
                [email.trim().toLowerCase(), userId]
            );
            if (emailClash.rows.length > 0) {
                return res.status(409).json({success: false, message: "Email is already taken by another user."});
            }
        }

        /*
         * Phone: ten digits, and no other account may hold them. Checked on change only, so editing a
         * name never trips over the number the account already has.
         */
        let nextPhone: string | null = null;
        if (phone !== undefined && String(phone).trim() !== "") {
            const normalised = normalisePhone(String(phone));
            if (!normalised) {
                return res.status(400).json({
                    success: false,
                    message: PHONE_MESSAGE,
                    errors: {phone: PHONE_MESSAGE},
                });
            }
            if (normalised !== (current.phone ?? "")) {
                const phoneClash = await pool.query(
                    `SELECT "name"
                     FROM users
                     WHERE phone = $1
                       AND "id" != $2
                     LIMIT 1`,
                    [normalised, userId]
                );
                if (phoneClash.rows.length > 0) {
                    return res.status(409).json({
                        success: false,
                        message: `Phone number (${normalised}) is already registered under "${phoneClash.rows[0].name}".`,
                        errors: {phone: "This phone number is already registered to another account."},
                    });
                }
            }
            nextPhone = normalised;
        }

        // Optional password update
        let passwordHash = toApiUser(existingRes.rows[0]).passwordHash as string;
        if (newPassword && newPassword.trim().length >= 6) {
            const salt = await bcrypt.genSalt(10);
            passwordHash = await bcrypt.hash(newPassword.trim(), salt);
        }

        const updatedRes = await pool.query(
            `UPDATE users
             SET "first_name"            = COALESCE($1, "first_name"),
                 "last_name"             = COALESCE($2, "last_name"),
                 "name"                  = $3,
                 "email"                 = COALESCE($4, "email"),
                 "phone"                 = COALESCE($5, "phone"),
                 "nic"                   = COALESCE($6, "nic"),
                 "committee_name"        = COALESCE($7, "committee_name"),
                 "custom_committee_name" = COALESCE($8, "custom_committee_name"),
                 "designation"           = COALESCE($9, "designation"),
                 "custom_designation"    = COALESCE($10, "custom_designation"),
                 "role"                  = COALESCE($11, "role"),
                 "perm_family"           = COALESCE($12, "perm_family"),
                 "perm_dana"             = COALESCE($13, "perm_dana"),
                 "perm_notices"          = COALESCE($14, "perm_notices"),
                 "perm_finance"          = COALESCE($15, "perm_finance"),
                 "password_hash"         = $16,
                 "updated_at"            = CURRENT_TIMESTAMP
             WHERE "id" = $17
             RETURNING *`,
            [
                firstName ? firstName.trim() : null,
                lastName ? lastName.trim() : null,
                fullName,
                email ? email.trim().toLowerCase() : null,
                nextPhone,
                nic ? nic.trim() : null,
                committeeName || null,
                customCommitteeName || null,
                designation || null,
                customDesignation || null,
                nextRole ?? null,
                permFamily !== undefined ? permFamily : null,
                permDana !== undefined ? permDana : null,
                permNotices !== undefined ? permNotices : null,
                permFinance !== undefined ? permFinance : null,
                passwordHash,
                userId,
            ]
        );

        const updatedUser = toApiUser(updatedRes.rows[0]);

        await updatePublicUserAccountByEmail(current.email, {
            firstName: updatedUser.firstName,
            lastName: updatedUser.lastName,
            email: updatedUser.email,
            phone: updatedUser.phone,
            passwordHash: newPassword && newPassword.trim().length >= 6 ? passwordHash : undefined,
            designation: updatedUser.designation,
            committee: updatedUser.committeeName,
        });

        const actor = await resolveAuditActor(req);

        // Log Audit Trail (FR-14)
        await logAuditTrail({
            templeId: updatedUser.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "User",
            targetName: fullName,
            targetId: `USR-${userId}`,
            action: "Updated",
            reason: `Updated official profile & permissions (${updatedUser.designation})`,
            statusBadge: updatedUser.status,
        });

        res.json({
            success: true,
            message: `Official "${fullName}" updated successfully!`,
            data: updatedUser,
        });
    } catch (error) {
        console.error("Error updating user:", error);
        res.status(500).json({success: false, message: "Internal server error updating user"});
    }
}

// PATCH /api/users/:id/status - Deactivate / Reactivate User with Reason (FR-16, FR-14)
export async function updateUserStatus(req: Request, res: Response) {
    try {
        const userId = String(req.params.id);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
            return res.status(400).json({success: false, message: "Invalid user ID"});
        }
        const {status, deactivateReason, deactivateNotes} = req.body;

        if (!["active", "deactivated"].includes(status)) {
            return res.status(400).json({success: false, message: "Status must be 'active' or 'deactivated'."});
        }

        const checkRes = await pool.query(`SELECT *
                                           FROM users
                                           WHERE "id" = $1
                                           LIMIT 1`, [userId]);
        if (checkRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "User not found"});
        }
        const current = toApiUser(checkRes.rows[0]);
        if (!(await mayManageUsers(req, String(current.templeId ?? ""), true, String(current.role ?? "")))) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to manage users for this temple."
            });
        }

        // Cannot deactivate permanent monastic head
        if (current.isPermanent) {
            return res.status(403).json({
                success: false,
                message: "Permanent Monastic Head records cannot be deactivated.",
            });
        }

        const isDeactivating = status === "deactivated";
        if (isDeactivating) {
            if (!deactivateReason || typeof deactivateReason !== "string" || !deactivateReason.trim()) {
                return res.status(400).json({success: false, message: "Deactivation reason is required."});
            }
            if (!deactivateNotes || typeof deactivateNotes !== "string" || deactivateNotes.trim().length < 5) {
                return res.status(400).json({
                    success: false,
                    message: "Deactivation notes / clergy reference is required (minimum 5 characters)."
                });
            }
        }
        const deactivatedAt = isDeactivating ? new Date() : null;

        const updateRes = await pool.query(
            `UPDATE users
             SET "status"            = $1,
                 "deactivate_reason" = $2,
                 "deactivate_notes"  = $3,
                 "deactivated_at"    = $4,
                 "updated_at"        = CURRENT_TIMESTAMP
             WHERE "id" = $5
             RETURNING *`,
            [status, isDeactivating ? deactivateReason.trim() : null, isDeactivating ? deactivateNotes.trim() : null, deactivatedAt, userId]
        );

        const user = toApiUser(updateRes.rows[0]);

        await updatePublicUserAccountStatus(user.email, status === "active");

        const actor = await resolveAuditActor(req);

        // Log Audit (FR-14)
        await logAuditTrail({
            templeId: user.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "User",
            targetName: user.name,
            targetId: `USR-${userId}`,
            action: isDeactivating ? "Deactivated" : "Reactivated",
            reason: isDeactivating ? deactivateReason : "Official privileges reactivated by temple admin",
            statusBadge: status,
        });

        res.json({
            success: true,
            message: `User "${user.name}" has been ${isDeactivating ? "deactivated" : "reactivated"} successfully.`,
            data: user,
        });
    } catch (error) {
        console.error("Error updating user status:", error);
        res.status(500).json({success: false, message: "Internal server error updating user status"});
    }
}

// DELETE /api/users/:id - Delete User (FR-08, FR-14)
export async function deleteUser(req: Request, res: Response) {
    try {
        const userId = String(req.params.id);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
            return res.status(400).json({success: false, message: "Invalid user ID"});
        }

        const checkRes = await pool.query(`SELECT *
                                           FROM users
                                           WHERE "id" = $1
                                           LIMIT 1`, [userId]);
        if (checkRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "User not found"});
        }
        const user = checkRes.rows[0];
        if (!(await mayManageUsers(req, String(user.templeId ?? ""), true, String(user.role ?? "")))) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to manage users for this temple."
            });
        }

        if (user.isPermanent) {
            return res.status(403).json({
                success: false,
                message: "Permanent Monastic Head records cannot be deleted."
            });
        }

        await pool.query(`DELETE
                          FROM users
                          WHERE "id" = $1`, [userId]);
        const actor = await resolveAuditActor(req);

        // Audit log
        await logAuditTrail({
            templeId: user.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "User",
            targetName: user.name,
            targetId: `USR-${userId}`,
            action: "Deleted",
            reason: "Account removed from official clergy ledger",
            statusBadge: "deactivated",
        });

        res.json({
            success: true,
            message: `User "${user.name}" (USR-${userId}) was deleted successfully.`,
        });
    } catch (error) {
        console.error("Error deleting user:", error);
        res.status(500).json({success: false, message: "Internal server error deleting user"});
    }
}
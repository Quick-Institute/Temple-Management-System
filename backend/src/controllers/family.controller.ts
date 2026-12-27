import {Request, Response} from "express";
import bcrypt from "bcrypt";
import {randomBytes, randomInt} from "crypto";
import pool from "../config/database.js";
import type {AuthedRequest} from "../middleware/auth.js";
import {logAuditTrail, resolveAuditActor} from "../services/audit.service.js";
import {assertTempleModule} from "../middleware/templeAccess.js";
import ApiError from "../utils/errors.js";
import {listFamilyTransfers, transferFamilySelfService,} from "../services/familyTransfer.service.js";
import {
    getOrCreateTemple,
    syncPublicUserAccount,
    updatePublicUserAccountByEmail,
    updatePublicUserAccountStatus,
} from "../services/temple.service.js";

// Helper to generate cryptographically secure identifiers
function generateSecureId(prefix: string): string {
    return `${prefix}-${Date.now()}-${randomBytes(3).toString("hex")}`;
}

// Helper to format clean alphanumeric phone and NIC
function sanitize(val?: string | null): string {
    return val ? val.trim().toLowerCase() : "";
}

// GET /api/families/check-duplicate - Real-time duplicate check (FR-37)
export async function checkDuplicate(req: Request, res: Response) {
    try {
        const {nic, phone, email} = req.query;

        const cleanNic = sanitize(nic as string);
        const cleanPhone = (phone as string || "").replace(/[^0-9]/g, "");
        const cleanEmail = sanitize(email as string);

        if (!cleanNic && !cleanPhone && !cleanEmail) {
            return res.json({duplicate: false});
        }

        // 1. Check NIC system-wide (Strict Inter-Temple Barrier FR-37)
        if (cleanNic && cleanNic.length >= 8) {
            const nicMatch = await pool.query(
                `SELECT f."id",
                        f."familyCode",
                        f."name",
                        f."phone",
                        f."email",
                        f."nic",
                        f."village",
                        t."name" as "templeName",
                        t."code" as "templeCode"
                 FROM families f
                          LEFT JOIN temples t ON f."templeId" = t."id"
                 WHERE LOWER(f."nic") = $1
                 LIMIT 1`,
                [cleanNic]
            );

            if (nicMatch.rows.length > 0) {
                const found = nicMatch.rows[0];
                return res.json({
                    duplicate: true,
                    matchType: "National ID (NIC)",
                    name: found.name,
                    familyCode: found.familyCode,
                    phone: found.phone,
                    templeName: found.templeName || "Affiliated Parish Temple",
                    templeCode: found.templeCode,
                    village: found.village,
                    message: `This National ID (${cleanNic.toUpperCase()}) is already registered under "${found.name}" at "${found.templeName}". Duplicate accounts are not permitted. Please use Temple Transfer instead.`
                });
            }
        }

        // 2. Check Phone
        if (cleanPhone && cleanPhone.length >= 7) {
            const phoneMatch = await pool.query(
                `SELECT f."id",
                        f."familyCode",
                        f."name",
                        f."phone",
                        f."email",
                        f."nic",
                        f."village",
                        t."name" as "templeName",
                        t."code" as "templeCode"
                 FROM families f
                          LEFT JOIN temples t ON f."templeId" = t."id"
                 WHERE REGEXP_REPLACE(f."phone", '[^0-9]', '', 'g') LIKE $1
                 LIMIT 1`,
                [`%${cleanPhone}%`]
            );

            if (phoneMatch.rows.length > 0) {
                const found = phoneMatch.rows[0];
                return res.json({
                    duplicate: true,
                    matchType: "Mobile Phone Number",
                    name: found.name,
                    familyCode: found.familyCode,
                    phone: found.phone,
                    templeName: found.templeName || "Affiliated Parish Temple",
                    templeCode: found.templeCode,
                    village: found.village,
                    message: `This phone number (${found.phone}) is already associated with "${found.name}" (${found.templeName}).`
                });
            }
        }

        // 3. Check Email
        if (cleanEmail && cleanEmail.includes("@")) {
            const emailMatch = await pool.query(
                `SELECT f."id",
                        f."familyCode",
                        f."name",
                        f."phone",
                        f."email",
                        f."nic",
                        f."village",
                        t."name" as "templeName",
                        t."code" as "templeCode"
                 FROM families f
                          LEFT JOIN temples t ON f."templeId" = t."id"
                 WHERE LOWER(COALESCE(f."email", '')) = $1
                 LIMIT 1`,
                [cleanEmail]
            );

            if (emailMatch.rows.length > 0) {
                const found = emailMatch.rows[0];
                return res.json({
                    duplicate: true,
                    matchType: "Email Address",
                    name: found.name,
                    familyCode: found.familyCode,
                    phone: found.phone,
                    templeName: found.templeName || "Affiliated Parish Temple",
                    templeCode: found.templeCode,
                    village: found.village,
                    message: `This email address is already linked with family "${found.name}".`
                });
            }
        }

        res.json({duplicate: false});
    } catch (error) {
        console.error("Duplicate check error:", error);
        res.status(500).json({duplicate: false, error: "Check failed"});
    }
}

// GET /api/families - List families with dependents (FR-23, FR-09)
export async function getFamilies(req: Request, res: Response) {
    try {
        const {q, ward, status, templeCode, templeName, templeId} = req.query;

        let queryText = `
            SELECT f."id",
                   f."familyCode",
                   f."templeId",
                   t."name" as "templeName",
                   t."code" as "templeCode",
                   f."firstName",
                   f."lastName",
                   f."name",
                   f."alias",
                   f."nic",
                   f."email",
                   f."phone",
                   f."address",
                   f."village",
                   f."district",
                   f."postalCode",
                   f."ward",
                   f."status",
                   f."enrollmentMode",
                   f."enrollmentType",
                   f."certificateNumber",
                   f."familyQrPass",
                   f."deactivateReason",
                   f."deactivateNotes",
                   f."danaTurnNotes",
                   f."clericalNotes",
                   f."createdAt",
                   f."updatedAt",
                   COALESCE(
                                   json_agg(
                                   json_build_object(
                                           'id', m."id",
                                           'name', m."fullName",
                                           'role', m."relationship",
                                           'age', m."age",
                                           'gender', m."gender"
                                   )
                                           ) FILTER (WHERE m."id" IS NOT NULL),
                                   '[]'
                   )        as "members"
            FROM families f
                     LEFT JOIN temples t ON f."templeId" = t."id"
                     LEFT JOIN family_members m ON f."id" = m."familyId"
            WHERE 1 = 1
        `;

        const queryParams: unknown[] = [];

        // Multi-tenancy temple isolation (FR-09) - completely dynamic per logged-in temple
        if (templeCode || templeName || templeId) {
            const conditions: string[] = [];
            if (templeCode && typeof templeCode === "string" && templeCode.trim() !== "") {
                queryParams.push(templeCode.trim());
                conditions.push(`LOWER(t."code") = LOWER($${queryParams.length})`);
            }
            if (templeName && typeof templeName === "string" && templeName.trim() !== "") {
                queryParams.push(templeName.trim());
                conditions.push(`LOWER(t."name") = LOWER($${queryParams.length})`);
            }
            if (templeId && typeof templeId === "string" && templeId.trim() !== "") {
                queryParams.push(templeId.trim());
                conditions.push(`t."id" = $${queryParams.length}`);
            }
            if (conditions.length > 0) {
                queryText += ` AND (${conditions.join(" OR ")})`;
            }
        }

        // Ward filter
        if (ward && typeof ward === "string" && ward !== "all") {
            queryParams.push(ward.toLowerCase());
            queryText += ` AND LOWER(f."ward") = $${queryParams.length}`;
        }

        // Status filter
        if (status && typeof status === "string" && status !== "all") {
            queryParams.push(status.toLowerCase());
            queryText += ` AND LOWER(f."status") = $${queryParams.length}`;
        }

        // Search query
        if (q && typeof q === "string" && q.trim() !== "") {
            const term = `%${q.trim().toLowerCase()}%`;
            queryParams.push(term);
            const idx = queryParams.length;
            queryText += ` AND (
        LOWER(f."name") LIKE $${idx} OR
        LOWER(f."familyCode") LIKE $${idx} OR
        LOWER(f."nic") LIKE $${idx} OR
        LOWER(f."phone") LIKE $${idx} OR
        LOWER(COALESCE(f."email", '')) LIKE $${idx} OR
        LOWER(f."village") LIKE $${idx} OR
        LOWER(f."address") LIKE $${idx}
      )`;
        }

        queryText += `
      GROUP BY f."id", t."name", t."code"
      ORDER BY f."createdAt" DESC
    `;

        const result = await pool.query(queryText, queryParams);

        res.json({
            success: true,
            count: result.rows.length,
            data: result.rows,
        });
    } catch (error) {
        console.error("Error fetching families:", error);
        res.status(500).json({success: false, message: "Internal server error fetching families"});
    }
}

// Helper to fetch members for a family
async function fetchFamilyMembers(familyId: string) {
    const membersRes = await pool.query(
        `SELECT "id", "fullName" as "name", "relationship" as "role", "age", "gender"
         FROM family_members
         WHERE "familyId" = $1
         ORDER BY "createdAt" ASC`,
        [familyId]
    );
    return membersRes.rows;
}

// GET /api/families/my-family - Get logged-in family-user's own household & members
export async function getMyFamily(req: AuthedRequest, res: Response) {
    try {
        const userEmail = (req.user?.email || "").trim().toLowerCase();
        const userId = req.user?.id;
        if (!userEmail) {
            return res.status(401).json({success: false, message: "Authentication required"});
        }

        const familyQuery = `
            SELECT f.*, t."name" as "templeName", t."code" as "templeCode"
            FROM families f
                     LEFT JOIN temples t ON f."templeId" = t."id"
            WHERE LOWER(COALESCE(f."email", '')) = $1
            LIMIT 1
        `;
        let familyRes = await pool.query(familyQuery, [userEmail]);

        // Auto-provision a families ledger row if a demo/registered family-user has a users row but no families row yet
        if (familyRes.rows.length === 0) {
            const userRes = await pool.query<{
                first_name: string;
                last_name: string;
                name: string;
                email: string;
                phone: string | null;
                nic: string | null;
                address: string | null;
                village: string | null;
                district: string | null;
                postal_code: string | null;
                temple_name: string | null;
                temple_code: string | null;
            }>(
                `SELECT first_name,
                        last_name,
                        name,
                        email,
                        phone,
                        nic,
                        address,
                        village,
                        district,
                        postal_code,
                        temple_name,
                        temple_code
                 FROM public.users
                 WHERE id::text = $1
                    OR LOWER(email) = $2
                 LIMIT 1`,
                [String(userId || ""), userEmail]
            );

            if (userRes.rows.length === 0) {
                return res.status(404).json({success: false, message: "Family profile not found"});
            }

            const u = userRes.rows[0];
            const templeId = await getOrCreateTemple(u.temple_code || "", u.temple_name || "", {
                address: u.address || undefined,
                village: u.village || undefined,
                district: u.district || undefined,
                postalCode: u.postal_code || undefined,
            });
            const firstName = (u.first_name || "Family").trim();
            const lastName = (u.last_name || "Member").trim();
            const fullName = (u.name || `${firstName} ${lastName}`).trim();
            const village = (u.village || "Colombo").trim();
            const ward = village.toLowerCase().replace(/\s+/g, "-");
            const familyCode = `FAM-${randomInt(1000, 10000)}`;
            const familyId = generateSecureId("fam");

            await pool.query(
                `INSERT INTO families ("id", "familyCode", "templeId", "firstName", "lastName", "name", "alias",
                                       "nic", "email", "phone", "address", "village", "district", "postalCode", "ward",
                                       "status", "enrollmentMode", "enrollmentType", "familyQrPass", "createdAt",
                                       "updatedAt")
                 VALUES ($1, $2, $3, $4, $5, $6, $7,
                         $8, $9, $10, $11, $12, $13, $14, $15,
                         'Active', 'Self-Service Portal', 'manual', $16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
                [
                    familyId,
                    familyCode,
                    templeId,
                    firstName,
                    lastName,
                    fullName,
                    `Household of ${fullName}`,
                    u.nic || `NIC-${Date.now()}`,
                    userEmail,
                    u.phone || "0770000000",
                    u.address || "Parish Address",
                    village,
                    u.district || "Colombo",
                    u.postal_code || null,
                    ward,
                    `PASS-${familyCode}-${Date.now().toString().slice(-4)}`,
                ]
            );

            familyRes = await pool.query(familyQuery, [userEmail]);
        }

        const family = familyRes.rows[0];
        delete family.passwordHash;
        const members = await fetchFamilyMembers(family.id);

        res.json({
            success: true,
            data: {...family, members},
        });
    } catch (error) {
        console.error("Error fetching my family:", error);
        res.status(500).json({success: false, message: "Internal server error fetching family profile"});
    }
}

// PUT /api/families/my-family - Update logged-in family-user's own household & members
export async function updateMyFamily(req: AuthedRequest, res: Response) {
    const client = await pool.connect();
    try {
        const userEmail = (req.user?.email || "").trim().toLowerCase();
        if (!userEmail) {
            return res.status(401).json({success: false, message: "Authentication required"});
        }

        const {
            firstName,
            lastName,
            phone,
            address,
            village,
            district,
            postalCode,
            danaTurnNotes,
            members,
        } = req.body;

        if (!firstName?.trim() || !lastName?.trim() || !phone?.trim() || !address?.trim() || !village?.trim() || !district?.trim()) {
            return res.status(400).json({
                success: false,
                message: "First name, last name, phone, address, village, and district are required.",
            });
        }

        const existingRes = await client.query(
            `SELECT *
             FROM families
             WHERE LOWER(COALESCE("email", '')) = $1
             LIMIT 1`,
            [userEmail]
        );
        if (existingRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Family record not found"});
        }

        const current = existingRes.rows[0];
        const familyDbId = current.id;
        const cleanFirst = firstName.trim();
        const cleanLast = lastName.trim();
        const fullName = `${cleanFirst} ${cleanLast}`.trim();
        const cleanVillage = village.trim();
        const derivedWard = cleanVillage.toLowerCase().replace(/\s+/g, "-");

        await client.query("BEGIN");

        await client.query(
            `UPDATE families
             SET "firstName"     = $1,
                 "lastName"      = $2,
                 "name"          = $3,
                 "phone"         = $4,
                 "address"       = $5,
                 "village"       = $6,
                 "district"      = $7,
                 "postalCode"    = $8,
                 "ward"          = $9,
                 "danaTurnNotes" = COALESCE($10, "danaTurnNotes"),
                 "updatedAt"     = CURRENT_TIMESTAMP
             WHERE "id" = $11`,
            [
                cleanFirst,
                cleanLast,
                fullName,
                phone.trim(),
                address.trim(),
                cleanVillage,
                district.trim(),
                postalCode ? postalCode.trim() : null,
                derivedWard,
                danaTurnNotes !== undefined ? (danaTurnNotes ? String(danaTurnNotes).trim() : null) : null,
                familyDbId,
            ]
        );

        if (Array.isArray(members)) {
            await client.query(`DELETE
                                FROM family_members
                                WHERE "familyId" = $1`, [familyDbId]);
            for (const m of members) {
                const memberName = (m?.fullName || m?.name || "").trim();
                if (!memberName) continue;
                const mId = generateSecureId("mem");
                await client.query(
                    `INSERT INTO family_members ("id", "familyId", "fullName", "relationship", "age", "gender",
                                                 "createdAt", "updatedAt")
                     VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
                    [mId, familyDbId, memberName, (m.relationship || m.role || "Dependent").trim(), Number(m.age) || null, m.gender || "Male"]
                );
            }
        }

        await client.query("COMMIT");

        await updatePublicUserAccountByEmail(userEmail, {
            firstName: cleanFirst,
            lastName: cleanLast,
            phone: phone.trim(),
            address: address.trim(),
            village: cleanVillage,
            district: district.trim(),
            postalCode: postalCode ? postalCode.trim() : undefined,
        });

        await logAuditTrail({
            templeId: current.templeId,
            adminName: fullName,
            adminRole: "Family Member",
            targetType: "Family",
            targetName: fullName,
            targetId: current.familyCode,
            action: "Updated",
            reason: "Household details and members updated via My Family portal",
            statusBadge: current.status,
        });

        const refreshed = await pool.query(
            `SELECT f.*, t."name" as "templeName", t."code" as "templeCode"
             FROM families f
                      LEFT JOIN temples t ON f."templeId" = t."id"
             WHERE f."id" = $1
             LIMIT 1`,
            [familyDbId]
        );
        const updatedFamily = refreshed.rows[0];
        delete updatedFamily.passwordHash;
        const updatedMembers = await fetchFamilyMembers(familyDbId);

        res.json({
            success: true,
            message: "Your family profile has been updated.",
            data: {...updatedFamily, members: updatedMembers},
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {
        });
        console.error("Error updating my family:", error);
        res.status(500).json({success: false, message: "Internal server error updating family profile"});
    } finally {
        client.release();
    }
}

// GET /api/families/:id - Get single family with members & transfers
export async function getFamilyById(req: Request, res: Response) {
    try {
        const {id} = req.params;

        const familyRes = await pool.query(
            `SELECT f.*,
                    t."name" as "templeName",
                    t."code" as "templeCode"
             FROM families f
                      LEFT JOIN temples t ON f."templeId" = t."id"
             WHERE f."id" = $1
                OR f."familyCode" = $1
             LIMIT 1`,
            [id]
        );

        if (familyRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Family record not found"});
        }

        const family = familyRes.rows[0];
        delete family.passwordHash;

        // Get members
        const membersRes = await pool.query(
            `SELECT "id", "fullName" as "name", "relationship" as "role", "age", "gender"
             FROM family_members
             WHERE "familyId" = $1
             ORDER BY "createdAt" ASC`,
            [family.id]
        );
        family.members = membersRes.rows;

        // Get transfers
        const transfersRes = await pool.query(
            `SELECT *
             FROM family_transfers
             WHERE "familyId" = $1
             ORDER BY "effectiveDate" DESC`,
            [family.id]
        );
        family.transfers = transfersRes.rows;

        res.json({success: true, data: family});
    } catch (error) {
        console.error("Error fetching family by id:", error);
        res.status(500).json({success: false, message: "Internal server error"});
    }
}

// POST /api/families - Create Dayaka Family (FR-23, FR-31, FR-37, FR-14)
export async function createFamily(req: Request, res: Response) {
    const client = await pool.connect();
    try {
        const {
            templeName,
            templeCode,
            firstName,
            lastName,
            nic,
            email,
            phone,
            address,
            village,
            district,
            postalCode,
            ward,
            password,
            clericalNotes,
            members = [],
            enrollmentType = "manual",
            enrollmentMode = "Admin-Assisted Clergy Registration",
        } = req.body;

        if (!firstName || !lastName || !phone || !address || !village || !district) {
            return res.status(400).json({
                success: false,
                message: "First name, last name, phone, address, village, and district are mandatory.",
            });
        }

        const cleanNic = (nic || "").trim().toUpperCase();
        const cleanPhone = (phone || "").trim();
        const cleanEmail = (email || "").trim().toLowerCase();
        const headFullName = `${firstName.trim()} ${lastName.trim()}`.trim();

        // 🚨 1. INTER-TEMPLE STRICT DUPLICATE NIC BARRIER (FR-37)
        if (cleanNic) {
            const nicClash = await client.query(
                `SELECT f."id", f."familyCode", f."name", t."name" as "templeName"
                 FROM families f
                          LEFT JOIN temples t ON f."templeId" = t."id"
                 WHERE UPPER(f."nic") = $1
                 LIMIT 1`,
                [cleanNic]
            );

            if (nicClash.rows.length > 0) {
                const dup = nicClash.rows[0];
                return res.status(409).json({
                    success: false,
                    duplicate: true,
                    matchType: "NIC",
                    message: `National ID (${cleanNic}) is already registered under "${dup.name}" at "${dup.templeName}". Duplicate accounts across temples are prohibited by FR-37. Please use Temple Transfer instead.`,
                });
            }
        }

        // Resolve Temple dynamically from request payload
        const templeId = await getOrCreateTemple(
            templeCode || "",
            templeName || "",
            {address, village, district, postalCode}
        );

        // Generate Unique Family Code & QR Pass
        const familyCode = `FAM-${randomInt(1000, 10000)}`;
        const familyId = generateSecureId("fam");
        const familyQrPass = `PASS-${familyCode}-${Date.now().toString().slice(-4)}`;

        // Optional password hashing
        let passwordHash: string | null = null;
        if (password && password.length >= 6) {
            const salt = await bcrypt.genSalt(10);
            passwordHash = await bcrypt.hash(password, salt);
        }

        // Ward resolution derived dynamically from village when not explicitly provided
        const determinedWard = (ward || "").trim() || village.trim().toLowerCase().replace(/\s+/g, "-");

        await client.query("BEGIN");

        // Insert family
        const insertFamilyQuery = `
            INSERT INTO families ("id", "familyCode", "templeId", "firstName", "lastName", "name", "alias",
                                  "nic", "email", "phone", "address", "village", "district", "postalCode", "ward",
                                  "passwordHash", "status", "enrollmentMode", "enrollmentType", "familyQrPass",
                                  "clericalNotes", "createdAt", "updatedAt")
            VALUES ($1, $2, $3, $4, $5, $6, $7,
                    $8, $9, $10, $11, $12, $13, $14, $15,
                    $16, 'Active', $17, $18, $19,
                    $20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            RETURNING *
        `;

        const familyResult = await client.query(insertFamilyQuery, [
            familyId,
            familyCode,
            templeId,
            firstName.trim(),
            lastName.trim(),
            headFullName,
            `Household of ${headFullName}`,
            cleanNic || `NIC-${Date.now()}`,
            cleanEmail || null,
            cleanPhone,
            address.trim(),
            village.trim(),
            district.trim(),
            postalCode ? postalCode.trim() : null,
            determinedWard,
            passwordHash,
            enrollmentMode,
            enrollmentType,
            familyQrPass,
            clericalNotes || null,
        ]);

        const createdFamily = familyResult.rows[0];
        delete createdFamily.passwordHash;

        // Insert family members
        const memberRecords: any[] = [];
        if (Array.isArray(members) && members.length > 0) {
            for (const m of members) {
                if (!m.fullName && !m.name) continue;
                const mId = generateSecureId("mem");
                const mName = (m.fullName || m.name || "").trim();
                const mRole = m.relationship || m.role || "Dependent";
                const mAge = Number(m.age) || null;
                const mGender = m.gender || "Male";

                await client.query(
                    `INSERT INTO family_members ("id", "familyId", "fullName", "relationship", "age", "gender",
                                                 "createdAt", "updatedAt")
                     VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
                    [mId, familyId, mName, mRole, mAge, mGender]
                );

                memberRecords.push({id: mId, name: mName, role: mRole, age: mAge, gender: mGender});
            }
        } else {
            // Default head member
            const mId = `mem-${Date.now()}`;
            await client.query(
                `INSERT INTO family_members ("id", "familyId", "fullName", "relationship", "age", "gender", "createdAt",
                                             "updatedAt")
                 VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
                [mId, familyId, headFullName, "Head of Household", 45, "Male"]
            );
            memberRecords.push({id: mId, name: headFullName, role: "Head of Household", age: 45, gender: "Male"});
        }

        await client.query("COMMIT");

        if (cleanEmail && passwordHash) {
            await syncPublicUserAccount({
                role: "family-user",
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                email: cleanEmail,
                phone: cleanPhone,
                passwordHash,
                templeId,
                templeCode: templeCode || null,
                templeName: templeName || null,
                nic: cleanNic.startsWith("NIC-") ? null : cleanNic,
                address: address.trim(),
                village: village.trim(),
                district: district.trim(),
                postalCode: postalCode ? postalCode.trim() : null,
                status: "active",
            });
        }

        createdFamily.members = memberRecords;

        const actor = await resolveAuditActor(
            req,
            enrollmentType === "qr" ? "Self-Service QR Devotee" : "Temple Administrator",
            enrollmentType === "qr" ? "Family Member" : "Temple Admin"
        );

        // Log Audit Trail (FR-14)
        await logAuditTrail({
            templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Family",
            targetName: headFullName,
            targetId: familyCode,
            action: "Created",
            reason: `New Dayaka family enrollment (${village}) - ${memberRecords.length} dependents`,
            statusBadge: "active",
        });

        res.status(201).json({
            success: true,
            message: `Family "${headFullName}" (${familyCode}) registered successfully!`,
            data: createdFamily,
        });
    } catch (error: any) {
        await client.query("ROLLBACK");
        console.error("Error creating family:", error);
        if (error.code === "23505" && error.constraint?.includes("nic")) {
            return res.status(409).json({
                success: false,
                message: "This National ID (NIC) is already registered in the system.",
            });
        }
        res.status(500).json({success: false, message: "Internal server error registering family"});
    } finally {
        client.release();
    }
}

// PUT /api/families/:id - Edit Family (FR-23, FR-31, FR-14)
export async function updateFamily(req: Request, res: Response) {
    const client = await pool.connect();
    try {
        const {id} = req.params;
        const {
            firstName,
            lastName,
            phone,
            email,
            address,
            village,
            district,
            postalCode,
            ward,
            status,
            danaTurnNotes,
            clericalNotes,
            members,
        } = req.body;

        const existingRes = await client.query(
            `SELECT *
             FROM families
             WHERE "id" = $1
                OR "familyCode" = $1
             LIMIT 1`,
            [id]
        );

        if (existingRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Family not found"});
        }

        const current = existingRes.rows[0];
        const familyDbId = current.id;
        const fullName = `${(firstName || current.firstName).trim()} ${(lastName || current.lastName).trim()}`.trim();

        await client.query("BEGIN");

        await client.query(
            `UPDATE families
             SET "firstName"     = COALESCE($1, "firstName"),
                 "lastName"      = COALESCE($2, "lastName"),
                 "name"          = $3,
                 "phone"         = COALESCE($4, "phone"),
                 "email"         = COALESCE($5, "email"),
                 "address"       = COALESCE($6, "address"),
                 "village"       = COALESCE($7, "village"),
                 "district"      = COALESCE($8, "district"),
                 "postalCode"    = COALESCE($9, "postalCode"),
                 "ward"          = COALESCE($10, "ward"),
                 "status"        = COALESCE($11, "status"),
                 "danaTurnNotes" = COALESCE($12, "danaTurnNotes"),
                 "clericalNotes" = COALESCE($13, "clericalNotes"),
                 "updatedAt"     = CURRENT_TIMESTAMP
             WHERE "id" = $14`,
            [
                firstName ? firstName.trim() : null,
                lastName ? lastName.trim() : null,
                fullName,
                phone ? phone.trim() : null,
                email ? email.trim().toLowerCase() : null,
                address ? address.trim() : null,
                village ? village.trim() : null,
                district ? district.trim() : null,
                postalCode ? postalCode.trim() : null,
                ward || null,
                status || null,
                danaTurnNotes || null,
                clericalNotes || null,
                familyDbId,
            ]
        );

        // If members array provided, update them
        if (Array.isArray(members)) {
            await client.query(`DELETE
                                FROM family_members
                                WHERE "familyId" = $1`, [familyDbId]);
            for (const m of members) {
                if (!m.fullName && !m.name) continue;
                const mId = generateSecureId("mem");
                await client.query(
                    `INSERT INTO family_members ("id", "familyId", "fullName", "relationship", "age", "gender",
                                                 "createdAt", "updatedAt")
                     VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
                    [mId, familyDbId, (m.fullName || m.name).trim(), m.relationship || m.role || "Dependent", Number(m.age) || null, m.gender || "Male"]
                );
            }
        }

        await client.query("COMMIT");

        await updatePublicUserAccountByEmail(current.email, {
            firstName: firstName ? firstName.trim() : undefined,
            lastName: lastName ? lastName.trim() : undefined,
            email: email ? email.trim().toLowerCase() : undefined,
            phone: phone ? phone.trim() : undefined,
            address: address ? address.trim() : undefined,
            village: village ? village.trim() : undefined,
            district: district ? district.trim() : undefined,
            postalCode: postalCode ? postalCode.trim() : undefined,
            status: status ? (status === "Active" ? "active" : "suspended") : undefined,
        });

        const actor = await resolveAuditActor(req);

        // Audit log
        await logAuditTrail({
            templeId: current.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Family",
            targetName: fullName,
            targetId: current.familyCode,
            action: "Updated",
            reason: `Household profile & parish records updated`,
            statusBadge: status || current.status,
        });

        res.json({
            success: true,
            message: `Family "${fullName}" updated successfully!`,
        });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Error updating family:", error);
        res.status(500).json({success: false, message: "Internal server error updating family"});
    } finally {
        client.release();
    }
}

// PATCH /api/families/:id/status - Deactivate / Reactivate Family (FR-16, FR-14)
export async function updateFamilyStatus(req: Request, res: Response) {
    try {
        const {id} = req.params;
        const {status, deactivateReason, deactivateNotes} = req.body;

        if (!["Active", "Deactivated", "Transferred"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Status must be Active, Deactivated, or Transferred."
            });
        }

        const checkRes = await pool.query(
            `SELECT *
             FROM families
             WHERE "id" = $1
                OR "familyCode" = $1
             LIMIT 1`,
            [id]
        );

        if (checkRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Family not found"});
        }

        const family = checkRes.rows[0];
        const isDeactivating = status === "Deactivated";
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

        await pool.query(
            `UPDATE families
             SET "status"           = $1,
                 "deactivateReason" = $2,
                 "deactivateNotes"  = $3,
                 "updatedAt"        = CURRENT_TIMESTAMP
             WHERE "id" = $4`,
            [status, isDeactivating ? deactivateReason.trim() : null, isDeactivating ? deactivateNotes.trim() : null, family.id]
        );

        await updatePublicUserAccountStatus(family.email, status === "Active");

        const actor = await resolveAuditActor(req);

        // Audit log
        await logAuditTrail({
            templeId: family.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Family",
            targetName: family.name,
            targetId: family.familyCode,
            action: isDeactivating ? "Deactivated" : "Reactivated",
            reason: isDeactivating ? deactivateReason : "Re-enrolled into parish records",
            statusBadge: status.toLowerCase(),
        });

        res.json({
            success: true,
            message: `Family "${family.name}" status changed to ${status}.`,
        });
    } catch (error) {
        console.error("Error updating family status:", error);
        res.status(500).json({success: false, message: "Internal server error updating status"});
    }
}

// POST /api/families/:id/transfer - Inter-Temple Family Transfer (FR-35, FR-36, FR-16)
export async function transferFamily(req: AuthedRequest, res: Response) {
    try {
        const {id} = req.params;
        const {
            destinationDistrict,
            destinationTemple,
            destinationTempleCode,
            transferReason = "Permanent Residence Relocation",
            effectiveDate = new Date().toISOString(),
            authorizedBy = "Ven. Dhammarakkhitha Nayaka Thero",
            clergyRemarks = "",
            issueCertificate = true,
            transferDanaHistory = true,
            notifyReceivingTemple = true,
            certificateNumber: clientCertificateNumber,
        } = req.body;

        const checkRes = await pool.query(
            `SELECT *
             FROM families
             WHERE "id" = $1
                OR "familyCode" = $1
             LIMIT 1`,
            [id]
        );

        if (checkRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Family not found"});
        }

        const family = checkRes.rows[0];

        /*
         * An administrator-side transfer moves somebody else's family, so it needs a right over the
         * temple the family is leaving: the Temple Admin, or a Co-Administrator granted the "families"
         * module. This endpoint used to be reachable with no token at all.
         */
        await assertTempleModule(req.user, family.templeId, "families", "full");

        const transferId = generateSecureId("trf");
        const certificateNumber =
            typeof clientCertificateNumber === "string" && clientCertificateNumber.trim()
                ? clientCertificateNumber.trim()
                : `TRF-CERT-${new Date().getFullYear()}-${randomInt(1000, 10000)}`;

        // Resolve destinationTempleId if destination temple already exists in public.temples
        let destinationTempleId: string | null = null;
        const cleanDestCode = (destinationTempleCode || "").trim();
        const cleanDestName = (destinationTemple || "").trim();
        if (cleanDestCode || cleanDestName) {
            const destRes = await pool.query(
                `SELECT "id"
                 FROM temples
                 WHERE (LOWER("code") = LOWER($1) AND $1 <> '')
                    OR (LOWER("name") = LOWER($2) AND $2 <> '')
                 LIMIT 1`,
                [cleanDestCode, cleanDestName]
            );
            if (destRes.rows.length > 0) {
                destinationTempleId = destRes.rows[0].id;
            }
        }

        // Insert Transfer Record with 'Pending' status so receiving temple can review & accept
        await pool.query(
            `INSERT INTO family_transfers ("id", "familyId", "sourceTempleId", "destinationTempleId",
                                           "destinationTemple", "destinationTempleCode",
                                           "destinationDistrict", "transferReason", "effectiveDate", "authorizedBy",
                                           "clergyRemarks",
                                           "issueCertificate", "transferDanaHistory", "notifyReceivingTemple",
                                           "certificateNumber", "status",
                                           "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'Pending', CURRENT_TIMESTAMP,
                     CURRENT_TIMESTAMP)`,
            [
                transferId,
                family.id,
                family.templeId,
                destinationTempleId,
                destinationTemple,
                cleanDestCode || null,
                destinationDistrict,
                transferReason,
                effectiveDate,
                authorizedBy,
                clergyRemarks,
                issueCertificate,
                transferDanaHistory,
                notifyReceivingTemple,
                certificateNumber,
            ]
        );

        // CRITICAL FR-16 & FR-36: Relocation MUST NOT auto-deactivate the family account!
        // We update certificateNumber and clerical notes, status updated to 'Transferred'
        await pool.query(
            `UPDATE families
             SET "status"            = 'Transferred',
                 "certificateNumber" = $1,
                 "clericalNotes"     = CONCAT(COALESCE("clericalNotes", ''), ' [Transferred to ', $2::text, ' on ',
                                              CURRENT_DATE::text, ']'),
                 "updatedAt"         = CURRENT_TIMESTAMP
             WHERE "id" = $3`,
            [certificateNumber, destinationTemple, family.id]
        );

        const actor = await resolveAuditActor(req);

        // Audit log (FR-14)
        await logAuditTrail({
            templeId: family.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Transfer",
            targetName: family.name,
            targetId: family.familyCode,
            action: "Transferred",
            reason: `Parish clearance issued to ${destinationTemple} (${destinationDistrict}) - Cert #${certificateNumber}`,
            statusBadge: "transferred",
        });

        res.json({
            success: true,
            message: `Transfer certificate #${certificateNumber} issued. Family transferred successfully!`,
            certificateNumber,
            transferId,
        });
    } catch (error) {
        console.error("Error processing family transfer:", error);
        res.status(500).json({success: false, message: "Internal server error transferring family"});
    }
}

/**
 * The temples this account may act for, as ids and codes. `null` means every temple - the platform
 * role's oversight.
 *
 * The incoming-transfer queue used to be readable by anybody who could spell a temple code, and the
 * accept/reject endpoints were not authenticated at all: a stranger could enrol another temple's
 * family. The queue is scoped to the caller's own temples here, and every write is checked against
 * the "families" module of the template the transfer is addressed to (see assertTempleModule).
 */
async function callerTempleScope(
    req: AuthedRequest
): Promise<{ ids: string[]; codes: string[] } | null> {
    if (req.user?.role === "super-admin") return null;

    const email = (req.user?.email ?? "").trim().toLowerCase();
    if (!email) {
        throw new Error("Authentication required");
    }

    const {rows} = await pool.query<{ id: string; code: string | null; status: string }>(
        `SELECT t."id", t."code", c."status"
         FROM temples t
                  JOIN (SELECT "templeId", 'Active'::text AS "status"
                        FROM temple_owners
                        WHERE LOWER("email") = $1
                        UNION ALL
                        SELECT "templeId", "status"
                        FROM temple_co_admins
                        WHERE LOWER("email") = $1) c ON c."templeId" = t."id"`,
        [email]
    );

    return {
        ids: rows.map((row) => row.id),
        codes: rows.map((row) => row.code ?? "").filter(Boolean),
    };
}

/**
 * GET /api/families/incoming-transfers - the pending queue addressed to the caller's own temples.
 *
 * A temple identifier in the query is a *filter*, never the authorization: whatever the caller asks
 * for is intersected with the temples they actually administer.
 */
export async function getIncomingTransfers(req: AuthedRequest, res: Response) {
    try {
        const {templeCode, templeName, templeId} = req.query;

        const cleanCode = typeof templeCode === "string" ? templeCode.trim() : "";
        const cleanName = typeof templeName === "string" ? templeName.trim() : "";
        const cleanId = typeof templeId === "string" ? templeId.trim() : "";

        const scope = await callerTempleScope(req);

        if (!cleanCode && !cleanName && !cleanId && !scope) {
            return res.json({success: true, count: 0, data: []});
        }

        const params: unknown[] = [];
        const matchConditions: string[] = [];

        if (cleanId) {
            params.push(cleanId);
            const p = `$${params.length}`;
            matchConditions.push(`ft."destinationTempleId" = ${p}`);
        }
        if (cleanCode) {
            params.push(cleanCode);
            const p = `$${params.length}`;
            matchConditions.push(
                `LOWER(COALESCE(ft."destinationTempleCode", '')) = LOWER(${p}) OR LOWER(COALESCE(dt."code", '')) = LOWER(${p})`
            );
        }
        if (cleanName) {
            params.push(cleanName);
            const p = `$${params.length}`;
            matchConditions.push(
                `LOWER(ft."destinationTemple") = LOWER(${p}) OR LOWER(COALESCE(dt."name", '')) = LOWER(${p})`
            );
        }

        /* A temple account sees only what is addressed to a temple it administers. */
        if (scope) {
            if (scope.ids.length === 0) {
                return res.json({success: true, count: 0, data: []});
            }
            params.push(scope.ids);
            const byId = `$${params.length}::text[]`;
            if (scope.codes.length > 0) {
                params.push(scope.codes);
                const byCode = `$${params.length}::text[]`;
                matchConditions.push(
                    `(ft."destinationTempleId" = ANY(${byId}) OR LOWER(COALESCE(ft."destinationTempleCode", '')) = ANY(${byCode}))`
                );
            } else {
                matchConditions.push(`ft."destinationTempleId" = ANY(${byId})`);
            }
        }

        if (matchConditions.length === 0) {
            return res.json({success: true, count: 0, data: []});
        }

        const queryText = `
            SELECT ft."id",
                   ft."familyId",
                   ft."certificateNumber",
                   ft."transferReason",
                   ft."authorizedBy",
                   ft."effectiveDate",
                   ft."destinationDistrict",
                   ft."destinationTemple",
                   ft."destinationTempleCode",
                   ft."clergyRemarks",
                   ft."status" as "transferStatus",
                   f."firstName",
                   f."lastName",
                   f."name",
                   f."nic",
                   f."email",
                   f."phone",
                   f."address" as "newAddress",
                   f."village" as "newVillage",
                   f."postalCode",
                   f."ward",
                   f."danaTurnNotes",
                   st."name"   as "originTempleName",
                   st."code"   as "originTempleCode",
                   COALESCE(
                                   json_agg(
                                   json_build_object(
                                           'id', fm."id",
                                           'name', fm."fullName",
                                           'role', fm."relationship",
                                           'age', fm."age",
                                           'gender', fm."gender"
                                   )
                                           ) FILTER (WHERE fm."id" IS NOT NULL),
                                   '[]'
                   )           as members
            FROM family_transfers ft
                     INNER JOIN families f ON f."id" = ft."familyId"
                     LEFT JOIN temples st ON st."id" = ft."sourceTempleId"
                     LEFT JOIN temples dt ON dt."id" = ft."destinationTempleId"
                     LEFT JOIN family_members fm ON fm."familyId" = f."id"
            WHERE LOWER(ft."status") = 'pending'
              AND (${matchConditions.join(" OR ")})
            GROUP BY ft."id", f."id", st."id", dt."id"
            ORDER BY ft."createdAt" DESC
        `;

        const result = await pool.query(queryText, params);

        const mapped = result.rows.map((row) => ({
            id: row.id,
            familyId: row.familyId,
            name: row.name,
            firstName: row.firstName,
            lastName: row.lastName,
            nic: row.nic,
            email: row.email || "",
            phone: row.phone,
            originTempleName: row.originTempleName || "Affiliated Parish Temple",
            originTempleCode: row.originTempleCode || "TPL-ORIGIN",
            dispatchedBy: row.authorizedBy,
            dispatchedDate: row.effectiveDate
                ? new Date(row.effectiveDate).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric"
                })
                : "",
            certificateNumber: row.certificateNumber || "",
            transferReason: row.transferReason,
            clergyRemarks: row.clergyRemarks || "",
            newAddress: row.newAddress,
            newVillage: row.newVillage,
            destinationTemple: row.destinationTemple || "",
            destinationTempleCode: row.destinationTempleCode || "",
            district: row.destinationDistrict || "Colombo",
            postalCode: row.postalCode || "",
            ward: row.ward || "",
            danaSeniority: row.danaTurnNotes || "Active Parish Transfer",
            members: row.members || [],
        }));

        res.json({
            success: true,
            count: mapped.length,
            data: mapped,
        });
    } catch (error) {
        if (error instanceof ApiError) throw error;
        console.error("Error fetching incoming transfers:", error);
        res.status(500).json({success: false, message: "Internal server error fetching incoming transfers"});
    }
}

/**
 * The receiving temple is the one that decides - and only the people who administer it.
 *
 * Accepting a transfer enrolls a family into the destination temple, so the caller has to hold that
 * temple's "families" module at full level (or own the temple). A transfer whose destination is not
 * a registered temple yet is left to the platform role: enrolling somebody into a temple that does
 * not exist is a registration decision, not a temple decision.
 */
async function assertManagesDestination(
    req: AuthedRequest,
    transfer: { destinationTempleId?: string | null; destinationTempleCode?: string | null }
): Promise<void> {
    if (req.user?.role === "super-admin") return;

    let templeId = transfer.destinationTempleId ?? null;

    if (!templeId && transfer.destinationTempleCode) {
        const {rows} = await pool.query<{ id: string }>(
            `SELECT "id"
             FROM temples
             WHERE LOWER(BTRIM("code")) = LOWER($1)
             LIMIT 1`,
            [transfer.destinationTempleCode]
        );
        templeId = rows[0]?.id ?? null;
    }

    if (!templeId) {
        throw new ApiError(409, "The destination temple on this transfer is not a registered temple yet.", {
            code: "DESTINATION_NOT_REGISTERED",
        });
    }

    await assertTempleModule(req.user, templeId, "families", "full");
}

// POST /api/families/incoming-transfers/:transferId/accept - Accept & enroll transferred family into receiving temple
export async function acceptIncomingTransfer(req: AuthedRequest, res: Response) {
    const client = await pool.connect();
    try {
        const {transferId} = req.params;
        const {
            assignedFamilyId,
            assignedWard = "",
            assignedVillage = "",
            destinationTempleCode,
            destinationTempleName,
            clergyEndorsement,
            acceptanceNotes,
        } = req.body || {};

        await client.query("BEGIN");

        const trRes = await client.query(
            `SELECT ft.*,
                    f."id" as         "famPk",
                    f."familyCode" as "oldFamilyCode",
                    f."name" as       "famName",
                    f."village"    as "famVillage",
                    f."ward"       as "famWard",
                    st."name"      as "originTempleName"
             FROM family_transfers ft
                      INNER JOIN families f ON f."id" = ft."familyId"
                      LEFT JOIN temples st ON st."id" = ft."sourceTempleId"
             WHERE ft."id" = $1
               AND LOWER(ft."status") = 'pending'
             LIMIT 1`,
            [transferId]
        );

        if (trRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({success: false, message: "Pending incoming transfer not found."});
        }

        const tr = trRes.rows[0];

        /* Who is asking? The receiving temple's own administrator, or the platform role. */
        await assertManagesDestination(req, tr);

        const destTempleId =
            tr.destinationTempleId ||
            (await getOrCreateTemple(
                destinationTempleCode || tr.destinationTempleCode || "",
                destinationTempleName || tr.destinationTemple || "",
                {district: tr.destinationDistrict}
            ));

        // Ensure assigned familyCode does not collide with another family record
        let finalFamilyCode = (assignedFamilyId || "").trim() || `FAM-${randomInt(1000, 10000)}`;
        const codeCheck = await client.query(
            `SELECT "id"
             FROM families
             WHERE "familyCode" = $1
               AND "id" <> $2
             LIMIT 1`,
            [finalFamilyCode, tr.famPk]
        );
        if (codeCheck.rows.length > 0) {
            finalFamilyCode = `FAM-${randomInt(1000, 10000)}`;
        }

        const originShort = (tr.originTempleName || "Affiliated Temple").split("-")[0].trim();
        const enrollmentMode = `Transferred from ${originShort}`;
        const noteSuffix = acceptanceNotes ? ` [Accepted at ${destinationTempleName || tr.destinationTemple}: ${acceptanceNotes}]` : "";
        const finalVillage = (assignedVillage || "").trim() || tr.famVillage || "";
        const finalWard = (assignedWard || "").trim() || (finalVillage ? finalVillage.toLowerCase().replace(/\s+/g, "-") : tr.famWard || "");

        const updatedFamilyRes = await client.query(
            `UPDATE families
             SET "templeId"          = $1,
                 "familyCode"        = $2,
                 "status"            = 'Active',
                 "ward"              = COALESCE(NULLIF($3, ''), "ward"),
                 "village"           = COALESCE(NULLIF($4, ''), "village"),
                 "district"          = COALESCE(NULLIF($5, ''), "district"),
                 "enrollmentType"    = 'transfer',
                 "enrollmentMode"    = $6,
                 "certificateNumber" = COALESCE($7, "certificateNumber"),
                 "clericalNotes"     = CONCAT(COALESCE("clericalNotes", ''), $8::text),
                 "updatedAt"         = CURRENT_TIMESTAMP
             WHERE "id" = $9
             RETURNING *`,
            [
                destTempleId,
                finalFamilyCode,
                finalWard,
                finalVillage,
                tr.destinationDistrict || "",
                enrollmentMode,
                tr.certificateNumber,
                noteSuffix,
                tr.famPk,
            ]
        );

        await client.query(
            `UPDATE family_transfers
             SET "status" = 'Accepted',
                 "destinationTempleId" = $1,
                 "updatedAt" = CURRENT_TIMESTAMP
             WHERE "id" = $2`,
            [destTempleId, tr.id]
        );

        await client.query("COMMIT");

        const updatedFamily = updatedFamilyRes.rows[0];
        delete updatedFamily.passwordHash;

        await updatePublicUserAccountByEmail(updatedFamily.email, {
            templeId: destTempleId,
            templeName: destinationTempleName || tr.destinationTemple,
            templeCode: destinationTempleCode || tr.destinationTempleCode,
            village: finalVillage || updatedFamily.village,
            district: tr.destinationDistrict || undefined,
            status: "active",
        });

        const membersRes = await pool.query(
            `SELECT "id", "fullName" as "name", "relationship" as "role", "age", "gender"
             FROM family_members
             WHERE "familyId" = $1
             ORDER BY "createdAt" ASC`,
            [tr.famPk]
        );

        const templeInfoRes = await pool.query(
            `SELECT "name", "code"
             FROM temples
             WHERE "id" = $1
             LIMIT 1`,
            [destTempleId]
        );

        const actor = await resolveAuditActor(req);

        await logAuditTrail({
            templeId: destTempleId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Family",
            targetName: tr.famName,
            targetId: finalFamilyCode,
            action: "Transferred",
            reason: `Accepted incoming transfer from ${originShort} (Cert #${tr.certificateNumber || "N/A"}) - Endorsed by ${clergyEndorsement || actor.adminName}`,
            statusBadge: "active",
        });

        res.json({
            success: true,
            message: `Family "${tr.famName}" accepted and enrolled as ${finalFamilyCode}.`,
            data: {
                ...updatedFamily,
                templeName: templeInfoRes.rows[0]?.name || destinationTempleName || tr.destinationTemple,
                templeCode: templeInfoRes.rows[0]?.code || destinationTempleCode || tr.destinationTempleCode,
                members: membersRes.rows,
            },
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {
        });
        if (error instanceof ApiError) throw error;
        console.error("Error accepting incoming transfer:", error);
        res.status(500).json({success: false, message: "Internal server error accepting incoming transfer"});
    } finally {
        client.release();
    }
}

// POST /api/families/incoming-transfers/:transferId/reject - Decline/return incoming transfer request
export async function rejectIncomingTransfer(req: AuthedRequest, res: Response) {
    const client = await pool.connect();
    try {
        const {transferId} = req.params;

        await client.query("BEGIN");

        const trRes = await client.query(
            `SELECT ft.*, f."id" as "famPk", f."familyCode", f."name" as "famName"
             FROM family_transfers ft
                      INNER JOIN families f ON f."id" = ft."familyId"
             WHERE ft."id" = $1
               AND LOWER(ft."status") = 'pending'
             LIMIT 1`,
            [transferId]
        );

        if (trRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({success: false, message: "Pending incoming transfer not found."});
        }

        const tr = trRes.rows[0];

        await assertManagesDestination(req, tr);

        await client.query(
            `UPDATE family_transfers
             SET "status" = 'Rejected',
                 "updatedAt" = CURRENT_TIMESTAMP
             WHERE "id" = $1`,
            [tr.id]
        );

        await client.query(
            `UPDATE families
             SET "status"        = 'Active',
                 "clericalNotes" = CONCAT(COALESCE("clericalNotes", ''),
                                          ' [Incoming transfer declined by receiving temple on ', CURRENT_DATE::text,
                                          ']'),
                 "updatedAt"     = CURRENT_TIMESTAMP
             WHERE "id" = $1`,
            [tr.famPk]
        );

        await client.query("COMMIT");

        const actor = await resolveAuditActor(req);

        await logAuditTrail({
            templeId: tr.sourceTempleId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Transfer",
            targetName: tr.famName,
            targetId: tr.familyCode,
            action: "Updated",
            reason: `Incoming transfer returned by ${tr.destinationTemple}`,
            statusBadge: "active",
        });

        res.json({
            success: true,
            message: `Transfer request for "${tr.famName}" was returned to the origin temple.`,
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {
        });
        if (error instanceof ApiError) throw error;
        console.error("Error rejecting incoming transfer:", error);
        res.status(500).json({success: false, message: "Internal server error declining incoming transfer"});
    } finally {
        client.release();
    }
}

// DELETE /api/families/:id - Delete Family (FR-14)
export async function deleteFamily(req: Request, res: Response) {
    try {
        const {id} = req.params;

        const checkRes = await pool.query(
            `SELECT *
             FROM families
             WHERE "id" = $1
                OR "familyCode" = $1
             LIMIT 1`,
            [id]
        );

        if (checkRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Family not found"});
        }

        const family = checkRes.rows[0];

        // Cascade delete handles members and transfers
        await pool.query(`DELETE
                          FROM families
                          WHERE "id" = $1`, [family.id]);
        const actor = await resolveAuditActor(req);

        // Audit log
        await logAuditTrail({
            templeId: family.templeId,
            adminName: actor.adminName,
            adminRole: actor.adminRole,
            targetType: "Family",
            targetName: family.name,
            targetId: family.familyCode,
            action: "Deleted",
            reason: "Family removed from active temple parish registry",
            statusBadge: "deactivated",
        });

        res.json({
            success: true,
            message: `Family "${family.name}" (${family.familyCode}) has been deleted.`,
        });
    } catch (error) {
        console.error("Error deleting family:", error);
        res.status(500).json({success: false, message: "Internal server error deleting family"});
    }
}

// GET /api/families/temple-qr/:code - Get Temple Onboarding QR data (FR-33, FR-34)
export async function getTempleQr(req: Request, res: Response) {
    try {
        const {code} = req.params;
        const templeRes = await pool.query(
            `SELECT "id", "code", "name", "address", "village", "district", "qrCodeUrl"
             FROM temples
             WHERE LOWER("code") = LOWER($1)
             LIMIT 1`,
            [code]
        );

        if (templeRes.rows.length === 0) {
            return res.status(404).json({success: false, message: "Temple code not found"});
        }

        const temple = templeRes.rows[0];
        const directUrl = temple.qrCodeUrl || `temple.lk/join/${temple.code}`;

        res.json({
            success: true,
            templeCode: temple.code,
            templeName: temple.name,
            qrUrl: directUrl,
            flyerTitle: `${temple.name} - Official Devotee Registration Pass`,
        });
    } catch (error) {
        console.error("Error getting temple QR:", error);
        res.status(500).json({success: false, message: "Internal server error"});
    }
}


/* ---------------------------------------------------------------------------
 * Self-service temple transfer (BRULE-13, BRULE-27, AC-17.13.5-13)
 *
 * The proposal's transfer requirements are read as follows (see utils/familyTransfer.ts): the
 * "controlled workflow" §10.2.16 asks for *is* validation-then-record, because BRULE-13 and
 * AC-17.13.6 forbid an approval step - the Super Administrator, the Temple Admin and the
 * Co-Administrator "must not be required to approve a family user's self-service temple transfer".
 *
 * So the family's screen talks to these two endpoints, the server decides, and the change is written
 * to `families`, `users` and `family_transfers` and recorded in the audit log in one transaction.
 * Nothing about it lives in the browser any more.
 * ------------------------------------------------------------------------- */

/** GET /api/families/my-family/transfers - this family's own move history, newest first. */
export async function listMyTransfers(req: AuthedRequest, res: Response) {
    const email = (req.user?.email ?? "").trim();
    if (!email) {
        return res.status(401).json({success: false, message: "Authentication required"});
    }

    const transfers = await listFamilyTransfers(email);
    res.json({success: true, count: transfers.length, transfers});
}

/**
 * POST /api/families/my-family/transfer - moves the signed-in family to another temple.
 *
 * Body: { destinationTempleId | destinationTempleCode | destinationTempleName, reason? }
 *
 * Refusals are ordinary answers, not 500s: an unknown destination is 404, a temple that is not
 * Active (or is the family's current one) is 409 with the reason spelled out, and the family's
 * association is left exactly as it was (AC-17.13.12).
 */
export async function transferMyFamily(req: AuthedRequest, res: Response) {
    const email = (req.user?.email ?? "").trim();
    if (!email) {
        return res.status(401).json({success: false, message: "Authentication required"});
    }

    /*
     * A temple account may be recorded as a family by the assisted-registration flow, but moving a
     * temple's own staff between temples is not what this endpoint is for. The platform role is
     * excluded for the same reason plus §14.3: it oversees registration, it does not hold a family's
     * temple association.
     */
    if (req.user?.role === "super-admin" || req.user?.role === "temple-admin") {
        return res.status(403).json({
            success: false,
            message: "Only a family account can change its own registered temple.",
            code: "NOT_A_FAMILY_ACCOUNT",
        });
    }

    const result = await transferFamilySelfService(req, email, req.body ?? {});
    res.json({success: true, ...result});
}
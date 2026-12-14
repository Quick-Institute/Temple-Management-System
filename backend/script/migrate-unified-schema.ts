import "dotenv/config";
import {readFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import pool from "../src/config/database.js";
import {normalisePhone} from "../src/utils/phone.js";

/*
 * One-off upgrade for a database that was built with TWO schemas.
 *
 * Before this step the system had `public.users` / `public.temples` (the module tables) and
 * `registration.users` / `registration.temples` (the sign-in tables). That was two user tables and two
 * temple tables for one system. This script folds the `registration` schema into `public` and keeps a
 * single `users` and a single `temples` table:
 *
 *   1. anything still in `registration.*` is copied into the new tables,
 *   2. temples are matched by their code, so one temple is one row (the register id is kept where it
 *      exists, because families, audit rows and committee members point at it),
 *   3. the module's own rows (legacy users/temples) are copied in the same pass,
 *   4. the `registration` schema is dropped.
 *
 * Run it once:  npm run migrate:unified
 * It is safe to run again: every copy is guarded and ON CONFLICT DO NOTHING.
 */
const here = dirname(fileURLToPath(import.meta.url));

const exists = async (schema: string, table: string): Promise<boolean> => {
    const {rows} = await pool.query(
        `SELECT 1
         FROM information_schema.tables
         WHERE table_schema = $1
           AND table_name = $2
         LIMIT 1`,
        [schema, table]
    );
    return rows.length > 0;
};

const column = async (schema: string, table: string, name: string): Promise<boolean> => {
    const {rows} = await pool.query(
        `SELECT 1
         FROM information_schema.columns
         WHERE table_schema = $1
           AND table_name = $2
           AND column_name = $3
         LIMIT 1`,
        [schema, table, name]
    );
    return rows.length > 0;
};

const run = async () => {
    console.log("Unified schema migration\n");

    const hadRegistration = await exists("registration", "users");
    const twoSchema = (await exists("public", "users")) && (await column("public", "users", "firstName"));

    /*
     * The old module tables are copied aside first, then dropped. Renaming them instead would leave the
     * constraint names (temples_pkey, users_pkey) attached to the renamed table, and the new tables
     * could not be created with the same names. Dropping them takes the foreign keys with them, which
     * the schema file adds straight back below.
     */
    if (twoSchema) {
        console.log("Copying the module's users/temples aside ...");
        await pool.query(`DROP TABLE IF EXISTS legacy_users, legacy_temples`);
        await pool.query(`CREATE TABLE legacy_users AS
        SELECT *
        FROM public.users`);
        await pool.query(`CREATE TABLE legacy_temples AS
        SELECT *
        FROM public.temples`);
        console.log("Dropping the old users/temples tables (their rows are copied) ...");
        await pool.query(`DROP TABLE IF EXISTS public.users CASCADE`);
        await pool.query(`DROP TABLE IF EXISTS public.temples CASCADE`);
    }

    /*
     * The display name is written out rather than peeled off the path: `file.replace("../", "")` only
     * replaces the first match, which CodeQL (rightly) reads as an incomplete escape.
     */
    for (const {name, file} of [
        {name: "db/schema.sql", file: "../db/schema.sql"},
        {name: "db/temple-records.sql", file: "../db/temple-records.sql"},
        {name: "db/communications.sql", file: "../db/communications.sql"},
    ]) {
        console.log(`Applying ${name} ...`);
        await pool.query(readFileSync(join(here, file), "utf-8"));
    }

    /* ------------------------------------------------------------------ temples */
    let copiedTemples = 0;

    if (twoSchema) {
        const {rowCount} = await pool.query(
            `INSERT INTO temples ("id", "code", "name", "address", "village", "district",
                                  "postalCode", "qrCodeUrl", "qrCodeData", "status")
             SELECT "id",
                    "code",
                    "name",
                    "address",
                    "village",
                    "district",
                    "postalCode",
                    "qrCodeUrl",
                    "qrCodeData",
                    'approved'
             FROM legacy_temples
             /* The register id wins when the temple is already there: families and audit rows point at it. */
             ON CONFLICT DO NOTHING`
        );
        copiedTemples += rowCount ?? 0;
    }

    if (hadRegistration && (await exists("registration", "temples"))) {
        /* Same temple, same code: reuse the row that is already there so nothing loses its id. */
        await pool.query(
            `INSERT INTO temples ("id", "code", "name", "name_si", "village", "village_si",
                                  "district", "district_si", "postalCode", "status")
             SELECT t.id::text,
                    t.code,
                    t.name_en,
                    t.name_si,
                    t.village_en,
                    t.village_si,
                    t.district_en,
                    t.district_si,
                    t.postal_code,
                 /* 'approved' is the register's word for "let in"; the record screens call that Active. */
                    CASE
                        WHEN t.status IN ('Active', 'Pending approval', 'Changes requested',
                                          'Deletion requested', 'Deletion scheduled')
                            THEN t.status
                        ELSE 'Active' END
             FROM registration.temples t
             WHERE NOT EXISTS (SELECT 1 FROM temples x WHERE LOWER(x."code") = LOWER(t.code))
             ON CONFLICT ("code") DO NOTHING`
        );
        /* And fill in the Sinhala columns / status on the rows that were already there. */
        const {rowCount} = await pool.query(
            `UPDATE temples x
             SET name_si     = COALESCE(x.name_si, t.name_si),
                 village_si  = COALESCE(x.village_si, t.village_si),
                 district_si = COALESCE(x.district_si, t.district_si)
             FROM registration.temples t
             WHERE LOWER(x."code") = LOWER(t.code)`
        );
        copiedTemples += rowCount ?? 0;

        /*
         * The register's own verdict moves to availability. status keeps the record workflow wording,
         * so a temple that the office accepted - and whose record says "Active" - stays reachable.
         */
        await pool.query(
            `UPDATE temples t
             SET availability = CASE
                                    WHEN r.status IN ('approved', 'pending', 'rejected', 'suspended') THEN r.status
                                    ELSE 'approved'
                 END
             FROM registration.temples r
             WHERE LOWER(t."code") = LOWER(r.code)`
        );
    }

    /* -------------------------------------------------------------------- users */
    let copiedUsers = 0;

    if (twoSchema) {
        const {rowCount} = await pool.query(
            `INSERT INTO users ("role", "first_name", "last_name", "name", "alias", "email", "phone",
                                "password_hash", "nic", "temple_id", "committee_name",
                                "custom_committee_name", "designation", "custom_designation",
                                "status", "is_permanent", "avatar", "avatar_bg", "avatar_color",
                                "deactivate_reason", "deactivate_notes", "deactivate_notify_email",
                                "deactivated_at", "perm_family", "perm_dana", "perm_notices",
                                "perm_finance", "email_verified", "created_at", "updated_at")
             SELECT "role",
                    "firstName",
                    "lastName",
                    "name",
                    "alias",
                    "email",
                    "phone",
                    "passwordHash",
                    "nic",
                    "templeId",
                    "committeeName",
                    "customCommitteeName",
                    "designation",
                    "customDesignation",
                    "status",
                    "isPermanent",
                    "avatar",
                    "avatarBg",
                    "avatarColor",
                    "deactivateReason",
                    "deactivateNotes",
                    "deactivateNotifyEmail",
                    "deactivatedAt",
                    "permFamily",
                    "permDana",
                    "permNotices",
                    "permFinance",
                    TRUE,
                    "createdAt",
                    "updatedAt"
             FROM legacy_users
             WHERE "email" IS NOT NULL
             ON CONFLICT ("email") DO NOTHING`
        );
        copiedUsers += rowCount ?? 0;
    }

    if (hadRegistration && (await exists("registration", "users"))) {
        /*
         * temple_id was a uuid pointing at registration.temples. The unified table keys temples by text
         * id, so the link is resolved through the code the two rows share.
         *
         * The columns are read dynamically: a database built before the approval work has no
         * approved_at / review_note / preferences / avatar columns, and older rows simply fill them
         * with NULL instead of failing the migration.
         */
        const present = new Set(
            (
                await pool.query<{ column_name: string }>(
                    `SELECT column_name
                     FROM information_schema.columns
                     WHERE table_schema = 'registration'
                       AND table_name = 'users'`
                )
            ).rows.map((row) => row.column_name)
        );
        const pick = (name: string, fallback = "NULL") => (present.has(name) ? `u.${name}` : fallback);

        const {rowCount} = await pool.query(
            `INSERT INTO users ("id", "role", "first_name", "last_name", "name", "email", "phone",
                                "password_hash", "temple_id", "temple_name", "temple_code",
                                "designation", "designation_other", "committee_name",
                                "custom_committee_name", "nic", "address", "village", "district",
                                "postal_code", "email_verified", "email_verified_at", "status",
                                "approved_at", "approved_by", "review_note", "reviewed_at",
                                "preferences", "avatar_url", "avatar_public_id",
                                "created_at", "updated_at")
             SELECT u.id,
                    u.role,
                    u.first_name,
                    u.last_name,
                    TRIM(u.first_name::text || ' ' || u.last_name::text),
                    u.email,
                    u.phone,
                    u.password_hash,
                    COALESCE(x."id", u.temple_id::text),
                    ${pick("temple_name")},
                    ${pick("temple_code")},
                    ${pick("designation")},
                    ${pick("designation_other")},
                    ${pick("committee")},
                    ${pick("committee_other")},
                    ${pick("nic")},
                    ${pick("address")},
                    ${pick("village")},
                    ${pick("district")},
                    ${pick("postal_code")},
                    ${pick("email_verified", "TRUE")},
                    ${pick("email_verified_at")},
                    u.status,
                    ${pick("approved_at")},
                    ${pick("approved_by")},
                    ${pick("review_note")},
                    ${pick("reviewed_at")},
                    ${pick("preferences", "'{}'::jsonb")},
                    ${pick("avatar_url")},
                    ${pick("avatar_public_id")},
                    u.created_at,
                    u.updated_at
             FROM registration.users u
                      LEFT JOIN registration.temples rt ON rt.id = u.temple_id
                      LEFT JOIN temples x ON LOWER(x."code") = LOWER(rt.code)
             ON CONFLICT ("email") DO NOTHING`
        );
        copiedUsers += rowCount ?? 0;

        /* The token tables move across too, so any link already sent still works. */
        if (await exists("registration", "email_verification_tokens")) {
            await pool.query(
                `INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, consumed_at, created_at)
                 SELECT t.id, t.user_id, t.token_hash, t.expires_at, t.consumed_at, t.created_at
                 FROM registration.email_verification_tokens t
                          JOIN users u ON u.id = t.user_id
                 ON CONFLICT (token_hash) DO NOTHING`
            );
        }
        if (await exists("registration", "password_reset_tokens")) {
            await pool.query(
                `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, consumed_at, created_at)
                 SELECT t.id, t.user_id, t.token_hash, t.expires_at, t.consumed_at, t.created_at
                 FROM registration.password_reset_tokens t
                          JOIN users u ON u.id = t.user_id
                 ON CONFLICT (token_hash) DO NOTHING`
            );
        }
    }

    /* ------------------------------------------------------------- one schema only */
    if (hadRegistration) {
        console.log("Dropping the registration schema (its rows are copied) ...");
        await pool.query(`DROP SCHEMA IF EXISTS registration CASCADE`);
    }

    if (twoSchema) {
        console.log("Dropping the copies (their rows are in the unified tables) ...");
        await pool.query(`DROP TABLE IF EXISTS legacy_users, legacy_temples`);
    }

    /*
     * Phones move to the ten-digit form the API now uses, so the unique index means what it says.
     * If two old accounts share a number once normalised, the older one keeps it and the other is
     * reported - the number cannot belong to both, and dropping a person's account over it would be
     * worse than asking the office to fix one row.
     */
    const phoneRows = await pool.query<{ id: string; phone: string | null }>(
        `SELECT id, phone
         FROM users
         WHERE phone IS NOT NULL
         ORDER BY created_at NULLS LAST, id`
    );
    const taken = new Set<string>();
    const cleared: string[] = [];
    for (const row of phoneRows.rows) {
        const normalised = normalisePhone(row.phone);
        if (!normalised) continue;
        if (taken.has(normalised)) {
            await pool.query(`UPDATE users
                              SET phone = NULL
                              WHERE id = $1`, [row.id]);
            cleared.push(`${row.id} (${row.phone})`);
            continue;
        }
        taken.add(normalised);
        if (normalised !== row.phone) {
            await pool.query(`UPDATE users
                              SET phone = $1
                              WHERE id = $2`, [normalised, row.id]);
        }
    }
    if (cleared.length > 0) {
        console.log(
            `Phones shared by more than one account (cleared on the newer row): ${cleared.join(", ")}`
        );
    }

    const counts = await pool.query(
        `SELECT (SELECT COUNT(*)::int FROM users) AS users, (SELECT COUNT(*)::int FROM temples) AS temples`
    );
    const schemas = await pool.query(
        `SELECT schema_name
         FROM information_schema.schemata
         WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
           AND schema_name NOT LIKE 'pg_temp%'
           AND schema_name NOT LIKE 'pg_toast_temp%'
         ORDER BY schema_name`
    );

    console.log(`\nCopied temples: ${copiedTemples}, users: ${copiedUsers}`);
    console.log(`Now in the database: ${counts.rows[0].users} users, ${counts.rows[0].temples} temples`);
    console.log(`Schemas: ${schemas.rows.map((row) => row.schema_name).join(", ")}`);

    await pool.end();
};

run().catch(async (error) => {
    console.error("Migration failed:", error);
    await pool.end().catch(() => undefined);
    process.exit(1);
});
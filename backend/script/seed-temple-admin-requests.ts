import "dotenv/config";
import pool from "../src/config/database.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Example Temple Admin registrations for the approval queue.
 *   npm run seed:requests
 *
 * The public registration form is the only way a real request arrives, and it needs an email to be
 * confirmed before the queue is interesting - so this writes the same rows the form would, at
 * different stages of the process, to demonstrate the screen:
 *
 *   two waiting for approval  (one registered today, one nine days ago)
 *   one waiting, address not confirmed yet
 *   one rejected, with the reason the office gave
 *
 * Safe to run repeatedly: every row is matched on its email and reset to the stage listed here.
 * The password is the demo one (temple@2026) and is never printed.
 */

type Request = {
    email: string;
    firstName: string;
    lastName: string;
    phone: string;
    designation: string;
    /** 'pending' with a number = waiting that many days; 'rejected' = already decided. */
    stage: { status: "pending" | "rejected"; days: number; note?: string; emailVerified?: boolean };
};

const REQUESTS: Request[] = [
    {
        email: "dharmapala@temple.lk",
        firstName: "Dharmapala",
        lastName: "Rathana Thero",
        phone: "0712247781",
        designation: "Chief Incumbent Monk",
        stage: {status: "pending", days: 0},
    },
    {
        email: "saranankara@temple.lk",
        firstName: "Saranankara",
        lastName: "Wimala Thero",
        phone: "0812263310",
        designation: "Authorized Religious Representative",
        stage: {status: "pending", days: 9},
    },
    {
        email: "padmasiri@temple.lk",
        firstName: "Padmasiri",
        lastName: "Gunawardana",
        phone: "0779082214",
        designation: "Designated Technical Administrator",
        stage: {status: "pending", days: 3, emailVerified: false},
    },
    {
        email: "weligama-office@temple.lk",
        firstName: "Upali",
        lastName: "Dhamma Thero",
        phone: "0912246633",
        designation: "Chief Incumbent Monk",
        stage: {
            status: "rejected",
            days: 21,
            note: "The temple given on the form is not on the register yet. Ask the Divisional Secretariat to add it, then register again.",
        },
    },
];

const run = async () => {
    const passwordHash = await hashPassword("temple@2026");

    for (const request of REQUESTS) {
        const {status, days, note, emailVerified = true} = request.stage;

        await pool.query(
            `INSERT INTO users
             (role, first_name, last_name, name, email, phone, password_hash, designation,
              email_verified, email_verified_at, status,
              approved_at, approved_by, review_note, reviewed_at, created_at, updated_at)
             VALUES ('temple-admin', $1, $2, $11::text, $3, $4, $5, $6,
                     $7::boolean, CASE WHEN $7::boolean THEN now() ELSE NULL END, $8::text,
                     NULL, NULL, $9, CASE WHEN $8::text = 'rejected' THEN now() ELSE NULL END,
                     now() - ($10 || ' days')::interval, now())
             ON CONFLICT (email) DO UPDATE SET first_name        = EXCLUDED.first_name,
                                               last_name         = EXCLUDED.last_name,
                                               name              = EXCLUDED.name,
                                               phone             = EXCLUDED.phone,
                                               password_hash     = EXCLUDED.password_hash,
                                               designation       = EXCLUDED.designation,
                                               email_verified    = EXCLUDED.email_verified,
                                               email_verified_at = EXCLUDED.email_verified_at,
                                               status            = EXCLUDED.status,
                                               approved_at       = EXCLUDED.approved_at,
                                               approved_by       = EXCLUDED.approved_by,
                                               review_note       = EXCLUDED.review_note,
                                               reviewed_at       = EXCLUDED.reviewed_at,
                                               created_at        = EXCLUDED.created_at,
                                               updated_at        = now()`,
            [
                request.firstName,
                request.lastName,
                request.email,
                request.phone,
                passwordHash,
                request.designation,
                emailVerified,
                status,
                note ?? null,
                days,
                `${request.firstName} ${request.lastName}`.trim(),
            ]
        );

        console.log(`  ${status.padEnd(9)} ${request.email} (${days} day${days === 1 ? "" : "s"} old)`);
    }

    const {rows} = await pool.query<{ status: string; total: number }>(
        `SELECT status, COUNT(*)::int AS total
         FROM users
         WHERE role = 'temple-admin'
         GROUP BY status
         ORDER BY status`
    );

    console.log("\nTemple Admin accounts by status:");
    for (const row of rows) console.log(`  ${row.status.padEnd(10)} ${row.total}`);
    console.log("\nCheck: GET /api/temple-admin-requests as the Super Administrator.");
    console.log("Sign in at POST /api/auth/login, then open /temple-");
};

run()
    .then(() => pool.end())
    .catch(async (error) => {
        console.error(error);
        await pool.end();
        process.exit(1);
    });
import "dotenv/config";
import pool from "../src/config/database.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Creates the six demo accounts the frontend's role screens are built around.
 *   npm run seed:demo
 *
 * They exist so that sign-in can be demonstrated through the real API instead of a list in the
 * browser: each one is a normal row in users with a verified address, so
 * POST /api/auth/login returns a JWT and the side menu draws that role's rows.
 *
 * Safe to run repeatedly - every account is matched on its email and updated in place.
 * The passwords are the ones in login-credentials.md and are never printed here.
 */

const DEMO_TEMPLE_CODE = "SMB-VIH-0042";

type DemoAccount = {
    email: string;
    /** The password documented in login-credentials.md - hashed here, never printed. */
    password: string;
    role: "temple-admin" | "committee-member" | "family-user";
    firstName: string;
    lastName: string;
    phone: string;
    designation?: string;
    committee?: string;
    nic?: string;
    address?: string;
    village?: string;
    district?: string;
    postalCode?: string;
};

/** Email, role and the person - the password each one gets is listed in login-credentials.md. */
const ACCOUNTS: DemoAccount[] = [
    {
        email: "family@temple.lk",
        password: "family@2026",
        role: "family-user",
        firstName: "Nimal",
        lastName: "Perera",
        phone: "0771234567",
        nic: "198512304567",
        address: "Temple Road, Kadolkele",
        village: "Kadolkele",
        district: "Gampaha",
        postalCode: "11850",
    },
    {
        email: "templeadmin@temple.lk",
        password: "temple@2026",
        role: "temple-admin",
        firstName: "Kamburugamuwa",
        lastName: "Dhammika Thero",
        phone: "0312234478",
        designation: "Chief Incumbent Monk",
    },
    {
        email: "templeadmin02@temple.lk",
        password: "temple@2026",
        role: "temple-admin",
        firstName: "Kithalagama",
        lastName: "Sumana Thero",
        phone: "0312234479",
        designation: "Assistant Incumbent Monk",
    },
    {
        email: "coadmin@temple.lk",
        password: "coadmin@2026",
        role: "committee-member",
        firstName: "Sunil",
        lastName: "Fernando",
        phone: "0715563322",
        designation: "Committee Member",
        committee: "Dayaka Sabhawa",
    },
    {
        email: "committee@temple.lk",
        password: "committee@2026",
        role: "committee-member",
        firstName: "Anoma",
        lastName: "Silva",
        phone: "0762218844",
        designation: "Secretary",
        committee: "Dayaka Sabhawa",
    },
    {
        email: "monk@temple.lk",
        password: "monk@2026",
        role: "committee-member",
        firstName: "Weligama",
        lastName: "Nanda Thero",
        phone: "0719087711",
        designation: "Authorized Religious Representative",
        committee: "Event or Programme Committee",
    },
];

const run = async () => {
    const {rows: temples} = await pool.query<{ id: string; name: string }>(
        "SELECT id, name FROM temples WHERE code = $1",
        [DEMO_TEMPLE_CODE]
    );

    if (temples.length === 0) {
        throw new Error(
            `Temple ${DEMO_TEMPLE_CODE} not found. Run "npm run seed" first so the temples exist.`
        );
    }

    const temple = temples[0];

    for (const account of ACCOUNTS) {
        await pool.query(
            `INSERT INTO users
             (role, first_name, last_name, name, email, phone, password_hash,
              temple_id, temple_name, temple_code,
              designation, committee_name, nic, address, village, district, postal_code,
              email_verified, email_verified_at, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7,
                     $8, $9, $10,
                     $11, $12, $13, $14, $15, $16, $17,
                     TRUE, now(), 'active')
             ON CONFLICT (email) DO UPDATE SET role              = EXCLUDED.role,
                                               first_name        = EXCLUDED.first_name,
                                               last_name         = EXCLUDED.last_name,
                                               name              = EXCLUDED.name,
                                               phone             = EXCLUDED.phone,
                                               password_hash     = EXCLUDED.password_hash,
                                               temple_id         = EXCLUDED.temple_id,
                                               temple_name       = EXCLUDED.temple_name,
                                               temple_code       = EXCLUDED.temple_code,
                                               designation       = EXCLUDED.designation,
                                               committee_name    = EXCLUDED.committee_name,
                                               nic               = EXCLUDED.nic,
                                               address           = EXCLUDED.address,
                                               village           = EXCLUDED.village,
                                               district          = EXCLUDED.district,
                                               postal_code       = EXCLUDED.postal_code,
                                               email_verified    = TRUE,
                                               email_verified_at = now(),
                                               status            = 'active',
                                               updated_at        = now()`,
            [
                account.role,
                account.firstName,
                account.lastName,
                `${account.firstName} ${account.lastName}`.trim(),
                account.email,
                account.phone,
                await hashPassword(account.password),
                temple.id,
                temple.name,
                DEMO_TEMPLE_CODE,
                account.designation ?? null,
                account.committee ?? null,
                account.nic ?? null,
                account.address ?? null,
                account.village ?? null,
                account.district ?? null,
                account.postalCode ?? null,
            ]
        );

        console.log(`${account.email.padEnd(24)} ${account.role}`);

        /*
         * The announcement, event and notification screens authorise a Temple Admin by an explicit
         * owner row (`public."temple_owners"`), not by the role alone. Without it the demo Temple
         * Admin signs in and is then refused every communication screen with "You do not have
         * permission to view announcements." A real temple gets this row when its registration is
         * approved; a seeded temple has to be given one here.
         */
        if (account.role === "temple-admin") {
            await pool.query(
                `INSERT INTO public."temple_owners" ("templeId", "email")
                 VALUES ($1, LOWER($2))
                 ON CONFLICT DO NOTHING`,
                [temple.id, account.email]
            );
        }
    }

    console.log(`\nDone. ${ACCOUNTS.length} demo accounts are verified and active on ${temple.name}.`);
    console.log("Passwords: login-credentials.md. Sign in at POST /api/auth/login.");
};

run()
    .catch((error) => {
        console.error("Demo seed failed:", (error as Error).message);
        console.error("Check DATABASE_URL in backend/.env and that PostgreSQL is running.");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
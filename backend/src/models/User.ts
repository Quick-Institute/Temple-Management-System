import pool from "../config/database.js";

/**
 * Everything that touches the `users` table.
 *
 * One file per table: the SQL and the row mapping of `users` live together here.
 */
export type UserRow = {
    id: string;
    role: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    password_hash: string;
    temple_id: string | null;
    temple_name: string | null;
    temple_code: string | null;
    designation: string | null;
    designation_other: string | null;
    committee: string | null;
    committee_other: string | null;
    nic: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postal_code: string | null;
    email_verified: boolean;
    email_verified_at: Date | null;
    status: string;
    created_at: Date;
    updated_at: Date;
};

/** What the API returns - never the password hash. */
export type PublicUser = ReturnType<typeof publicUser>;

const COLUMNS = `
    id, role, first_name, last_name, email, phone, password_hash,
    temple_id, temple_name, temple_code,
    designation, designation_other, committee, committee_other,
    nic, address, village, district, postal_code,
    email_verified, email_verified_at, status, created_at, updated_at
`;

export const publicUser = (row: Partial<UserRow> | null | undefined) => {
    if (!row) return null;
    return {
        id: row.id,
        role: row.role,
        firstName: row.first_name,
        lastName: row.last_name,
        email: row.email,
        phone: row.phone,
        templeId: row.temple_id ?? null,
        templeName: row.temple_name ?? null,
        templeCode: row.temple_code ?? null,
        designation: row.designation ?? null,
        designationOther: row.designation_other ?? null,
        committee: row.committee ?? null,
        committeeOther: row.committee_other ?? null,
        nic: row.nic ?? null,
        address: row.address ?? null,
        village: row.village ?? null,
        district: row.district ?? null,
        postalCode: row.postal_code ?? null,
        emailVerified: Boolean(row.email_verified),
        emailVerifiedAt: row.email_verified_at ?? null,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
};

export const findByEmail = async (email: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `SELECT ${COLUMNS}
         FROM registration.users
         WHERE LOWER(email) = LOWER($1)`,
        [email]
    );
    return rows[0];
};

export const findByNic = async (nic: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `SELECT ${COLUMNS}
         FROM registration.users
         WHERE UPPER(nic) = UPPER($1)`,
        [nic]
    );
    return rows[0];
};

export const findById = async (id: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `SELECT ${COLUMNS}
         FROM registration.users
         WHERE id = $1`,
        [id]
    );
    return rows[0];
};

export type NewUser = {
    role: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    passwordHash: string;
    templeId: string | null;
    templeName: string | null;
    templeCode: string | null;
    designation: string | null;
    designationOther: string | null;
    committee: string | null;
    committeeOther: string | null;
    nic: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postalCode: string | null;
};

export const create = async (user: NewUser): Promise<UserRow> => {
    const {rows} = await pool.query<UserRow>(
        `INSERT INTO registration.users (role, first_name, last_name, email, phone, password_hash,
                                         temple_id, temple_name, temple_code,
                                         designation, designation_other, committee, committee_other,
                                         nic, address, village, district, postal_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         RETURNING ${COLUMNS}`,
        [
            user.role,
            user.firstName,
            user.lastName,
            user.email,
            user.phone,
            user.passwordHash,
            user.templeId,
            user.templeName,
            user.templeCode,
            user.designation,
            user.designationOther,
            user.committee,
            user.committeeOther,
            user.nic,
            user.address,
            user.village,
            user.district,
            user.postalCode,
        ]
    );
    return rows[0];
};

/** Saves a new password hash. Used by POST /api/auth/reset-password. */
export const updatePassword = async (id: string, passwordHash: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `UPDATE registration.users
         SET password_hash = $2,
             updated_at    = now()
         WHERE id = $1
         RETURNING ${COLUMNS}`,
        [id, passwordHash]
    );
    return rows[0];
};

export const markEmailVerified = async (id: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `UPDATE registration.users
         SET email_verified    = TRUE,
             email_verified_at = now()
         WHERE id = $1
         RETURNING ${COLUMNS}`,
        [id]
    );
    return rows[0];
};
/**
 * Creates the Super Administrator, or refreshes the password and role of the existing one.
 * Used by `npm run seed` and `npm run seed:admin`, so both are safe to repeat.
 */
export const upsertSuperAdmin = async (input: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    phone: string;
}): Promise<UserRow> => {
    const {rows} = await pool.query<UserRow>(
        `INSERT INTO registration.users
         (role, first_name, last_name, email, phone, password_hash,
          email_verified, email_verified_at, status)
         VALUES ('super-admin', $1, $2, $3, $4, $5, TRUE, now(), 'active')
         ON CONFLICT (email) DO UPDATE SET role              = 'super-admin',
                                           password_hash     = EXCLUDED.password_hash,
                                           email_verified    = TRUE,
                                           email_verified_at = now(),
                                           status            = 'active',
                                           updated_at        = now()
         RETURNING ${COLUMNS}`,
        [input.firstName, input.lastName, input.email, input.phone, input.passwordHash]
    );
    return rows[0];
};
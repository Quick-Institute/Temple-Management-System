import pool from "../config/database.js";

/**
 * Single-use tokens for the confirmation link.
 *
 * Only the SHA-256 hash is stored, so a database leak cannot be turned into a working link. One
 * token per user: issuing a new one deletes the previous row.
 */
export type TokenRow = {
    id: string;
    user_id: string;
    token_hash: string;
    expires_at: Date;
    consumed_at: Date | null;
    created_at: Date;
};

/** Replaces any previous token for this user and stores the new hash. */
export const replace = async (
    userId: string,
    tokenHash: string,
    expiresAt: Date
): Promise<TokenRow> => {
    await pool.query("DELETE FROM registration.email_verification_tokens WHERE user_id = $1", [userId]);
    const {rows} = await pool.query<TokenRow>(
        `INSERT INTO registration.email_verification_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)
         RETURNING id, user_id, token_hash, expires_at, consumed_at, created_at`,
        [userId, tokenHash, expiresAt]
    );
    return rows[0];
};

export const findByHash = async (tokenHash: string): Promise<TokenRow | undefined> => {
    const {rows} = await pool.query<TokenRow>(
        `SELECT id, user_id, token_hash, expires_at, consumed_at, created_at
         FROM registration.email_verification_tokens
         WHERE token_hash = $1`,
        [tokenHash]
    );
    return rows[0];
};

export const consume = async (id: string) => {
    await pool.query(
        "UPDATE registration.email_verification_tokens SET consumed_at = now() WHERE id = $1",
        [id]
    );
};

export const removeForUser = async (userId: string) => {
    await pool.query("DELETE FROM registration.email_verification_tokens WHERE user_id = $1", [userId]);
};

import pool from "../config/database.js";

/**
 * Single-use tokens for the "forgot password" link.
 *
 * Exactly the same rules as the email-verification tokens: only the SHA-256 hash is stored, so a
 * database leak cannot be turned into a working link, and one token per user - issuing a new one
 * deletes the previous row, so requesting a second link invalidates the first.
 */
export type TokenRow = {
    id: string;
    user_id: string;
    token_hash: string;
    expires_at: Date;
    consumed_at: Date | null;
    created_at: Date;
};

const COLUMNS = "id, user_id, token_hash, expires_at, consumed_at, created_at";

/** Replaces any previous reset token for this user and stores the new hash. */
export const replace = async (
    userId: string,
    tokenHash: string,
    expiresAt: Date
): Promise<TokenRow> => {
    await pool.query("DELETE FROM registration.password_reset_tokens WHERE user_id = $1", [userId]);
    const {rows} = await pool.query<TokenRow>(
        `INSERT INTO registration.password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)
         RETURNING ${COLUMNS}`,
        [userId, tokenHash, expiresAt]
    );
    return rows[0];
};

export const findByHash = async (tokenHash: string): Promise<TokenRow | undefined> => {
    const {rows} = await pool.query<TokenRow>(
        `SELECT ${COLUMNS}
         FROM registration.password_reset_tokens
         WHERE token_hash = $1`,
        [tokenHash]
    );
    return rows[0];
};

export const consume = async (id: string) => {
    await pool.query(
        "UPDATE registration.password_reset_tokens SET consumed_at = now() WHERE id = $1",
        [id]
    );
};

/** Used when the password changes by any route, so no reset link survives it. */
export const removeForUser = async (userId: string) => {
    await pool.query("DELETE FROM registration.password_reset_tokens WHERE user_id = $1", [userId]);
};

/**
 * Drops every link for this account except one.
 *
 * After a reset the used row is kept (marked consumed) and the others go: the used link can never
 * work again, and keeping it is what lets the reset page say "already used" instead of the vaguer
 * "not valid" when somebody opens the same email twice.
 */
export const removeOthers = async (userId: string, keepId: string) => {
    await pool.query(
        "DELETE FROM registration.password_reset_tokens WHERE user_id = $1 AND id <> $2",
        [userId, keepId]
    );
};

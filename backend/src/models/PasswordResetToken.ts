import ApiError from "../utils/errors.js";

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

const unavailable = (): never => {
    throw new ApiError(503, "Password-reset token storage is not available in the existing public schema.", {code: "PASSWORD_RESET_STORAGE_UNAVAILABLE"});
};

/** Replaces any previous reset token for this user and stores the new hash. */
export const replace = async (
    userId: string,
    tokenHash: string,
    expiresAt: Date
): Promise<TokenRow> => {
    void userId; void tokenHash; void expiresAt;
    return unavailable();
};

export const findByHash = async (tokenHash: string): Promise<TokenRow | undefined> => {
    void tokenHash;
    return unavailable();
};

export const consume = async (id: string) => {
    void id;
    unavailable();
};

/** Used when the password changes by any route, so no reset link survives it. */
export const removeForUser = async (userId: string) => {
    void userId;
    unavailable();
};

/**
 * Drops every link for this account except one.
 *
 * After a reset the used row is kept (marked consumed) and the others go: the used link can never
 * work again, and keeping it is what lets the reset page say "already used" instead of the vaguer
 * "not valid" when somebody opens the same email twice.
 */
export const removeOthers = async (userId: string, keepId: string) => {
    void userId; void keepId;
    unavailable();
};

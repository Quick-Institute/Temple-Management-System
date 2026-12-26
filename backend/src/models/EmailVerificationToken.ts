import ApiError from "../utils/errors.js";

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
    void userId; void tokenHash; void expiresAt;
    throw new ApiError(503, "Email verification token storage is not available in the existing public schema.", {code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE"});
};

export const findByHash = async (tokenHash: string): Promise<TokenRow | undefined> => {
    void tokenHash;
    throw new ApiError(503, "Email verification token storage is not available in the existing public schema.", {code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE"});
};

export const consume = async (id: string) => {
    void id;
    throw new ApiError(503, "Email verification token storage is not available in the existing public schema.", {code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE"});
};

export const removeForUser = async (userId: string) => {
    void userId;
    throw new ApiError(503, "Email verification token storage is not available in the existing public schema.", {code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE"});
};

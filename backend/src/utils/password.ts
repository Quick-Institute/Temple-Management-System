import bcrypt from "bcrypt";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 64;

/**
 * The rules themselves, so they can come from the platform settings instead of this file.
 *
 * `validatePassword` keeps working with no argument - the built-in policy is the default - and the
 * callers that can reach the database pass the live one, so a Super Administrator raising the
 * minimum length changes what the server accepts, not just what a checklist says.
 */
export type PasswordPolicy = {
    minLength: number;
    requireUppercase: boolean;
    requireNumber: boolean;
    requireSymbol: boolean;
};

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
    minLength: MIN_PASSWORD_LENGTH,
    requireUppercase: true,
    requireNumber: true,
    requireSymbol: true,
};

const SALT_ROUNDS = 12;

/**
 * The policy the registration forms describe.
 *
 * The browser blocks on length while typing; this function is the authority and checks every rule,
 * so a weak password cannot reach the database even if the form is bypassed.
 */
export function validatePassword(
    password: string,
    policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY,
): string[] {
    const errors: string[] = [];

    if (!password) {
        errors.push("Password is required.");
        return errors;
    }
    if (password.length < policy.minLength) {
        errors.push(`Password must be at least ${policy.minLength} characters long.`);
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
        errors.push(`Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`);
    }
    /* Both cases together is one rule; a platform that only asks for capitals asks for capitals. */
    if (policy.requireUppercase && (!/[a-z]/.test(password) || !/[A-Z]/.test(password))) {
        errors.push(
            policy.requireUppercase
                ? "Password must contain both lowercase and uppercase letters."
                : "Password must contain at least one uppercase letter.",
        );
    }
    if (policy.requireNumber && !/\d/.test(password)) {
        errors.push("Password must contain at least one number.");
    }
    if (policy.requireSymbol && !/[^A-Za-z0-9\s]/.test(password)) {
        errors.push("Password must contain at least one symbol (e.g. @, #, !).");
    }
    if (/\s/.test(password)) {
        errors.push("Password must not contain spaces.");
    }

    return errors;
}

export const hashPassword = (password: string) => bcrypt.hash(password, SALT_ROUNDS);

export const comparePassword = (password: string, hash: string) =>
    bcrypt.compare(password, hash);
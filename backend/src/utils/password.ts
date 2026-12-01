import bcrypt from "bcrypt";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 64;

const SALT_ROUNDS = 12;

/**
 * The policy the registration forms describe.
 *
 * The browser blocks on length while typing; this function is the authority and checks every rule,
 * so a weak password cannot reach the database even if the form is bypassed.
 */
export function validatePassword(password: string): string[] {
    const errors: string[] = [];

    if (!password) {
        errors.push("Password is required.");
        return errors;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
        errors.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
        errors.push(`Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`);
    }
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
        errors.push("Password must contain both lowercase and uppercase letters.");
    }
    if (!/\d/.test(password)) {
        errors.push("Password must contain at least one number.");
    }
    if (!/[^A-Za-z0-9\s]/.test(password)) {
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
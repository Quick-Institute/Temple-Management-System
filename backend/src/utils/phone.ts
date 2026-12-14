/*
 * One phone number, one account.
 *
 * Sri Lankan numbers are ten digits and start with 0 (0771234567, 0112345678). People type them
 * every other way - "+94 77 123 4567", "0094 77 1234567", "077-123 4567" - so the value is
 * normalised before it is checked and stored. Storing the normalised form is also what makes the
 * unique index on `users.phone` mean anything: without it the same number could sit in the table
 * three times in three spellings.
 */

/** Digits only, with a leading 0 for a ten-digit local number. */
export const PHONE_PATTERN = /^0\d{9}$/;

export const PHONE_MESSAGE =
    "Phone number must be 10 digits starting with 0 (for example 0771234567).";

/**
 * The ten-digit form of a number, or null when it cannot be one.
 *
 * Accepted: 0771234567 · 077 123 4567 · +94 77 123 4567 · 0094 77 123 4567 · 94771234567
 */
export function normalisePhone(raw: unknown): string | null {
    if (typeof raw !== "string") return null;

    /* Strip everything that is layout rather than value: spaces, dashes, brackets, dots. */
    const digitsOnly = raw.replace(/[\s\-()./]/g, "");
    if (!digitsOnly) return null;

    let digits = digitsOnly;

    if (digits.startsWith("+94")) digits = `0${digits.slice(3)}`;
    else if (digits.startsWith("0094")) digits = `0${digits.slice(4)}`;
    else if (digits.startsWith("94") && digits.length === 11) digits = `0${digits.slice(2)}`;

    return PHONE_PATTERN.test(digits) ? digits : null;
}

/** True when the value can be normalised into a ten-digit Sri Lankan number. */
export const isValidPhone = (raw: unknown): boolean => normalisePhone(raw) !== null;
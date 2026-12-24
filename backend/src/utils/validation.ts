import {type PasswordPolicy, validatePassword} from "./password.js";
import {normalisePhone, PHONE_MESSAGE} from "./phone.js";
import {
    ADMIN_DESIGNATIONS,
    canonicalDistrict,
    COMMITTEE_DESIGNATIONS,
    COMMITTEES,
    DISTRICT_NAMES_EN,
    OTHER,
    REGISTRATION_ROLES,
    type RegistrationRole,
} from "./registrationOptions.js";

/*
 * Server-side validation for the three registration forms.
 *
 * The frontend checks the same rules first so the user sees an error as they type; this file is the
 * authority, because a browser check can be skipped. Every message names the field and says what to
 * do, and all invalid fields are reported in one response so a form can highlight them together.
 */

/* Sri Lanka NIC: 9 digits + V/X, or 12 digits. Same pattern as the frontend. */
export const NIC_PATTERN = /^(?:\d{9}[vVxX]|\d{12})$/;
const POSTAL_PATTERN = /^\d{5}$/;

const EMAIL_MAX_LENGTH = 255;
const HAS_WHITESPACE = /\s/;

/*
 * Email check by linear scan instead of a regular expression.
 *
 * The previous pattern, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, invites catastrophic backtracking on input
 * such as "!@!.!.!.!.!", which CodeQL reports as a polynomial regular expression (js/polynomial-redos).
 * Scanning fixed positions is O(n) no matter what the caller sends, and accepts the same addresses:
 * one "@", at least one character before it, and a dot in the domain with characters either side.
 */
export const isValidEmail = (value: string): boolean => {
    if (value.length > EMAIL_MAX_LENGTH) return false;

    const at = value.indexOf("@");
    if (at < 1 || at !== value.lastIndexOf("@")) return false;

    const local = value.slice(0, at);
    const domain = value.slice(at + 1);
    if (HAS_WHITESPACE.test(local) || HAS_WHITESPACE.test(domain)) return false;

    for (let dot = domain.indexOf("."); dot !== -1; dot = domain.indexOf(".", dot + 1)) {
        if (dot >= 1 && dot < domain.length - 1) return true;
    }
    return false;
};
export type RegistrationInput = {
    role?: unknown;
    templeName?: unknown;
    templeCode?: unknown;
    firstName?: unknown;
    lastName?: unknown;
    email?: unknown;
    phone?: unknown;
    designation?: unknown;
    designationOther?: unknown;
    committee?: unknown;
    committeeOther?: unknown;
    address?: unknown;
    village?: unknown;
    district?: unknown;
    postalCode?: unknown;
    nic?: unknown;
    password?: unknown;
    confirmPassword?: unknown;
    agreedToTerms?: unknown;
};

export type RegistrationData = {
    role: RegistrationRole;
    templeName: string | null;
    templeCode: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    designation: string | null;
    designationOther: string | null;
    committee: string | null;
    committeeOther: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postalCode: string | null;
    nic: string | null;
    password: string;
};

export type ValidationResult =
    | { ok: true; data: RegistrationData }
    | { ok: false; errors: Record<string, string> };

const str = (value: unknown): string =>
    typeof value === "string" ? value.trim() : "";

/** Joins a list into "a, b or c" for error messages. */
const listForHumans = (values: readonly string[]): string =>
    values.length <= 1
        ? values.join("")
        : `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`;

export function validateRegistration(
    body: RegistrationInput,
    /* The platform policy, when the caller could reach it; the built-in one otherwise. */
    passwordPolicy?: PasswordPolicy,
): ValidationResult {
    const errors: Record<string, string> = {};

    const role = str(body.role) as RegistrationRole;
    if (!REGISTRATION_ROLES.includes(role)) {
        errors.role =
            "Role must be one of: temple-admin, committee-member, family-user.";
    }

    const firstName = str(body.firstName);
    const lastName = str(body.lastName);
    const email = str(body.email).toLowerCase();
    const phone = str(body.phone);
    const password = typeof body.password === "string" ? body.password : "";
    const confirmPassword =
        typeof body.confirmPassword === "string" ? body.confirmPassword : "";

    const templeName = str(body.templeName);
    const templeCode = str(body.templeCode).toUpperCase();
    const designation = str(body.designation);
    const designationOther = str(body.designationOther);
    const committee = str(body.committee);
    const committeeOther = str(body.committeeOther);
    const address = str(body.address);
    const village = str(body.village);
    const districtInput = str(body.district);
    const postalCode = str(body.postalCode);
    const nic = str(body.nic).toUpperCase();

    /* ---- Common fields (all three roles) ---- */
    if (!firstName) errors.firstName = "First name is required.";
    else if (firstName.length > 100)
        errors.firstName = "First name must be 100 characters or fewer.";

    if (!lastName) errors.lastName = "Last name is required.";
    else if (lastName.length > 100)
        errors.lastName = "Last name must be 100 characters or fewer.";

    if (!email) errors.email = "Email is required.";
    else if (email.length > EMAIL_MAX_LENGTH)
        errors.email = "Email address must be 255 characters or fewer.";
    else if (!isValidEmail(email))
        errors.email = "Enter a valid email address.";

    /* Ten digits, stored as typed-in-the-canonical way - see utils/phone.ts. */
    const phoneNormalised = normalisePhone(phone);
    if (!phone) errors.phone = "Phone number is required.";
    else if (!phoneNormalised) errors.phone = PHONE_MESSAGE;

    const passwordErrors = validatePassword(password, passwordPolicy);
    if (passwordErrors.length > 0) errors.password = passwordErrors.join(" ");

    if (!confirmPassword) errors.confirmPassword = "Please confirm your password.";
    else if (password !== confirmPassword)
        errors.confirmPassword = "Passwords do not match.";

    if (body.agreedToTerms !== true)
        errors.agreedToTerms = "You must accept the Terms and Privacy Policy.";

    /* ---- Temple fields (committee member and family user only) ---- */
    if (role === "committee-member" || role === "family-user") {
        if (!templeName) errors.templeName = "Enter the name of your temple.";
        else if (templeName.length > 255)
            errors.templeName = "Temple name must be 255 characters or fewer.";

        if (!templeCode)
            errors.templeCode = "Enter the temple code given by Quick Solutions (PVT) Ltd.";
        else if (templeCode.length > 32)
            errors.templeCode = "Temple code must be 32 characters or fewer.";

        if (!village) errors.village = "Enter your village.";
        else if (village.length > 150)
            errors.village = "Village must be 150 characters or fewer.";
    }

    /* ---- District (both roles that have one) ----
       Accepted in English or Sinhala; stored as the English name so records stay consistent. */
    let district: string | null = null;
    if (role === "committee-member" || role === "family-user") {
        if (!districtInput) {
            errors.district = "Select your district.";
        } else {
            const canonical = canonicalDistrict(districtInput);
            if (!canonical) {
                errors.district = `District must be one of the 25: ${listForHumans(DISTRICT_NAMES_EN)}.`;
            } else {
                district = canonical;
            }
        }
    }

    /* ---- Role-specific fields ---- */
    if (role === "temple-admin") {
        const allowed = [...ADMIN_DESIGNATIONS, OTHER];
        if (!designation) {
            errors.designation = "Designation is required.";
        } else if (!allowed.includes(designation)) {
            errors.designation = `Designation must be one of: ${listForHumans(allowed)}.`;
        } else if (designation === OTHER && !designationOther) {
            errors.designationOther = "Enter your designation.";
        } else if (designation === OTHER && designationOther.length > 150) {
            errors.designationOther =
                "Designation must be 150 characters or fewer.";
        }
    }

    if (role === "committee-member") {
        const allowedCommittees = [...COMMITTEES, OTHER];
        if (!committee) {
            errors.committee = "Select your committee.";
        } else if (!allowedCommittees.includes(committee)) {
            errors.committee = `Committee must be one of: ${listForHumans(allowedCommittees)}.`;
        } else if (committee === OTHER && !committeeOther) {
            errors.committeeOther = "Enter the committee name.";
        } else if (committee === OTHER && committeeOther.length > 150) {
            errors.committeeOther =
                "Committee name must be 150 characters or fewer.";
        }

        const allowedDesignations = [...COMMITTEE_DESIGNATIONS, OTHER];
        if (!designation) {
            errors.designation = "Designation is required.";
        } else if (!allowedDesignations.includes(designation)) {
            errors.designation = `Designation must be one of: ${listForHumans(allowedDesignations)}.`;
        } else if (designation === OTHER && !designationOther) {
            errors.designationOther = "Enter your designation.";
        } else if (designation === OTHER && designationOther.length > 150) {
            errors.designationOther =
                "Designation must be 150 characters or fewer.";
        }
    }

    if (role === "family-user") {
        if (!address) errors.address = "Enter your address.";
        else if (address.length > 500)
            errors.address = "Address must be 500 characters or fewer.";

        if (!postalCode) errors.postalCode = "Postal code is required.";
        else if (!POSTAL_PATTERN.test(postalCode))
            errors.postalCode = "Postal code must be exactly 5 digits.";

        if (!nic) errors.nic = "NIC is required.";
        else if (!NIC_PATTERN.test(nic))
            errors.nic = "Enter a valid NIC (e.g. 901234567V or 200901234567).";
    }

    if (Object.keys(errors).length > 0) {
        return {ok: false, errors};
    }

    return {
        ok: true,
        data: {
            role,
            templeName: role === "temple-admin" ? null : templeName,
            templeCode: role === "temple-admin" ? null : templeCode,
            firstName,
            lastName,
            email,
            phone: phoneNormalised as string,
            designation: designation || null,
            designationOther:
                designation === OTHER ? designationOther : null,
            committee: committee || null,
            committeeOther: committee === OTHER ? committeeOther : null,
            address: address || null,
            village: village || null,
            district,
            postalCode: postalCode || null,
            nic: nic || null,
            password,
        },
    };
}
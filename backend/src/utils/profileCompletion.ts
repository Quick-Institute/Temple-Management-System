import crypto from "node:crypto";
import {type RegistrationData, validateRegistration} from "./validation.js";

/*
 * Validation for the profile-completion portal.
 *
 * A provider (Google or Facebook) gives us a name, a confirmed email address and nothing else. The rest of a temple account
 * (phone, temple code, address, NIC, designation ...) is asked for once on the portal - and it has to
 * obey exactly the same rules as the public registration form, or the two routes would drift apart
 * and one of them would accept a record the other refuses.
 *
 * So this does not re-implement anything: it feeds the request through `validateRegistration` with the
 * fields a provider already supplied filled in, and with a throwaway password that satisfies the
 * password rules and is then thrown away. A provider account has no password until its owner sets one,
 * and the value used here never reaches the database.
 */

export type CompletionBody = Record<string, unknown>;

const randomPassword = (): string =>
    /* Meets the policy (upper, lower, digit, symbol, 12 characters) and is never stored or shown. */
    `Aa1!${crypto.randomBytes(16).toString("base64url")}`;

export type CompletionOutcome =
    | { ok: true; data: RegistrationData }
    | { ok: false; errors: Record<string, string> };

/**
 * @param body      what the portal submitted
 * @param account   the stored account: the email and name the provider verified
 */
export const validateProfileCompletion = (
    body: CompletionBody,
    account: {
        email: string;
        storedFirstName: string;
        storedLastName: string;
        /** "Google", "Facebook" - only used to word the refusals. */
        providerLabel?: string;
    },
    /**
     * The temple's own name, looked up from the code the portal sent. A person joining an existing
     * temple does not get to spell its name - the record does, exactly as on the register form.
     */
    resolved?: { templeName?: string }
): CompletionOutcome => {
    const errors: Record<string, string> = {};

    /* The provider's email is the identity this account is keyed on. It is read-only here: changing it
       is an account-recovery question, not a form field. */
    const submittedEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (submittedEmail && submittedEmail !== account.email.toLowerCase()) {
        return {
            ok: false,
            errors: {email: "The email address your sign-in provider confirmed cannot be changed here."},
        };
    }

    /* First name comes from the provider and is never overwritten by the portal. */
    const firstName = account.storedFirstName;

    /* The surname is the one name field a provider may not have: both allow a single-word display
       name, and `public.users.last_name` is NOT NULL. Ask for it only in that case. */
    let lastName = account.storedLastName;
    if (!lastName) {
        const submitted = typeof body.lastName === "string" ? body.lastName.trim() : "";
        if (!submitted) {
            errors.lastName = `Enter your surname - ${account.providerLabel ?? "your sign-in provider"} did not return one.`;
        } else if (submitted.length > 100) errors.lastName = "Last name must be 100 characters or fewer.";
        else lastName = submitted;
    }

    /*
     * The password here is generated, not chosen, so it is checked against the built-in policy: a
     * platform that raised the minimum length must not stop a Google sign-up from completing.
     */
    const password = randomPassword();
    const result = validateRegistration({
        role: body.role,
        templeName: resolved?.templeName ?? body.templeName,
        templeCode: body.templeCode,
        /* Only reached when the provider returned no usable given name at all. */
        firstName: firstName || account.providerLabel || "Devotee",
        lastName,
        email: account.email,
        phone: body.phone,
        designation: body.designation,
        designationOther: body.designationOther,
        committee: body.committee,
        committeeOther: body.committeeOther,
        address: body.address,
        village: body.village,
        district: body.district,
        postalCode: body.postalCode,
        nic: body.nic,
        password,
        confirmPassword: password,
        agreedToTerms: body.agreedToTerms,
    });

    if (!result.ok) {
        return {ok: false, errors: {...result.errors, ...errors}};
    }

    return {ok: true, data: result.data};
};

/**
 * Which fields a role still needs, mirroring the register forms. The portal and the reminder banner
 * both read this, so a field is never asked for on one screen and silently required by another.
 */
export const REQUIRED_FIELDS_BY_ROLE: Record<string, string[]> = {
    "temple-admin": ["role", "phone", "designation", "agreedToTerms"],
    "committee-member": [
        "role", "phone", "templeCode", "village", "district", "committee", "designation", "agreedToTerms",
    ],
    "family-user": [
        "role", "phone", "templeCode", "village", "district", "postalCode", "address", "nic",
        "designation", "agreedToTerms",
    ],
};

/** True when every field that role needs is present on the stored row. */
export const profileIsComplete = (user: {
    role: string;
    phone?: string | null;
    designation?: string | null;
    temple_id?: string | null;
    village?: string | null;
    district?: string | null;
    postal_code?: string | null;
    address?: string | null;
    nic?: string | null;
    committee_name?: string | null;
}): boolean => {
    const filled = (value: unknown) => String(value ?? "").trim().length > 0;

    switch (user.role) {
        case "temple-admin":
            return filled(user.phone) && filled(user.designation);
        case "committee-member":
            return (
                filled(user.phone) &&
                filled(user.temple_id) &&
                filled(user.village) &&
                filled(user.district) &&
                filled(user.committee_name) &&
                filled(user.designation)
            );
        case "family-user":
            return (
                filled(user.phone) &&
                filled(user.temple_id) &&
                filled(user.village) &&
                filled(user.district) &&
                filled(user.postal_code) &&
                filled(user.address) &&
                filled(user.nic)
            );
        default:
            return false;
    }
};

/** The names of the fields still missing, for the banner and the portal's summary. */
export const missingProfileFields = (user: Parameters<typeof profileIsComplete>[0]): string[] => {
    const filled = (value: unknown) => String(value ?? "").trim().length > 0;

    switch (user.role) {
        case "temple-admin":
            return [filled(user.phone) ? null : "phone", filled(user.designation) ? null : "designation"].filter(
                (field): field is string => field !== null
            );
        case "committee-member":
            return [
                filled(user.phone) ? null : "phone",
                filled(user.temple_id) ? null : "templeCode",
                filled(user.village) ? null : "village",
                filled(user.district) ? null : "district",
                filled(user.committee_name) ? null : "committee",
                filled(user.designation) ? null : "designation",
            ].filter((field): field is string => field !== null);
        case "family-user":
            return [
                filled(user.phone) ? null : "phone",
                filled(user.temple_id) ? null : "templeCode",
                filled(user.village) ? null : "village",
                filled(user.district) ? null : "district",
                filled(user.postal_code) ? null : "postalCode",
                filled(user.address) ? null : "address",
                filled(user.nic) ? null : "nic",
            ].filter((field): field is string => field !== null);
        default:
            return ["role"];
    }
};
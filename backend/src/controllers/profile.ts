import type {Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import * as User from "../models/User.js";
import {comparePassword, hashPassword, validatePassword} from "../utils/password.js";
import ApiError from "../utils/errors.js";

/*
 * The Settings page - everything a signed-in person may change about themselves.
 *
 *   GET   /api/profile                the profile as the page edits it
 *   PATCH /api/profile                name, phone, and (for a family user) the address block
 *   POST  /api/profile/password       current password + new password
 *   PATCH /api/profile/preferences    language and the notification switches
 *
 * The account is always the one in the JWT. There is no id in any of these paths or bodies, so one
 * person can never edit another, and the fields a person may not choose (role, status, email
 * verification) are simply not in the patch.
 */

/** The same rule the temple form uses: digits, spaces and dashes, with an optional leading +. */
const PHONE_PATTERN = /^\+?[0-9\s-]{9,}$/;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The profile the Settings page draws. Never includes the password hash. */
const profileOf = (row: User.UserRow, preferences: User.Preferences) => ({
    ...User.publicUser(row),
    preferences,
});

const load = async (req: AuthedRequest) => {
    if (!req.user?.id) throw ApiError.unauthorized("Sign in again to open your settings.");
    const row = await User.findById(req.user.id);
    if (!row) throw ApiError.notFound("This account no longer exists.");
    return row;
};

/** GET /api/profile */
export const get = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const preferences = await User.readPreferences(row.id);
    res.json({success: true, profile: profileOf(row, preferences)});
};

/** PATCH /api/profile */
export const update = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors: Record<string, string> = {};

    /* The name is required, so a blank field is an error rather than a silent no-op. */
    const firstName = text(body.firstName);
    const lastName = text(body.lastName);
    if (!firstName) errors.firstName = "First name is required.";
    else if (firstName.length > 100) errors.firstName = "First name must be 100 characters or fewer.";
    if (!lastName) errors.lastName = "Last name is required.";
    else if (lastName.length > 100) errors.lastName = "Last name must be 100 characters or fewer.";

    const phone = text(body.phone);
    if (!phone) errors.phone = "Phone number is required.";
    else if (!PHONE_PATTERN.test(phone)) errors.phone = "Phone number must be at least 9 digits, and may start with +.";

    /*
     * The address block only exists for a family user - the other roles have no such columns in
     * use - so it is read only when it was sent, and only for that role.
     */
    const isFamily = row.role === "family-user";
    const address = isFamily ? text(body.address) : "";
    const village = isFamily ? text(body.village) : "";
    const district = isFamily ? text(body.district) : "";
    const postalCode = isFamily ? text(body.postalCode) : "";
    if (isFamily && postalCode && !/^[0-9]{4,10}$/.test(postalCode)) {
        errors.postalCode = "Postal code must be 4 to 10 digits.";
    }
    if (isFamily && body.email && text(body.email).toLowerCase() !== row.email.toLowerCase()) {
        errors.email = "The email address cannot be changed here. Ask the office to move the account.";
    }

    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);

    const updated = await User.updateOwnProfile(row.id, {
        first_name: firstName,
        last_name: lastName,
        phone,
        ...(isFamily
            ? {
                address: address || null,
                village: village || null,
                district: district || null,
                postal_code: postalCode || null,
            }
            : {}),
    });
    if (!updated) throw ApiError.notFound("This account no longer exists.");

    const preferences = await User.readPreferences(updated.id);
    res.json({success: true, message: "Profile saved.", profile: profileOf(updated, preferences)});
};

/** POST /api/profile/password */
export const changePassword = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

    const errors: Record<string, string> = {};
    if (!currentPassword) errors.currentPassword = "Enter your current password.";
    if (!newPassword) errors.newPassword = "Choose a new password.";
    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);

    /* The policy from utils/password.ts, reported one rule per message. */
    const rules = validatePassword(newPassword);
    if (rules.length > 0) throw ApiError.badRequest("Validation failed.", {newPassword: rules[0]});

    const correct = await comparePassword(currentPassword, row.password_hash);
    if (!correct) {
        throw new ApiError(400, "The current password is not right.", {
            code: "WRONG_PASSWORD",
            errors: {currentPassword: "That is not your current password."},
        });
    }
    if (currentPassword === newPassword) {
        throw ApiError.badRequest("Validation failed.", {
            newPassword: "Choose a password you have not used here before.",
        });
    }

    await User.setPassword(row.id, await hashPassword(newPassword));
    res.json({success: true, message: "Password changed."});
};

/** PATCH /api/profile/preferences */
export const updatePreferences = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors: Record<string, string> = {};
    const patch: Partial<User.Preferences> = {};

    if ("language" in body) {
        const language = text(body.language);
        if (language !== "en" && language !== "si") errors.language = "Language must be en or si.";
        else patch.language = language;
    }
    for (const key of ["emailUpdates", "danaReminders", "smsAlerts"] as const) {
        if (!(key in body)) continue;
        if (typeof body[key] !== "boolean") errors[key] = `${key} must be true or false.`;
        else patch[key] = body[key] as boolean;
    }

    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);
    if (Object.keys(patch).length === 0) {
        throw ApiError.badRequest("Nothing to save. Send at least one preference.");
    }

    const preferences = await User.writePreferences(row.id, patch);
    res.json({success: true, message: "Preferences saved.", preferences});
};
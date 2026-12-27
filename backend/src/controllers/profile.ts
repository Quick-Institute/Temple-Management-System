import type {Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import * as User from "../models/User.js";
import {comparePassword, hashPassword, validatePassword} from "../utils/password.js";
import {destroyFile, uploadFile} from "../services/uploads.js";
import ApiError from "../utils/errors.js";
import {normalisePhone, PHONE_MESSAGE} from "../utils/phone.js";
import {readPreferencesPatch} from "../utils/notificationPreferences.js";
import * as PlatformSettings from "../models/PlatformSettings.js";

/*
 * The Settings page - everything a signed-in person may change about themselves.
 *
 *   GET   /api/profile                the profile as the page edits it
 *   PATCH /api/profile                name, phone, and (for a family user) the address block
 *   POST  /api/profile/password       current password + new password
 *   PATCH /api/profile/preferences    language and the notification switches
 *   POST  /api/profile/avatar         upload a new picture (JPG/PNG/WebP, 5 MB), old one destroyed
 *   DELETE /api/profile/avatar        remove the picture, destroyed on Cloudinary as well
 *
 * The picture is stored on Cloudinary. The credentials come from .env (CLOUDINARY_CLOUD_NAME,
 * CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET); the *folder* it is filed under does not - it comes from
 * the UPLOAD_KINDS entry in services/uploads.ts, so every section keeps its own folder in code.
 *
 * The account is always the one in the JWT. There is no id in any of these paths or bodies, so one
 * person can never edit another, and the fields a person may not choose (role, status, email
 * verification) are simply not in the patch.
 */

/** The same rule the temple form uses: digits, spaces and dashes, with an optional leading +. */

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The profile the Settings page draws. Never includes the password hash. */
const profileOf = (row: User.UserRow, preferences: User.Preferences, avatar: User.Avatar) => ({
    ...User.publicUser(row),
    avatarUrl: avatar.url,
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
    const [preferences, avatar] = await Promise.all([User.readPreferences(row.id), User.readAvatar(row.id)]);
    res.json({success: true, profile: profileOf(row, preferences, avatar)});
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

    /* Ten digits, and no other account may hold them - the same rule as registration. */
    const phoneInput = text(body.phone);
    const phone = normalisePhone(phoneInput);
    if (!phoneInput) errors.phone = "Phone number is required.";
    else if (!phone) errors.phone = PHONE_MESSAGE;
    else if (phone !== (row.phone ?? "")) {
        const clash = await User.findByPhone(phone, row.id);
        if (clash && clash.id !== row.id) {
            errors.phone = "This phone number is already registered to another account.";
        }
    }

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
        phone: phone as string,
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

    const [preferences, avatar] = await Promise.all([
        User.readPreferences(updated.id),
        User.readAvatar(updated.id),
    ]);
    res.json({success: true, message: "Profile saved.", profile: profileOf(updated, preferences, avatar)});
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

    /* The policy the Super Administrator configured, reported one rule per message. */
    const rules = validatePassword(newPassword, await PlatformSettings.passwordPolicy());
    if (rules.length > 0) throw ApiError.badRequest("Validation failed.", {newPassword: rules[0]});

    /*
     * An account created by Google has no password at all. Asking for "the current one" would be a
     * dead end, so it is sent to the reset link, which sets the first one. Only accounts that have a
     * password reach the comparison below.
     */
    if (!row.password_hash) {
        throw new ApiError(
            409,
            "This account signs in with Google and has no password yet. Use the password-reset link to set one, then change it here.",
            {code: "PASSWORD_NOT_SET"}
        );
    }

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

/*
 * PATCH /api/profile/preferences
 *
 * The language, and the notification matrix: four kinds of notice (`announcements`, `events`,
 * `dana`, `account`) against the two channels the proposal allows (`bell`, `email`). Any subset may
 * be sent - the page saves one switch at a time - and the validation lives in
 * utils/notificationPreferences so the doc, the dispatcher and this endpoint read the same shape.
 */
export const updatePreferences = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const {patch, errors} = readPreferencesPatch(body);

    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);
    if (!patch.language && !patch.notices) {
        throw ApiError.badRequest("Nothing to save. Send the language or at least one switch.");
    }

    const preferences = await User.writePreferences(row.id, patch);
    res.json({success: true, message: "Preferences saved.", preferences});
};

/* ---------------------------------------------------------------------------
 * Profile picture
 * ------------------------------------------------------------------------- */

/**
 * POST /api/profile/avatar - multipart, one field: `file`.
 *
 * multer has already refused anything that is not a JPEG/PNG/WebP or is over 5 MB.
 *
 * The order matters: the new picture is uploaded first, and only when Cloudinary has answered is the
 * previous one destroyed and the row rewritten. A failed upload therefore leaves the account exactly
 * as it was - no window where somebody has no picture because a request died half-way.
 */
export const uploadAvatar = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const file = (req as AuthedRequest & { file?: Express.Multer.File }).file;

    if (!file) {
        throw ApiError.badRequest("Choose a picture to upload.", {file: "Choose a picture to upload."});
    }

    /* Filed under temple-management/avatar - the folder is decided by the code, not by the request. */
    const stored = await uploadFile("avatar", {
        buffer: file.buffer,
        mimetype: file.mimetype,
        size: file.size,
        originalname: file.originalname,
    });

    const previous = await User.setAvatar(row.id, {url: stored.url, publicId: stored.publicId});

    /* The old asset is only worth a destroy call once the new one is safely stored. */
    if (previous.publicId) void destroyFile(previous.publicId);

    const [preferences, avatar] = await Promise.all([User.readPreferences(row.id), User.readAvatar(row.id)]);
    res.status(201).json({
        success: true,
        message: "Picture updated.",
        profile: profileOf(row, preferences, avatar),
    });
};

/** DELETE /api/profile/avatar - clears the row and destroys the asset on Cloudinary. */
export const deleteAvatar = async (req: AuthedRequest, res: Response) => {
    const row = await load(req);
    const previous = await User.setAvatar(row.id, {url: null, publicId: null});

    let destroyed = false;
    if (previous.publicId) destroyed = await destroyFile(previous.publicId);

    const [preferences, avatar] = await Promise.all([User.readPreferences(row.id), User.readAvatar(row.id)]);
    res.json({
        success: true,
        message: destroyed || !previous.publicId
            ? "Picture removed."
            : "Picture removed here; Cloudinary could not be reached.",
        profile: profileOf(row, preferences, avatar),
    });
};

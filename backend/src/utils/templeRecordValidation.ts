/**
 * Validation for the temple information pages.
 *
 * The rules are the same ones `temple.add.tsx` runs in the browser - name, type, village, district,
 * phone and chief incumbent are required, an email must look like an email, a phone must be digits
 * with an optional leading +, `established` must be a four-digit year, and every seating row that
 * has a value must be a whole number. The server is the authority: the browser check can be skipped.
 *
 * Every invalid field is reported at once, under the same names the form uses, so a page can
 * highlight them together.
 */

export type TempleRecordInput = {
    name?: unknown;
    type?: unknown;
    typeOther?: unknown;
    established?: unknown;
    chiefIncumbent?: unknown;
    description?: unknown;
    address?: unknown;
    village?: unknown;
    gnDivision?: unknown;
    dsDivision?: unknown;
    district?: unknown;
    province?: unknown;
    postalCode?: unknown;
    phone?: unknown;
    phoneAlt?: unknown;
    email?: unknown;
    website?: unknown;
    landExtent?: unknown;
    facilities?: unknown;
    danaSessions?: unknown;
    capacity?: unknown;
    banking?: unknown;
};

export type CapacityInput = { id?: string; label?: string; seats?: string };

export type CleanTempleRecord = {
    name: string;
    type: string;
    /** The free text typed when `type` is "Other"; null for every other type. */
    typeOther: string | null;
    established: string | null;
    chiefIncumbent: string;
    description: string | null;
    address: string | null;
    village: string;
    gnDivision: string | null;
    dsDivision: string | null;
    district: string;
    province: string | null;
    postalCode: string | null;
    phone: string;
    phoneAlt: string | null;
    email: string | null;
    website: string | null;
    landExtent: string | null;
    facilities: string[];
    danaSessions: string[];
    capacity: { label: string; seats: string }[];
    banking: { bank: string; branch: string; accountName: string; accountNumber: string };
};

export const TEMPLE_TYPES = [
    "Maha Viharaya",
    "Purana Viharaya",
    "Pirivena",
    "Dharmayathanaya",
    "Len Viharaya",
    "Other",
] as const;

const PHONE_PATTERN = /^\+?[0-9\s-]{9,}$/;
const YEAR_PATTERN = /^(18|19|20)\d{2}$/;
const EMAIL_MAX_LENGTH = 255;
const HAS_WHITESPACE = /\s/;

/** Same linear check the registration form uses - no pattern that can backtrack. */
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

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const nullable = (value: unknown): string | null => {
    const trimmed = text(value);
    return trimmed ? trimmed : null;
};

/** A list of non-empty strings, trimmed; anything else becomes []. */
const stringList = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value.map((item) => text(item)).filter((item) => item.length > 0);
};

const capacityRows = (value: unknown): { label: string; seats: string }[] => {
    if (!Array.isArray(value)) return [];
    return value.map((row) => ({
        label: text((row as CapacityInput)?.label),
        seats: text((row as CapacityInput)?.seats),
    }));
};

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string> };

/**
 * Validates a create body, or - with `partial` - only the fields an update actually sent.
 * Required rules apply to partial updates too: sending `{"name": ""}` is still an error, while
 * leaving `name` out entirely means "do not touch it".
 */
export const validateTempleRecord = (
    body: TempleRecordInput,
    options: { partial?: boolean } = {}
): ValidationResult<Partial<CleanTempleRecord>> => {
    const partial = options.partial === true;
    const errors: Record<string, string> = {};
    const value: Partial<CleanTempleRecord> = {};

    /** In a partial update, a field that was not sent is skipped entirely. */
    const sent = (key: keyof TempleRecordInput): boolean => !partial || key in body;

    if (sent("name")) {
        const name = text(body.name);
        if (!name) errors.name = "Temple name is required.";
        else if (name.length > 255) errors.name = "Temple name must be 255 characters or fewer.";
        else value.name = name;
    }

    const other = sent("type") && text(body.type) === "Other";

    if (sent("type")) {
        const type = text(body.type);
        if (!type) errors.type = "Temple type is required.";
        else if (!TEMPLE_TYPES.includes(type as never))
            errors.type = `Type must be one of: ${TEMPLE_TYPES.join(", ")}.`;
        else value.type = type;
    }

    /* Any type other than "Other" keeps no custom text, so an old value cannot linger. */
    if (sent("type") && text(body.type) !== "Other") {
        value.typeOther = null;
    } else if (sent("typeOther")) {
        const typeOther = text(body.typeOther);
        if (typeOther.length > 60) errors.typeOther = "Temple type must be 60 characters or fewer.";
        else value.typeOther = nullable(typeOther);
    }

    /* "Other" needs its own wording. A description also counts, so bodies written before
       `typeOther` existed still validate. */
    if (other) {
        const typeOther = "typeOther" in body ? text(body.typeOther) : "";
        const description = "description" in body ? text(body.description) : "";
        if (!typeOther && !description) {
            errors.typeOther = "Describe the temple type when you choose Other.";
        }
    }

    if (sent("description")) value.description = nullable(body.description);

    if (sent("chiefIncumbent")) {
        const chiefIncumbent = text(body.chiefIncumbent);
        if (!chiefIncumbent) errors.chiefIncumbent = "Chief incumbent is required.";
        else value.chiefIncumbent = chiefIncumbent;
    }

    if (sent("village")) {
        const village = text(body.village);
        if (!village) errors.village = "Village is required.";
        else value.village = village;
    }

    if (sent("district")) {
        const district = text(body.district);
        if (!district) errors.district = "District is required.";
        else value.district = district;
    }

    if (sent("phone")) {
        const phone = text(body.phone);
        if (!phone) errors.phone = "Phone number is required.";
        else if (!PHONE_PATTERN.test(phone))
            errors.phone = "Phone number must be at least 9 digits, and may start with +.";
        else value.phone = phone;
    }

    if (sent("phoneAlt")) {
        const phoneAlt = text(body.phoneAlt);
        if (phoneAlt && !PHONE_PATTERN.test(phoneAlt))
            errors.phoneAlt = "Alternate phone number must be at least 9 digits, and may start with +.";
        else value.phoneAlt = nullable(phoneAlt);
    }

    if (sent("email")) {
        const email = text(body.email);
        if (email && !isValidEmail(email)) errors.email = "Enter a valid email address.";
        else value.email = nullable(email);
    }

    if (sent("established")) {
        const established = text(body.established);
        if (established && !YEAR_PATTERN.test(established))
            errors.established = "Established year must be four digits, e.g. 1892.";
        else value.established = nullable(established);
    }

    if (sent("postalCode")) {
        const postalCode = text(body.postalCode);
        if (postalCode && !/^\d{5}$/.test(postalCode)) errors.postalCode = "Postal code must be 5 digits.";
        else value.postalCode = nullable(postalCode);
    }

    /* Optional text fields: written only when they were sent. */
    for (const key of ["address", "gnDivision", "dsDivision", "province", "website", "landExtent"] as const) {
        if (sent(key)) value[key] = nullable(body[key]);
    }

    if (sent("facilities")) value.facilities = stringList(body.facilities);
    if (sent("danaSessions")) value.danaSessions = stringList(body.danaSessions);

    if (sent("capacity")) {
        const capacity = capacityRows(body.capacity);
        if (capacity.some((row) => row.seats && !/^\d+$/.test(row.seats)))
            errors.capacity = "Seats must be a whole number.";
        else value.capacity = capacity;
    }

    if (sent("banking")) {
        const bank = (body.banking ?? {}) as Record<string, unknown>;
        value.banking = {
            bank: text(bank.bank),
            branch: text(bank.branch),
            accountName: text(bank.accountName),
            accountNumber: text(bank.accountNumber),
        };
    }

    if (Object.keys(errors).length > 0) return {ok: false, errors};
    return {ok: true, value};
};

/** Co-Administrator body: name, role, email and phone; phone and reference are optional. */
export type CleanCoAdmin = {
    role: string;
    name: string;
    email: string;
    phone: string | null;
    reference: string | null;
    status: "Active" | "Invited" | "Suspended";
};

export const CO_ADMIN_STATUSES = ["Active", "Invited", "Suspended"] as const;

/**
 * PATCH body for a Co-Administrator: only the keys that are sent are validated and written, so
 * `{ "status": "Suspended" }` changes the status and leaves the name, role and email alone.
 */
export const validateCoAdminPatch = (
    body: Record<string, unknown>
): ValidationResult<Partial<CleanCoAdmin>> & { keys: string[] } => {
    const errors: Record<string, string> = {};
    const value: Partial<CleanCoAdmin> = {};
    const sent = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
    const keys: string[] = [];

    if (sent("role")) {
        keys.push("role");
        const role = text(body.role);
        if (!role) errors.role = "Designation is required.";
        else value.role = role;
    }

    if (sent("name")) {
        keys.push("name");
        const name = text(body.name);
        if (!name) errors.name = "Name is required.";
        else value.name = name;
    }

    if (sent("email")) {
        keys.push("email");
        const email = text(body.email).toLowerCase();
        if (!email) errors.email = "Email is required.";
        else if (!isValidEmail(email)) errors.email = "Enter a valid email address.";
        else value.email = email;
    }

    if (sent("phone")) {
        keys.push("phone");
        const phone = text(body.phone);
        if (phone && !PHONE_PATTERN.test(phone))
            errors.phone = "Phone number must be at least 9 digits, and may start with +.";
        else value.phone = nullable(phone);
    }

    if (sent("reference")) {
        keys.push("reference");
        value.reference = nullable(body.reference);
    }

    if (sent("status")) {
        keys.push("status");
        const status = text(body.status);
        if (!CO_ADMIN_STATUSES.includes(status as never))
            errors.status = `Status must be one of: ${CO_ADMIN_STATUSES.join(", ")}.`;
        else value.status = status as CleanCoAdmin["status"];
    }

    if (Object.keys(errors).length > 0) return {ok: false, errors, keys};
    return {ok: true, value, keys};
};

export const validateCoAdmin = (body: Record<string, unknown>): ValidationResult<CleanCoAdmin> => {
    const errors: Record<string, string> = {};

    const role = text(body.role);
    const name = text(body.name);
    const email = text(body.email).toLowerCase();
    const phone = text(body.phone);
    const status = text(body.status) || "Active";

    if (!role) errors.role = "Designation is required.";
    if (!name) errors.name = "Name is required.";
    if (!email) errors.email = "Email is required.";
    else if (!isValidEmail(email)) errors.email = "Enter a valid email address.";
    if (phone && !PHONE_PATTERN.test(phone))
        errors.phone = "Phone number must be at least 9 digits, and may start with +.";
    if (!CO_ADMIN_STATUSES.includes(status as never))
        errors.status = `Status must be one of: ${CO_ADMIN_STATUSES.join(", ")}.`;

    if (Object.keys(errors).length > 0) return {ok: false, errors};

    return {
        ok: true,
        value: {
            role,
            name,
            email,
            phone: nullable(phone),
            reference: nullable(body.reference),
            status: status as CleanCoAdmin["status"],
        },
    };
};
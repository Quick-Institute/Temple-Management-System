/**
 * Every list the registration forms offer, in one place.
 *
 * The three React forms (frontend/src/pages/auth/auth.register.tsx) draw their dropdowns from
 * `frontend/src/data/temples.ts` and their own constants. They are mirrored here so the API
 * validates against the same set, and so `GET /api/registration/options` can hand the frontend a
 * single source of truth later.
 *
 * Keep the two sides in step: if a designation or district changes in the frontend, change it here.
 */

/* ------------------------------- roles ------------------------------- */

export const REGISTRATION_ROLES = [
    "temple-admin",
    "committee-member",
    "family-user",
] as const;

export type RegistrationRole = (typeof REGISTRATION_ROLES)[number];

/** The value both dropdowns use for "my answer is not listed". */
export const OTHER = "Other";

/* ---------------------------- designations --------------------------- */

/** Temple admin: what authority the person registers with. */
export const ADMIN_DESIGNATIONS = [
    "Chief Incumbent Monk",
    "Authorized Religious Representative",
    "Designated Technical Administrator",
] as const;

/** Committee member: their post inside the committee. */
export const COMMITTEE_DESIGNATIONS = [
    "President",
    "Vice-President",
    "Secretary",
    "Assistant Secretary",
    "Treasurer",
    "Committee Member",
] as const;

/* ----------------------------- committees ---------------------------- */

export const COMMITTEES = [
    "Dayaka Sabhawa",
    "Event or Programme Committee",
] as const;

/* ------------------------------ districts ---------------------------- */

export type District = { en: string; si: string };

/** The 25 districts, English and Sinhala, in the order the frontend lists them. */
export const DISTRICTS: District[] = [
    {en: "Ampara", si: "අම්පාර"},
    {en: "Anuradhapura", si: "අනුරාධපුර"},
    {en: "Badulla", si: "බදුල්ල"},
    {en: "Batticaloa", si: "මඩකලපුව"},
    {en: "Colombo", si: "කොළඹ"},
    {en: "Galle", si: "ගාල්ල"},
    {en: "Gampaha", si: "ගම්පහ"},
    {en: "Hambantota", si: "හම්බන්තොට"},
    {en: "Jaffna", si: "යාපනය"},
    {en: "Kalutara", si: "කළුතර"},
    {en: "Kandy", si: "මහනුවර"},
    {en: "Kegalle", si: "කෑගල්ල"},
    {en: "Kilinochchi", si: "කිලිනොච්චි"},
    {en: "Kurunegala", si: "කුරුණෑගල"},
    {en: "Mannar", si: "මන්නාරම"},
    {en: "Matale", si: "මාතලේ"},
    {en: "Matara", si: "මාතර"},
    {en: "Monaragala", si: "මොණරාගල"},
    {en: "Mullaitivu", si: "මුලතිව්"},
    {en: "Nuwara Eliya", si: "නුවරඑළිය"},
    {en: "Polonnaruwa", si: "පොළොන්නරුව"},
    {en: "Puttalam", si: "පුත්තලම"},
    {en: "Ratnapura", si: "රත්නපුර"},
    {en: "Trincomalee", si: "ත්‍රිකුණාමලය"},
    {en: "Vavuniya", si: "වවුනියාව"},
];

export const DISTRICT_NAMES_EN = DISTRICTS.map((district) => district.en);

const fold = (value: string) => value.trim().toLocaleLowerCase("en");

/**
 * Accepts a district in English or Sinhala, any casing, and returns the English name to store.
 * Returns undefined when it is not one of the 25.
 */
export function canonicalDistrict(value: string): string | undefined {
    const wanted = fold(value);
    if (!wanted) return undefined;
    const match = DISTRICTS.find(
        (district) => fold(district.en) === wanted || district.si === value.trim()
    );
    return match?.en;
}

/** Sinhala name for a stored English district, for responses that want both. */
export function districtSinhala(english: string): string | null {
    return DISTRICTS.find((district) => district.en === english)?.si ?? null;
}

/* --------------------------- password policy ------------------------- */

export const PASSWORD_POLICY = {
    minLength: 8,
    maxLength: 64,
    requireLowercase: true,
    requireUppercase: true,
    requireNumber: true,
    requireSymbol: true,
    allowSpaces: false,
} as const;

/* ------------------------- fields per role --------------------------- */

/**
 * Exactly what each form submits, so the API contract is readable without opening the React code.
 * `required` lists every mandatory key; `optional` the conditional ones ("Other" text).
 */
export const ROLE_FIELDS: Record<
    RegistrationRole,
    { required: string[]; conditional: string[] }
> = {
    "temple-admin": {
        required: [
            "role",
            "firstName",
            "lastName",
            "email",
            "phone",
            "designation",
            "password",
            "confirmPassword",
            "agreedToTerms",
        ],
        conditional: ["designationOther (required when designation is Other)"],
    },
    "committee-member": {
        required: [
            "role",
            "firstName",
            "lastName",
            "email",
            "phone",
            "templeName",
            "templeCode",
            "village",
            "district",
            "committee",
            "designation",
            "password",
            "confirmPassword",
            "agreedToTerms",
        ],
        conditional: [
            "committeeOther (required when committee is Other)",
            "designationOther (required when designation is Other)",
        ],
    },
    "family-user": {
        required: [
            "role",
            "firstName",
            "lastName",
            "email",
            "phone",
            "templeName",
            "templeCode",
            "nic",
            "address",
            "village",
            "district",
            "postalCode",
            "password",
            "confirmPassword",
            "agreedToTerms",
        ],
        conditional: [],
    },
};

/** Where each role's form lives in the frontend, for the options endpoint. */
export const ROLE_PATHS: Record<RegistrationRole, string> = {
    "temple-admin": "/register/admin",
    "committee-member": "/register/committeemember",
    "family-user": "/register/familyuser",
};
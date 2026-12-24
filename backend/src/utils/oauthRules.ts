import ApiError from "./errors.js";

/*
 * The decisions that decide who a provider sign-in may become - Google or Facebook, the rules do not
 * differ between them.
 *
 * They live in one file, with no database and no HTTP in sight, because they are the part that must
 * not drift: a provider proves *who* somebody is, never *what they may do*. Every rule the proposal
 * makes about roles, approval and account status is applied here, in one place, and tested directly.
 */

/** The only role a provider can never produce. Super Administrator is appointed, not self-declared. */
export const PRIVILEGED_ROLES = ["super-admin"] as const;

/** What a new account may choose on the profile-completion portal. */
export const SIGNUP_ROLES = ["temple-admin", "committee-member", "family-user"] as const;

export type SignupRole = (typeof SIGNUP_ROLES)[number];

export const isPrivilegedRole = (role: string): boolean =>
    (PRIVILEGED_ROLES as readonly string[]).includes(role);

/**
 * Narrows an untrusted role.
 *
 * A request asking for `super-admin` is not quietly downgraded - it is refused, and the refusal says
 * why, so an attempt is visible in the logs rather than silently absorbed.
 */
export const assertSignupRole = (value: unknown): SignupRole => {
    const role = typeof value === "string" ? value.trim() : "";
    if (isPrivilegedRole(role)) {
        throw new ApiError(403, "A provider sign-in cannot create or grant a privileged role.", {
            code: "ROLE_NOT_ASSIGNABLE",
        });
    }
    if (!(SIGNUP_ROLES as readonly string[]).includes(role)) {
        throw ApiError.badRequest("Validation failed.", {
            role: "Choose one of: temple-admin, committee-member, family-user.",
        });
    }
    return role as SignupRole;
};

/**
 * The account state a role starts in.
 *
 * A Temple Admin applicant is `pending` until Quick Solutions (PVT) Ltd. approves it - the same rule
 * the public registration form follows, and the reason the approval queue exists. The other two roles
 * keep the table's own default.
 */
export const initialStatusFor = (role: SignupRole): string | undefined =>
    role === "temple-admin" ? "pending" : undefined;

/** True when the account must wait for approval before it can use the system. */
export const roleNeedsApproval = (role: string, status: string): boolean =>
    role === "temple-admin" && status === "pending";

/* ------------------------------------------------------------------ names */

/**
 * Splits what the provider said into the two columns `public.users` keeps.
 *
 * Both providers send a first and a last name for most accounts, but a single-word display name is
 * allowed by both. In that case the surname stays empty and the completion portal asks for it - it is
 * the one field we genuinely cannot obtain, and inventing one would be worse than asking.
 */
export const splitProviderName = (claims: {
    name?: string;
    given_name?: string;
    family_name?: string;
}): { firstName: string; lastName: string } => {
    const given = (claims.given_name ?? "").trim();
    const family = (claims.family_name ?? "").trim();

    if (given || family) {
        return {firstName: given || family, lastName: family && given ? family : ""};
    }

    const full = (claims.name ?? "").trim().replace(/\s+/g, " ");
    if (!full) return {firstName: "", lastName: ""};

    const parts = full.split(" ");
    if (parts.length === 1) return {firstName: parts[0], lastName: ""};
    return {firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1]};
};

/* ---------------------------------------------------------------- linking */

export type ProviderLinkRow = { providerAccountId: string } | undefined;
export type ProviderUserRow = { id: string; email: string } | undefined;

export type ProviderAccountDecision =
    | { action: "sign-in"; providerAccountId: string }
    | { action: "create" }
    | { action: "link-required" };

/**
 * What to do with a verified provider identity.
 *
 *   - the provider account is already linked -> sign in as that user (the normal case);
 *   - nobody has that email                  -> create an account;
 *   - somebody already has that email        -> ask them to prove they own the account first.
 *
 * The last case is deliberate. Matching email strings is not proof of ownership: an address can be
 * created at a domain somebody else controls, and an unverified provider email is refused before this
 * point anyway. Auto-linking on the string alone would hand one person's temple records to whoever
 * registers that address at the provider first.
 *
 * `providerLabel` only changes the wording of the refusal, never the decision.
 */
export const decideProviderAccount = (input: {
    providerAccountId: string;
    accountForSubject: ProviderLinkRow;
    userByEmail: ProviderUserRow;
    linkForThatUser: ProviderLinkRow;
    providerLabel?: string;
}): ProviderAccountDecision => {
    if (input.accountForSubject) {
        return {
            action: "sign-in",
            providerAccountId: input.accountForSubject.providerAccountId,
        };
    }

    if (!input.userByEmail) return {action: "create"};

    if (
        input.linkForThatUser &&
        input.linkForThatUser.providerAccountId !== input.providerAccountId
    ) {
        /* That account already signs in with a different identity of this provider. Changing it is a
           support action, not something a second login may do. */
        const label = input.providerLabel ?? "provider";
        throw new ApiError(
            409,
            `This account is already linked to a different ${label} account. Sign in with that one, or ask Quick Solutions (PVT) Ltd. to reset the link.`,
            {code: "OAUTH_ACCOUNT_ALREADY_LINKED"}
        );
    }

    return {action: "link-required"};
};

/* -------------------------------------------------------------- returnTo */

/**
 * Only a path inside this application may be used as a landing spot after sign-in.
 *
 * Without this, `returnTo=https://evil.example` would turn the callback into an open redirect that
 * arrives with a fresh session attached.
 */
export const safeReturnTo = (value: unknown): string | null => {
    const path = typeof value === "string" ? value.trim() : "";
    if (!path) return null;
    if (!path.startsWith("/")) return null;
    /* "//host" and "/\host" are read as protocol-relative URLs by browsers. */
    if (path.startsWith("//") || path.startsWith("/\\")) return null;
    if (path.includes("://")) return null;
    return path;
};
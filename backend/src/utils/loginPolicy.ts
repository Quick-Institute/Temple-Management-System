import ApiError from "./errors.js";

export type LoginAccountState = {
    role: string;
    status: string;
    email_verified: boolean | null;
};

/** Validate login eligibility without changing the account or its stored credentials. */
export const loginPolicy = (user: LoginAccountState): { pendingApproval: boolean } => {
    if (user.status === "suspended") {
        throw new ApiError(403, "This account is suspended. Contact Quick Solutions (PVT) Ltd.", {
            code: "ACCOUNT_SUSPENDED",
        });
    }

    if (user.status === "rejected") {
        throw new ApiError(
            403,
            "This registration was rejected. Check the reason in the email from Quick Solutions (PVT) Ltd., or register again.",
            {code: "ACCOUNT_REJECTED"}
        );
    }

    if (user.status === "inactive" || user.status === "deactivated") {
        throw new ApiError(403, "This account is inactive. Contact your temple administrator.", {
            code: "ACCOUNT_INACTIVE",
        });
    }

    if (user.email_verified === false) {
        throw new ApiError(403, "Confirm your email address before signing in.", {
            code: "EMAIL_NOT_VERIFIED",
        });
    }

    return {pendingApproval: user.role === "temple-admin" && user.status === "pending"};
};
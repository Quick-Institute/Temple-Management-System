import type {NextFunction, Request, Response} from "express";
import {sessionTtlLabel, verify} from "../utils/tokens.js";
import {findById} from "../models/User.js";

export type AuthedRequest = Request & {
    user?: { id: string; email: string; role: string; temple_id?: string | null };
};

/*
 * A Temple Admin signs in as soon as they register, and Quick Solutions (PVT) Ltd. approves the account
 * afterwards. Until it does, the account may look at itself and sign out - nothing else. The check
 * lives here rather than on a screen, so a pending account cannot reach an operation by typing a
 * URL or by calling the API directly.
 */
const PENDING_ALLOWED = [
    /^\/auth\/me$/,
    /^\/auth\/logout$/,
    /^\/profile(\/|$)/,
    /^\/auth\/change-password$/,
    /* A Temple Admin who signed in with Google finishes the details the office reviews. */
    /^\/auth\/profile-completion$/,
];

const normalise = (path: string) => path.replace(/^\/api(?=\/)/, "").replace(/\/+$/, "") || "/";

/**
 * Requires `Authorization: Bearer <token>`.
 * The token is the one /auth/login returns; it carries the user id, email and role.
 */
export const auth = async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

    if (!token) {
        res.status(401).json({
            success: false,
            message: "Missing Authorization: Bearer <token> header.",
        });
        return;
    }

    let payload: { sub: string; email: string; role: string };

    try {
        payload = verify(token);
    } catch (error) {
        /* Three failures look alike from the outside, so each gets its own message. */
        const name = (error as Error).name;
        const message =
            name === "TokenExpiredError"
                ? `Session token expired. Sign in again to get a fresh one - sessions last ${sessionTtlLabel()}.`
                : token.split(".").length !== 3
                    ? "The Authorization header must carry the JWT from the Register response (three dot-separated parts), not the email confirmation token."
                    : "Token rejected by this server. It must be signed with the JWT_SECRET currently set in backend/.env - register again after changing that value.";

        res.status(401).json({success: false, message, code: name});
        return;
    }

    req.user = {id: payload.sub, email: payload.email, role: payload.role};
    //Proposal FR-09: backend must know which temple this user belongs to.
    try {
        const me = await findById(payload.sub);
        req.user.temple_id = (me as any)?.temple_id ?? null;
    } catch {
        req.user.temple_id = null;
    }

    /*
     * The role in the token can be stale: the office may have approved the account since it was
     * issued. The status is read from the row, so approval takes effect without a new sign-in.
     */
    if (payload.role === "temple-admin") {
        try {
            const user = await findById(payload.sub);

            if (user && user.status === "pending") {
                const path = normalise((req.originalUrl ?? req.url).split("?")[0]);

                if (!PENDING_ALLOWED.some(pattern => pattern.test(path))) {
                    res.status(403).json({
                        success: false,
                        message:
                            "Your account is waiting for approval from Quick Solutions (PVT) Ltd. You can sign in and view your account, but no other operation is available until it is approved.",
                        code: "ACCOUNT_PENDING_APPROVAL",
                    });
                    return;
                }
            }
        } catch {
            /* A status lookup that fails must not lock a working account out of the system. */
        }
    }

    next();
};

/**
 * Attaches `req.user` when the caller sends a valid token, and never rejects.
 *
 * Some routes have always been reachable without a token, so requiring one outright would break
 * them. Where a route only needs to know *who* is asking for one particular decision (for example
 * "may this caller mint a Super Administrator?"), this is enough.
 */
export const identify = async (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

    if (token) {
        try {
            const payload = verify(token);
            req.user = {id: payload.sub, email: payload.email, role: payload.role};
        } catch {
            /* An unusable token is simply no identity here; `auth` is what rejects. */
        }
    }

    next();
};
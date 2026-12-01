import type {NextFunction, Request, Response} from "express";
import {verify} from "../utils/tokens.js";

export type AuthedRequest = Request & {
    user?: { id: string; email: string; role: string };
};

/**
 * Requires `Authorization: Bearer <token>`.
 * The token is the one /auth/register returns; it carries the user id, email and role.
 */
export const auth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

    if (!token) {
        res.status(401).json({
            success: false,
            message: "Missing Authorization: Bearer <token> header.",
        });
        return;
    }

    try {
        const payload = verify(token);
        req.user = {id: payload.sub, email: payload.email, role: payload.role};
        next();
    } catch (error) {
        /* Three failures look alike from the outside, so each gets its own message. */
        const name = (error as Error).name;
        const message =
            name === "TokenExpiredError"
                ? "Session token expired. Send the Register request again to get a fresh one - tokens last 7 days."
                : token.split(".").length !== 3
                    ? "The Authorization header must carry the JWT from the Register response (three dot-separated parts), not the email confirmation token."
                    : "Token rejected by this server. It must be signed with the JWT_SECRET currently set in backend/.env - register again after changing that value.";

        res.status(401).json({success: false, message, code: name});
    }
};
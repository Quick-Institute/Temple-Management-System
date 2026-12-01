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
    } catch {
        res.status(401).json({
            success: false,
            message: "Invalid or expired token.",
        });
    }
};
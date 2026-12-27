import type {Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import ApiError from "../utils/errors.js";
import * as Dashboard from "../services/dashboard.service.js";

const caller = (req: AuthedRequest) => {
    if (!req.user) throw ApiError.unauthorized("Please sign in again.");
    return req.user;
};

/** GET /api/dashboard/family */
export const family = async (req: AuthedRequest, res: Response) => {
    const user = caller(req);
    if (user.role !== "family-user") throw new ApiError(403, "This dashboard is for family accounts.");
    res.json({success: true, data: await Dashboard.familyDashboard(user.id, user.email)});
};

/** GET /api/dashboard/temple?templeId= - Temple Admin and Co-Administrator. */
export const temple = async (req: AuthedRequest, res: Response) => {
    const user = caller(req);
    const requested = typeof req.query.templeId === "string" ? req.query.templeId : undefined;
    const scope = await Dashboard.resolveDashboardTemple(user.id, user.email, user.role, requested);
    res.json({success: true, data: await Dashboard.templeDashboard(user.id, scope)});
};

/** GET /api/dashboard/super-admin */
export const superAdmin = async (req: AuthedRequest, res: Response) => {
    if (caller(req).role !== "super-admin") throw new ApiError(403, "Only the Super Administrator can see this.");
    res.json({success: true, data: await Dashboard.superAdminDashboard()});
};

import type {Request, Response} from "express";
import * as Temple from "../models/Temple.js";
import ApiError from "../utils/errors.js";

/** GET /api/temples */
export const list = async (_req: Request, res: Response) => {
    const temples = await Temple.list();
    res.json({
        success: true,
        count: temples.length,
        temples: temples.map(Temple.publicTemple),
    });
};

/** GET /api/temples/:code - case-insensitive, e.g. /api/temples/smb-vih-0042 */
export const one = async (req: Request, res: Response) => {
    const temple = await Temple.findByCode(String(req.params.code));
    if (!temple) throw ApiError.notFound("Temple not found.");

    res.json({success: true, temple: Temple.publicTemple(temple)});
};
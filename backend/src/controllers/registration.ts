import type {Request, Response} from "express";
import * as Temple from "../models/Temple.js";
import * as PlatformSettings from "../models/PlatformSettings.js";
import {
    ADMIN_DESIGNATIONS,
    COMMITTEE_DESIGNATIONS,
    COMMITTEES,
    DISTRICTS,
    OTHER,
    REGISTRATION_ROLES,
    ROLE_FIELDS,
    ROLE_PATHS,
} from "../utils/registrationOptions.js";

/**
 * GET /api/registration/options
 *
 * Everything the three registration forms need: roles (+ frontend path and required fields), every
 * dropdown list with the "Other" entry, the 25 districts in both languages, the password policy and
 * the temples a committee member or family user can join.
 *
 * The frontend keeps its own copies of these lists, so this is additive - it is here so the forms
 * can be driven from the API later without touching the backend again.
 */
export const options = async (_req: Request, res: Response) => {
    const temples = await Temple.list();

    res.json({
        success: true,
        roles: REGISTRATION_ROLES.map((role) => ({
            key: role,
            path: ROLE_PATHS[role],
            ...ROLE_FIELDS[role],
            needsTemple: role !== "temple-admin",
        })),
        designations: {
            templeAdmin: [...ADMIN_DESIGNATIONS, OTHER],
            committeeMember: [...COMMITTEE_DESIGNATIONS, OTHER],
        },
        committees: [...COMMITTEES, OTHER],
        districts: DISTRICTS,
        /* The live policy, so the form's checklist and the server agree on the minimum length. */
        passwordPolicy: await PlatformSettings.passwordPolicy(),
        temples: temples.map(Temple.publicTemple),
    });
};

/** GET /api/registration/districts - just the 25 districts, both languages. */
export const districts = async (_req: Request, res: Response) => {
    res.json({success: true, count: DISTRICTS.length, districts: DISTRICTS});
};
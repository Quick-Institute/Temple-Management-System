/*
 * Vercel serverless entry point.
 *
 * Vercel does not keep a process alive, so nothing here calls app.listen(): the built Express app
 * (dist/app.js, produced by `npm run build`) is handed straight to the platform. Every request hits
 * this function; the URL path is untouched, so Express sees /api/auth/login exactly as it does
 * locally.
 *
 *   buildCommand : npm run build        -> src/**  becomes  dist/**
 *   rewrites     : every path          -> /api/index
 *
 * The database is Supabase, reached over SSL through their pooler - see src/config/database.ts.
 * ensureDB() runs once per cold start, so a wrong DATABASE_URL is logged here instead of turning into
 * a mystery 500 on the first sign-in attempt.
 */
import app from "../dist/app.js";
import {ensureDB} from "../dist/config/database.js";

export default async function handler(request, response) {
    try {
        await ensureDB();
    } catch (error) {
        console.error("Could not reach PostgreSQL:", error.message);
        response.statusCode = 503;
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({
            success: false,
            message: "The API cannot reach its database right now. Check DATABASE_URL in the Vercel project settings.",
        }));
        return;
    }

    return app(request, response);
}
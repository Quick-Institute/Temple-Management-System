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
 *
 * The import is dynamic and inside try/catch on purpose. A top-level `import app from "../dist/app.js"`
 * that fails to resolve (missing file in the bundle, missing native module, a config file that throws
 * on load) kills the function before any of our code runs, and all the caller sees is Vercel's opaque
 * "FUNCTION_INVOCATION_FAILED". Importing lazily turns that into a readable 500 with the real reason
 * in both the response and the log.
 */
let booted;

function boot() {
    if (!booted) {
        booted = (async () => {
            const [appModule, dbModule] = await Promise.all([
                import("../dist/app.js"),
                import("../dist/config/database.js"),
            ]);
            return {app: appModule.default, ensureDB: dbModule.ensureDB};
        })();
        // A failed boot must not be cached, so a later request retries instead of replaying the error.
        booted.catch(() => {
            booted = undefined;
        });
    }
    return booted;
}

function json(response, statusCode, body) {
    response.statusCode = statusCode;
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(body));
}

export default async function handler(request, response) {
    let api;

    try {
        api = await boot();
    } catch (error) {
        console.error("The API failed to start:", error);
        const detail = error instanceof Error ? error.message : String(error);
        json(response, 500, {
            success: false,
            message: "The API failed to start. Check the function log for the stack trace.",
            // Set BOOT_DEBUG=false once the deployment is healthy to keep internals out of responses.
            ...(process.env.BOOT_DEBUG === "false" ? {} : {detail}),
        });
        return;
    }

    try {
        await api.ensureDB();
    } catch (error) {
        console.error("Could not reach PostgreSQL:", error.message);
        json(response, 503, {
            success: false,
            message: "The API cannot reach its database right now. Check DATABASE_URL in the Vercel project settings."
                + (process.env.BOOT_DEBUG === "false" ? "" : ` (${error.message})`),
        });
        return;
    }

    return api.app(request, response);
}
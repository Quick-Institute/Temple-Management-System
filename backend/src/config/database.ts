import "dotenv/config";
import {Pool, type PoolConfig} from "pg";

/**
 * The one PostgreSQL pool for the backend. Runtime queries resolve only against public.
 *
 * Local:
 *   postgresql://postgres:YOUR_PASSWORD@localhost:5432/temple_management
 *
 * Supabase (the hosted database): paste the connection string from
 * Project Settings > Database > Connection string. Use the POOLER host for the API
 * (aws-0-ap-south-1.pooler.supabase.com:6543) - the direct host is IPv6-only and serverless
 * functions cannot reach it.
 */

const connectionString = process.env.DATABASE_URL ?? "";

/*
 * Supabase (and every hosted Postgres) refuses a plain-text connection. The URL usually carries
 * `?sslmode=require`, but a pooler URL pasted without it must still be encrypted, so the host is
 * checked as well. DB_SSL lets a deployment force the decision either way.
 *
 * rejectUnauthorized is false because Supabase signs with its own CA, which is not in Node's bundle;
 * the alternative is shipping their certificate, which changes with every project.
 */
const remoteHost = /supabase\.(co|com)|neon\.tech|render\.com|railway\.app|amazonaws\.com/i.test(connectionString);
const sslRequired =
    process.env.DB_SSL === "true" ||
    (process.env.DB_SSL !== "false" && (/sslmode=(require|verify-ca|verify-full)/i.test(connectionString) || remoteHost));

const config: PoolConfig = {
    connectionString,
    /* Unqualified legacy queries are resolved against the sole application schema. */
    options: "-c search_path=public",
    /* A serverless function should hold one or two connections, not ten: the pooler is shared. */
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? 10_000),
    ...(sslRequired ? {ssl: {rejectUnauthorized: false}} : {}),
};

const pool = new Pool(config);

pool.on("error", (error: Error) => {
    console.error("Unexpected PostgreSQL error:", error);
});

let connected: Promise<Pool> | undefined;

/**
 * Called before listening (src/server.ts) and once per cold start on Vercel (api/index.mjs), so a bad
 * DATABASE_URL fails fast and loudly instead of turning into a 500 on the first request.
 */
export async function connectDB() {
    const {rows} = await pool.query("SELECT current_database() AS database");
    console.log(`PostgreSQL connected: ${rows[0].database}${sslRequired ? " (ssl)" : ""}`);
    return pool;
}

/** One connection attempt per process; a failure is not cached, so the next request retries. */
export const ensureDB = async (): Promise<Pool> => {
    if (!connected) {
        connected = connectDB().catch((error) => {
            connected = undefined;
            throw error;
        });
    }
    return connected;
};

export default pool;

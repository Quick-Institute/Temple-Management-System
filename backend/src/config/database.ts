import "dotenv/config";
import {Pool} from "pg";

/**
 * The one PostgreSQL pool for the backend: the admin module and the registration module both use it.
 *
 * DATABASE_URL points at the local database, e.g.
 *   postgresql://postgres:YOUR_PASSWORD@localhost:5432/temple_management
 */
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
});

pool.on("error", (error: Error) => {
    console.error("Unexpected PostgreSQL error:", error);
});

/** Called by src/server.ts before listening, so a bad DATABASE_URL fails fast and loudly. */
export async function connectDB() {
    const {rows} = await pool.query("SELECT current_database() AS database");
    console.log(`PostgreSQL connected: ${rows[0].database}`);
    return pool;
}

export default pool;
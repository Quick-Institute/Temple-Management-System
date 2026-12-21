import "dotenv/config";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

try {
  const result = await pool.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position",
    ["public", "users"]
  );
  console.log(result.rows.map(row => row.column_name).join("\n"));
} catch (error) {
  console.error(error.message);
} finally {
  await pool.end();
}

// Creates all tables. Safe to re-run.  Usage: npm run db:migrate
import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pool } from "../src/lib/db";

async function main() {
  const sql = readFileSync(join(__dirname, "..", "db", "schema.sql"), "utf8");
  await pool().query(sql);
  console.log("✓ schema applied");
  await pool().end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

// GET /api/health — quick check that the app and the database are up (used after each deploy).
import { connection } from "next/server";
import { query } from "@/lib/db";

export async function GET() {
  await connection(); // always run at request time, never serve a cached build-time result
  try {
    const [row] = await query<{ restaurants: number; dishes: number }>(
      "SELECT (SELECT count(*)::int FROM restaurants) AS restaurants, (SELECT count(*)::int FROM dishes) AS dishes",
    );
    return Response.json({ ok: true, db: "up", ...row });
  } catch (err) {
    console.error("health check failed", err);
    return Response.json({ ok: false, db: "down" }, { status: 503 });
  }
}

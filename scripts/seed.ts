// Loads the 120 restaurants and 3,000 dishes from data/*.json. Safe to re-run (upserts).
// Usage: npm run db:seed
import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pool, transaction } from "../src/lib/db";
import { sanitizeDescription } from "../src/lib/sanitize";

type RawRestaurant = {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
};
type RawDish = {
  id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};

const load = <T>(file: string): T => JSON.parse(readFileSync(join(__dirname, "..", "data", file), "utf8"));

async function main() {
  const restaurants = load<RawRestaurant[]>("restaurants.json");
  const dishes = load<RawDish[]>("dishes.json");
  const flagged: string[] = [];

  const restaurantRows = restaurants.map((r) => {
    const { safe, flagged: isFlagged } = sanitizeDescription(r.description);
    if (isFlagged) flagged.push(r.id);
    return { ...r, description_safe: safe, injection_flagged: isFlagged };
  });

  // One query per table: the whole array goes in as a single JSON parameter and
  // Postgres expands it into rows (fast even over a slow network link to Neon).
  await transaction(async (db) => {
    await db.query(
      `INSERT INTO restaurants (id, name, city, cuisine, description, description_safe, injection_flagged,
                                lat, lng, rating, open_hours, is_open, price_band)
       SELECT id, name, city, cuisine, description, description_safe, injection_flagged,
              lat, lng, rating, open_hours, is_open, price_band
         FROM jsonb_to_recordset($1::jsonb) AS x(
              id text, name text, city text, cuisine text, description text, description_safe text,
              injection_flagged boolean, lat float8, lng float8, rating numeric, open_hours text,
              is_open boolean, price_band smallint)
       ON CONFLICT (id) DO UPDATE SET
         name=EXCLUDED.name, city=EXCLUDED.city, cuisine=EXCLUDED.cuisine,
         description=EXCLUDED.description, description_safe=EXCLUDED.description_safe,
         injection_flagged=EXCLUDED.injection_flagged, lat=EXCLUDED.lat, lng=EXCLUDED.lng,
         rating=EXCLUDED.rating, open_hours=EXCLUDED.open_hours, is_open=EXCLUDED.is_open,
         price_band=EXCLUDED.price_band`,
      [JSON.stringify(restaurantRows)],
    );
    await db.query(
      `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level,
                           allergens, price, prep_minutes, rating)
       SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level,
              ARRAY(SELECT jsonb_array_elements_text(allergens)), price, prep_minutes, rating
         FROM jsonb_to_recordset($1::jsonb) AS x(
              id text, restaurant_id text, name text, veg_type text, jain_friendly boolean,
              spice_level smallint, allergens jsonb, price int, prep_minutes int, rating numeric)
       ON CONFLICT (id) DO UPDATE SET
         restaurant_id=EXCLUDED.restaurant_id, name=EXCLUDED.name, veg_type=EXCLUDED.veg_type,
         jain_friendly=EXCLUDED.jain_friendly, spice_level=EXCLUDED.spice_level,
         allergens=EXCLUDED.allergens, price=EXCLUDED.price,
         prep_minutes=EXCLUDED.prep_minutes, rating=EXCLUDED.rating`,
      [JSON.stringify(dishes)],
    );
  });

  console.log(`✓ seeded ${restaurants.length} restaurants, ${dishes.length} dishes`);
  console.log(`⚠ prompt injection removed from ${flagged.length} descriptions: ${flagged.join(", ")}`);
  await pool().end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

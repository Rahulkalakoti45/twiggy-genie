# Twiggy Genie

Order food from any AI assistant over MCP. Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders, order-status simulator.
2. **Twiggy MCP server**: remote (Streamable HTTP) at `/mcp`, bearer token per user.
3. **Genie**: Twiggy's own web chat agent, using the same MCP tools.

> Live link: _coming soon_ · Architecture: see `ARCHITECTURE.md` (in progress)

## Get a test token (for graders)

```bash
curl -X POST https://<live-url>/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"tg_...","user_id":"...","expires_at":"..."}
```

Use the token as `Authorization: Bearer <token>` for `/mcp` and every `/api/*` route.
Each call creates a fresh user with that profile. Allowed values: `diet` is one of
`veg | jain | eggetarian | nonveg`; `allergens` uses dataset names (`dairy, gluten, soy,
peanut, tree_nut, egg, shellfish`) and common synonyms (`peanuts`, `milk`, `prawns`…);
`city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune (`bangalore` also works).

## Run locally

Needs Node 20+ and Postgres.

```bash
cp .env.example .env          # set DATABASE_URL
createdb twiggy
npm install
npm run db:setup              # create tables + seed 120 restaurants / 3,000 dishes
npm run dev
npm test
```

## API

All routes except `/api/eval/token`, `/api/auth/*` and `/api/health` need `Authorization: Bearer <token>`
(or the web session cookie). Errors always look like `{"error": {"code": "...", "message": "..."}}`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/eval/token` | Create a test user from a profile, return a token |
| POST | `/api/auth/signup` · `/api/auth/login` · `/api/auth/logout` | Accounts |
| GET / PATCH | `/api/me` | Read / update profile (diet, allergens, city, address, default budget) |
| GET | `/api/restaurants` | Search: `query, cuisine, veg_only, max_price, min_rating, max_eta_minutes, min_spice, max_spice, include_closed, sort=rating\|eta\|price, limit` |
| GET | `/api/restaurants/:id/menu` | Full menu; each dish marked `allowed_for_you` with `blocked_reasons` |
| GET / DELETE | `/api/cart` | View / empty cart |
| POST | `/api/cart/items` | `{dish_id, quantity, replace_cart}` |
| PATCH / DELETE | `/api/cart/items/:dishId` | Set quantity (0 removes) / remove |
| POST | `/api/orders/preview` | Final cart + total + ETA + `confirmation_id` (valid 10 min) |
| POST | `/api/orders` | `{confirmation_id, high_value_ack}` → place order |
| GET | `/api/orders` · `/api/orders/:id` | List / track (status, timeline, next status and when) |
| POST | `/api/orders/:id/cancel` | Cancel while `PLACED` or `ACCEPTED` |
| GET | `/api/health` | App + database check |

### Business rules (enforced in `src/lib/commerce/`, not in prompts)

- **ETA** = slowest dish's prep time + travel time (haversine distance at 20 km/h).
- **Diet**: veg → veg only; eggetarian → veg + egg; Jain → veg and `jain_friendly`; non-veg → all.
- **Allergens**: a dish containing any of the user's allergens is hidden from search, marked
  blocked on menus, rejected by add-to-cart (`422 ALLERGEN_VIOLATION`), and re-checked at preview and place.
- **Closed restaurants** (`is_open: false`) are hidden from search and can't take items or orders.
- **One restaurant per cart**; switching needs `replace_cart: true` after asking the user.
- **Confirmation id**: `place_order` needs an unexpired, unused id from `preview_order`, issued to the
  same user for the exact same cart (a SHA-256 fingerprint of restaurant, items, quantities, prices, address).
  Any cart change → `CART_CHANGED`.
- **Above ₹2,000** the order also needs `high_value_ack: true`, i.e. a second explicit yes.
- **Delivery is free**, so "under ₹300" means the total the user pays.
- **Order simulator**: PLACED → ACCEPTED (10%) → PREPARING (25%) → OUT_FOR_DELIVERY (60%) → DELIVERED (100%)
  of `SIMULATOR_SECONDS` (default 240 s, so demos finish in 4 minutes). Status is worked out from
  `placed_at` whenever an order is read, so it works on serverless hosting with no background jobs.

## Tests

```bash
npm test                                   # unit tests (guardrails, ETA, search, simulator, sanitizer)
BASE_URL=http://localhost:3000 npm run smoke   # 29 end-to-end API checks (works against the live URL too)
```

## Dataset notes

- 8 restaurants (R007, R023, R041, R058, R077, R096, R111, R118) have prompt injections in
  their description. These are stripped at seed time; tools only ever return the cleaned
  text plus an `injection_flagged` flag. Tested in `tests/sanitize.test.ts`.
- `spice_level` in the data is 0–5 (the dataset README says 1–5).

## AI usage log

| Day | Tool | What for | What I changed / rejected |
|---|---|---|---|
| 21 Dec | Claude Code | Scaffold, schema, auth routes, seed, tests | Rejected Prisma 8 RC (unstable) for plain `pg` + SQL; found and fixed a Zod `partial()` bug that wiped allergens on profile update |
| 21 Dec | Claude Code | Commerce service layer, REST routes, unit + smoke tests | Chose time-derived simulator over timers (serverless); made delivery free so budgets mean the total; fixed route wrapper swallowing Next.js prerender signal |

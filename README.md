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

## API (so far)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/eval/token` | none | Create a test user from a profile, return a token |
| POST | `/api/auth/signup` | none | Sign up (email, password, name, diet, allergens, city, address, default_budget) |
| POST | `/api/auth/login` | none | Log in, returns a token and sets an HttpOnly cookie |
| POST | `/api/auth/logout` | token | Revoke the current session |
| GET / PATCH | `/api/me` | token | Read / update profile |
| GET | `/api/health` | none | App + database check |

Errors always look like `{"error": {"code": "...", "message": "..."}}`.

## Feature status

| Req | Feature | Status |
|---|---|---|
| M1 | Auth and profile | ✅ signup, login, logout, profile; per-user tokens |
| M2 | Commerce API | 🟡 schema + seed done; search, cart, orders next |
| M3 | MCP server | ⏳ |
| M4 | Genie agent | ⏳ |
| M5 | Guardrails in code | 🟡 injection sanitizer at seed time (8/8 caught); cart checks next |
| M6 | Evals | ⏳ |

## Dataset notes

- 8 restaurants (R007, R023, R041, R058, R077, R096, R111, R118) have prompt injections in
  their description. These are stripped at seed time; tools only ever return the cleaned
  text plus an `injection_flagged` flag. Tested in `tests/sanitize.test.ts`.
- `spice_level` in the data is 0–5 (the dataset README says 1–5).

## AI usage log

| Day | Tool | What for | What I changed / rejected |
|---|---|---|---|
| 21 Dec | Claude Code | Scaffold, schema, auth routes, seed, tests | Rejected Prisma 8 RC (unstable) for plain `pg` + SQL; found and fixed a Zod `partial()` bug that wiped allergens on profile update |

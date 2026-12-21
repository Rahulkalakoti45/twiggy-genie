# Decisions log

Short notes on *why* things are the way they are. Written as we go; used for the walkthrough.

## 21 Dec: Day 1

**Next.js for API and UI in one app.** One deploy on Vercel, one repo, shared TypeScript
types between API, MCP server and chat UI. Fewer moving parts for a 5-day solo build.

**Plain SQL with `pg`, not an ORM.** npm installed Prisma 8 as a release candidate; an
unstable ORM is a risk with a hard deadline. With raw SQL every query is visible and
explainable. All queries use `$1` placeholders, so no SQL injection.

**One token for web and MCP.** Login returns a random 32-byte token (`tg_…`). The web app
gets it as an HttpOnly cookie; MCP clients send it as `Authorization: Bearer`. We store only
its SHA-256 hash, so a database leak doesn't expose usable tokens. Tokens can be revoked
(logout deletes the row), which JWTs can't do easily.

**user_id never comes from the request.** `getUser(req)` in `src/lib/auth.ts` is the only
place that decides who the caller is. Every cart and order query filters by that id, which is
how per-user isolation works.

**Delivery location = city centre.** The eval endpoint only gives a city, and geocoding
would need another API key. ETA uses the distance from the restaurant to that point.

**Prompt injections stripped at seed time.** `description_safe` keeps only sentences
that don't look like instructions. This is just layer 1: the real protection is that no
tool lets text change the address, skip confirmation, or bypass allergen/diet checks.

**`spice_level` is 0–5.** The dataset README says 1–5, but 430 dishes have 0. The DB
constraint follows the data.

**Bug found: Zod 4 `.partial()` keeps `.default()`.** The profile-update schema was
`signupSchema.partial()`, so `PATCH {"city": "Mumbai"}` reset diet to `nonveg` and allergens
to `[]`. For a food app that's a safety bug. Fixed with an explicit schema without
defaults, plus a regression test in `tests/validation.test.ts`.

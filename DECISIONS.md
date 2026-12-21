# Decisions log

Short notes on *why* things are the way they are. Written as we go; used for the walkthrough.

## 21 Dec: foundation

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

## 21 Dec (later): commerce API

**One service layer, two front doors.** All business rules live in `src/lib/commerce/`.
REST routes and (Day 3) MCP tools are thin wrappers over it. A guardrail can't be
skipped by calling a different door, because both reach the same functions.

**Guardrails at every step, not one.** Unsafe dishes are hidden from search, marked
blocked on menus, rejected by add-to-cart, and re-checked at preview AND place. Re-checking
matters: the user may change their profile after filling the cart.

**Confirmation id = fingerprint of what the user saw.** preview_order stores a SHA-256 hash
of restaurant + dishes + quantities + prices + address. place_order recomputes it inside a
transaction with the confirmation row locked (`FOR UPDATE`). So: no id → refused;
another user's id → not found; expired → refused; used → refused; cart changed → refused;
two simultaneous calls → only one wins. The LLM can't talk its way past any of this.

**₹2,000 rule is a second flag, not a second id.** Above ₹2,000, place_order also needs
`high_value_ack: true`, which the agent may only send after the user confirms the amount
again. Simple to explain, and the server enforces it.

**Simulator derives status from time.** Vercel functions stop between requests, so a
`setInterval` loop would die. Each stage starts at a fixed fraction of `SIMULATOR_SECONDS`
after `placed_at`; reading an order catches it up and writes timeline events with their
scheduled times. An optimistic `UPDATE … WHERE status = old` stops duplicate events.
Trade-off: status only changes when someone looks; that's fine because tracking is
exactly when someone looks.

**Cancel only before PREPARING.** Once the kitchen starts cooking, cancelling wastes food,
the same rule real apps use.

**Free delivery.** Intents say "under ₹300" and expect `max_total: 300`. With a delivery fee
the agent would pick a ₹290 dish and still break the budget. Free delivery keeps "budget"
meaning one number.

**Opening hours are informational.** The dataset README says `is_open: false` restaurants
must not take orders; that is enforced. `open_hours` is shown but not enforced, so that
graders' tests don't fail just because they run at a certain time of day.

**Search filters in TypeScript, not SQL.** One city = 20 restaurants, 500 dishes. Loading
them and filtering in a pure function (`filterCatalogue`) makes every rule unit-testable
against the real dataset.

**Bug found: route wrapper swallowed Next.js's prerender signal.** At build time Next.js
tries to prerender GET routes; my `try/catch` caught its internal "bail out" error. Fixed
by calling `await connection()` before the try, which marks all per-user routes dynamic.

## 21 Dec (evening): MCP server

**Official SDK, web-standard transport.** `WebStandardStreamableHTTPServerTransport` takes a
Web `Request` and returns a `Response`, which is exactly what a Next.js route handler has. No
Express needed.

**Stateless + JSON responses.** Each request builds a new `McpServer` bound to the user from
the bearer token, answers with JSON, and closes. No session map in memory (serverless
instances come and go), no long SSE streams to time out. Trade-off: no server-initiated
notifications over MCP; live order updates for Genie will use a separate endpoint.

**The user comes from the token, never from tool arguments.** No tool takes a `user_id`.
That's what makes per-user isolation impossible to get wrong from the client side.

**Tools are thin wrappers.** Each tool calls the same `src/lib/commerce` function as the REST
route. Guardrails can't drift between the two.

**Errors are results, not crashes.** A blocked dish returns `isError: true` with a code
(`ALLERGEN_VIOLATION`, `CONFIRMATION_INVALID`, …) and a message saying what to do next, so the
model can recover ("that has peanuts, here's a safe alternative") instead of failing.

**Output schemas are enforced.** The SDK validates each successful result against the tool's
`outputSchema`, and MCP clients validate again. Tested in `scripts/mcp-smoke.ts`.

**Server instructions repeat the rules, but the rules don't depend on them.** The
instructions tell the model that restaurant text is data and to wait for "yes". That
helps a well-behaved model; the code-level checks stop a badly-behaved one.

**Extra tools.** `update_cart_item` makes "make it two" a single call, not
remove-and-add; `list_orders` enables "your usual"; `get_profile` lets the agent explain
why a dish was blocked.

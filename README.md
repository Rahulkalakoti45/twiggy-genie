# Twiggy Genie

Order food from any AI assistant over MCP. Three pieces:

1. **Twiggy Commerce API**: restaurants, menus, carts, orders, order-status simulator.
2. **Twiggy MCP server**: remote (Streamable HTTP) at `/mcp`, bearer token per user.
3. **Genie**: Twiggy's own web chat agent, using the same MCP tools.

> Live link: **https://twiggy-genie-umber.vercel.app** · Architecture: [`ARCHITECTURE.md`](ARCHITECTURE.md) · Decisions and what went wrong: [`DECISIONS.md`](DECISIONS.md)

[![Watch the demo: a group order on a laptop and a friend's phone](docs/demo.jpg)](https://youtu.be/hkrW4LqRcuM)

**[Watch the demo](https://youtu.be/hkrW4LqRcuM)** (2:46): an order in Genie, the same tools inside the Claude app, a blocked allergy that stays blocked, a friend ordering
from a phone, and eight attacks on the live server. Recorded on the live site; some waiting time is shortened.

## Try it

**In a hurry?** [Try to break it](https://twiggy-genie-umber.vercel.app/break-it): eight real attacks on the MCP server, run live from your browser, with every request and answer.

Open the live link and pick a guest profile (no account needed), or log in with a test account.
All three use the password `twiggy-demo-2026`:

| Email | Diet | Allergies | City |
|---|---|---|---|
| `veg@twiggy.example` | veg | peanut | Bengaluru |
| `jain@twiggy.example` | jain | none | Mumbai |
| `nonveg@twiggy.example` | nonveg | shellfish | Chennai |

The chat streams, shows every tool call (click one for its raw input and output), and keeps the cart and
the order tracker live beside it. "Use your own AI" creates a token and shows how to connect Claude or Cursor.

## Get a test token (for graders)

```bash
curl -X POST https://twiggy-genie-umber.vercel.app/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# → {"token":"tg_...","user_id":"...","expires_at":"..."}
```

Use the token as `Authorization: Bearer <token>` for `/mcp` and every `/api/*` route.
Each call creates a fresh user with that profile. Allowed values: `diet` is one of
`veg | jain | eggetarian | nonveg`; `allergens` uses dataset names (`dairy, gluten, soy,
peanut, tree_nut, egg, shellfish`) and common synonyms (`peanuts`, `milk`, `prawns`…);
`city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune (`bangalore` also works).

## MCP server

Endpoint: `https://twiggy-genie-umber.vercel.app/mcp` (Streamable HTTP, stateless, JSON responses).
Auth: `Authorization: Bearer <token>` (get one from `/api/eval/token` above, or log in).

| Tool | What it does |
|---|---|
| `search_restaurants` | Filters: query, dishes (several at once: who has them all, or where each is sold), cuisine, veg_only, max_price, min_rating, max_eta_minutes, min/max_spice, sort. Only returns dishes safe for the user |
| `get_menu` | Full menu; each dish has `allowed_for_you` + `blocked_reasons` |
| `add_to_cart` | Refuses diet/allergen violations, closed restaurants, mixing restaurants |
| `view_cart` | Items, total, ETA, over-budget flag |
| `preview_order` | Final summary + `confirmation_id` (10 min, tied to this exact cart) |
| `place_order` | Needs that `confirmation_id`; above ₹2,000 also `high_value_ack: true` |
| `track_order` | Status, timeline, next status and when (no id = latest order) |
| `cancel_order` | Only while PLACED / ACCEPTED |
| `get_usual` | The order the user repeats most (or the last one), checked against today's menu, diet and allergies |
| `group_order` | Open, check or close a group order: a link for friends, who joined, what each owes |
| `update_cart_item`, `clear_cart`, `list_orders`, `get_profile` | Extras for multi-turn edits |

Every tool has typed input **and output** schemas; the SDK validates each result against its schema.
Errors come back as `isError` results with a code, e.g. `{"error":{"code":"ALLERGEN_VIOLATION",...}}`.

### Connect a client

**MCP Inspector:** `npx @modelcontextprotocol/inspector`, choose *Streamable HTTP*, URL `https://twiggy-genie-umber.vercel.app/mcp`,
add header `Authorization: Bearer <token>`, Connect → Tools.

**Cursor** (`~/.cursor/mcp.json`):
```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-umber.vercel.app/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

**Claude (web or desktop):** Plugins → Add → Add custom connector. URL `https://twiggy-genie-umber.vercel.app/mcp`,
sign-in method *API key*, and paste the token (`tg_…`, without the word Bearer). If there is no *API key* choice, pick
*No sign-in* and add the request header `Authorization: Bearer <token>`. Tested on 23 Dec with the Claude desktop app: search, bill, yes, order, tracking.

**Claude Desktop, older versions** (`claude_desktop_config.json`, via the `mcp-remote` bridge, which passes the header):
```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "https://twiggy-genie-umber.vercel.app/mcp", "--header", "Authorization:Bearer ${TWIGGY_TOKEN}"], "env": { "TWIGGY_TOKEN": "<token>" } } } }
```

## Order together

"Start a group order" (in the web app, in the chat, or from Claude through `group_order`) gives a link such as `/g/Ab3…`.
Friends open it without an account, say what they can't eat, and pick dishes. While the group is open:

- **Every rule covers everybody.** The strictest diet and all allergies together apply to search, menus, cart, preview and order, for every client.
- **A late allergy still counts.** If somebody joins after the bill and can't eat something in the cart, the old yes no longer works.
- **One cart, one yes.** Friends change the host's cart, which makes earlier bills invalid. Only the host can order.
- **The bill is split** by who picked what. Everybody sees their own share and follows the delivery on the same page.

## Talk to it

The microphone in the chat takes English, Hinglish, Hindi or Telugu, and a spoken question gets a spoken answer in that language. The browser does the speech
(Chrome, Edge, Safari), so it costs no AI quota; without support, the button isn't shown. A spoken "yes", "हाँ" or "అవును" goes through the same gate as a typed one.
Code understands Hindi and Telugu too, in their own script and in English letters: "मुझे मूंगफली से एलर्जी है" or "naaku pallilu padadu" blocks peanuts
for the rest of the chat.

## Genie agent

`POST /api/chat` with `{"message": "...", "conversation_id": "..."}` streams the reply, including every
tool call. The conversation id comes back in the `x-conversation-id` header. Genie is a normal MCP
client of our own `/mcp`, using the user's own token.

Code, not the model, makes these decisions (`src/lib/genie/gate.ts`):

- **Placing an order.** The model has no `place_order` tool. Code places the order when the user's whole
  message is a "yes" (or "haan ji", "go ahead") right after our own confirmation question.
- **Above ₹2,000.** The first yes gets a second question; only the second yes places the order.
- **"My usual", "same as last time".** Code repeats the past order without the LLM, checks each dish again, and says what it had to leave out.
- **Two dishes nobody sells together.** After the first order, code offers the next one. A yes adds it and shows its own bill. No LLM needed.
- **"No", "cancel it", "nahi", "vaddu"** to a bill or a question. Nothing is ordered and the cart stays. No LLM needed.
- **"Cheapest", "fastest".** Code sorts the search, so the answer is a fact and not a guess.
- **Ask or act.** Nothing concrete to go on ("something nice", or "make it two" with an empty cart) → it
  must ask. Anything concrete → the model acts, and it can't ask two questions in a row.
- **Buttons.** If the model writes a question without buttons, or with buttons about something else, code adds the ones it named.
- **Quantity.** "10 biryanis" stays 10 when the dish has to be replaced.
- **"Under 300".** A preview above the total the user stated is sent back to the model to fix.
  Asking for more later ("make it two"), or saying yes to a dearer dish, is allowed, but the bill points out that it's above that total.
- **Allergies and diet said in chat.** "I'm allergic to soy" applies to every search, menu, cart and preview for
  the rest of the chat, even if it isn't in the profile. It can only make the rules stricter. "Vegan" means vegetarian without dairy and egg.
- **Allergies the menu doesn't list.** The dataset knows seven allergens. For "I'm allergic to mushrooms" nobody can check the food, so every bill
  says that, next to the yes button, and dishes with that food in their name are refused.
- **Cancelling.** `cancel_order` is only available when the user's message is about cancelling.

Five LLMs are tried in order (`GENIE_MODELS`: two from Google and three on Groq, taking turns, each with its own free limit), moving on at once after an error or a rate limit. After 2.5 s of silence the next one starts next to it, and
the first to answer wins. A slow or rate-limited model goes to the back of the line for a minute. If all are rate-limited, Genie waits and tries once more.

```bash
npm run chat -- '{"diet":"veg","allergens":[],"city":"Pune","budget":400}' "order 10 paneer butter masala" "yes" "yes"
```

## Project structure

```
data/              the dataset, unchanged, and the sources of the dish photos
public/dishes/     one photo per dish, in two sizes
db/schema.sql      all tables
src/lib/commerce/  the business rules: catalogue, search, cart, orders, past orders, group orders, guardrails, ETA, order simulator
src/lib/mcp/       the MCP server: 14 thin tools over src/lib/commerce
src/lib/genie/     the agent: gate and intent (what code decides), prompt, tools, options (buttons), models (fallback)
src/lib/*.ts       shared: auth, users, http, db, validation, sanitize
src/app/           routes only: the page, /mcp and /api/*, each a few lines that call src/lib
src/components/    the web app
evals/             the eval script, its judge and saved results
scripts/           database setup, end-to-end checks, a terminal chat
tests/             unit tests
```

The REST API, the MCP server and Genie all go through `src/lib/commerce`, so a rule written once applies everywhere.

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

All routes except `/api/eval/token`, `/api/auth/*`, `/api/groups/:code/*` and `/api/health` need `Authorization: Bearer <token>`
(or the web session cookie). Errors always look like `{"error": {"code": "...", "message": "..."}}`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/eval/token` | Create a test user from a profile, return a token |
| POST | `/api/auth/signup` · `/api/auth/login` · `/api/auth/logout` | Accounts |
| POST | `/api/auth/demo` | Log the browser in as a fresh guest |
| POST | `/api/auth/token` | New bearer token for the logged-in user (for MCP clients) |
| GET / PATCH / DELETE | `/api/me` | Read / update profile (diet, allergens, city, address, default budget) / delete the account with its orders and chats |
| GET | `/api/restaurants` | Search: `query, cuisine, veg_only, max_price, min_rating, max_eta_minutes, min_spice, max_spice, diet, exclude_allergens=soy,egg, include_closed, sort=rating\|eta\|price, limit` |
| GET | `/api/restaurants/:id/menu` | Full menu; each dish marked `allowed_for_you` with `blocked_reasons` |
| GET / DELETE | `/api/cart` | View / empty cart |
| POST | `/api/cart/items` | `{dish_id, quantity, replace_cart}` |
| PATCH / DELETE | `/api/cart/items/:dishId` | Set quantity (0 removes) / remove |
| POST | `/api/orders/preview` | Final cart + total + ETA + `confirmation_id` (valid 10 min) |
| POST | `/api/orders` | `{confirmation_id, high_value_ack}` → place order |
| GET | `/api/orders` · `/api/orders/:id` | List / track (status, timeline, next status and when) |
| GET | `/api/orders/:id/events` | Live status as Server-Sent Events |
| POST | `/api/orders/:id/cancel` | Cancel while `PLACED` or `ACCEPTED` |
| POST / GET / DELETE | `/api/groups` | Open a group order `{name}` / see it with the shared cart / close it |
| GET | `/api/groups/:code` | What everybody with the link sees. No login: the code is the key |
| POST | `/api/groups/:code/join` | `{name, diet, allergens}` → a cookie remembers which friend this is |
| GET / PUT | `/api/groups/:code/menu` · `/api/groups/:code/picks` | Dishes safe for everybody / `{dish_id, quantity}` for this friend |
| POST / GET | `/api/chat` | Talk to Genie (streamed) / reload a conversation with `?id=` |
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
npm run typecheck && npm run lint
npm test                                   # unit tests (guardrails, ETA, search, simulator, sanitizer, Genie's rules, model fallback, rate limits, privacy, groups, the usual)
BASE_URL=http://localhost:3000 npm run smoke   # 47 end-to-end API checks (works against the live URL too)
BASE_URL=http://localhost:3000 npm run smoke:mcp  # 40 checks through a real MCP client
BASE_URL=http://localhost:3000 npm run fuzz       # about 750 broken requests; fails if one of them crashes the server
```

GitHub runs the types, lint, unit tests, build, both end-to-end checks and the fuzz test on every push (`.github/workflows/check.yml`).

## Security, privacy and running it

- **Limits** (`429 TOO_MANY_REQUESTS`): 300 calls a minute per user, 20 chat messages a minute per user, 60 new accounts and 600 group calls a minute per
  address, and 15 minutes' wait after 10 wrong passwords.
- **Passwords** are bcrypt hashes and tokens SHA-256 hashes. Every query is parameterised. A content security policy blocks scripts from other sites (inline scripts are allowed, because Next.js uses them).
- **The AI company** gets the chat, diet, allergies, city, budget and cart, but we never add the name, email or address. `/privacy` says so to users.
- **If a release is bad:** in Vercel, *Deployments* → the last good one → *Promote* brings it back without a new build. The schema only ever adds
  things (`IF NOT EXISTS`), so older code keeps working with it. Every deployment applies it before building (`vercel.json`).
- **If data is lost:** restaurants and dishes come back with `npm run db:setup`. Accounts and orders need Neon's point-in-time restore, which reaches back
  only a short time on the free plan.
- **To see what is wrong:** `/api/health` checks the app and the database, and Vercel's *Logs* show every request and error.

## Evals (M6)

All 40 requests from `data/intents.json` run through Genie end to end: a fresh user each, a scripted person who answers its
questions and says "yes" to the bill, and a real order at the end. The judge (`evals/judge.ts`) looks up every dish that was in
the cart or the order in the raw dataset, so it doesn't rely on Genie's words, on our own guardrails, or on another LLM.

| | Before the fixes (live, 24 Dec) | After (localhost, 24 Dec) | **Live site, 25 Dec** |
|---|---|---|---|
| **Task success** | 38 / 40 (95%) | 40 / 40 | **40 / 40 (100%)** |
| **Constraint violations** (diet, allergen, stated limit, order without a yes) | 0 | 0 | **0** |
| Orders placed | 33 | 33 | 33 (the other 7: 6 should only get a question, 1 has nothing safe under its limit) |
| Tool calls per intent | 4.2 | 4.3 | 4.1 |
| Latency of an AI turn | median 3.2 s, p90 7.0 s | median 3.7 s, p90 6.9 s | median 3.4 s, p90 5.7 s |
| Cost per intent | ₹0 on free tiers, about ₹0.30 at paid prices | the same | the same |
| AI replies that left the user without buttons or a bill | 11 of 57 | 1 of 58 | 1 of 58 |

What failed: "egg fried rice" with an egg allergy got Kung Pao Chicken although an egg-free fried rice was on the menu, and
"order from Spice House 7" (it doesn't exist) ended in an order from a place Genie had never suggested. What we changed, and which
first fix didn't work, is in `DECISIONS.md` (24 Dec). These are single runs, and an LLM varies: failing cases were repeated three times.
The first two runs were answered almost only by Gemini 3.5 Flash-Lite, the live run by 3.5 (41 turns) and 3.1 Flash-Lite (17). When its daily free quota ran out, the backup models scored 8 / 9 on the
hardest requests, also with 0 violations: "egg fried rice" passed 3 of 4 times on them.
The live run on 25 Dec is on the finished version, with "my usual", group orders and voice (`evals/results/live.md`). The same 40 also passed on localhost
while the main model's free quota ran out and backup models took over (`evals/results/final.md`): 40 / 40, 0 violations.
On the way there, ten of the hardest were repeated (`evals/results/hardest.md`): 0 violations, 9 / 10 at first, and the tenth was a gap in the judge, which is now fixed. Repeating #6 also showed a real
search bug ("Dosa Junction 7" found "Dosa Junction 97"); after the fix it passed 8 out of 8 (`evals/results/six.md`). The story is in `DECISIONS.md`.
On 26 Dec a bug hunt changed the rules for limits, allergies and "no". With that code all 40 ran on the live site again: 40 / 40, 0 violations, median 4.5 s, p90 9.3 s
(`evals/results/live-26-dec.md`). It was slower because one backup model hung, so the model order was changed. After that the 12 hardest passed on localhost,
12 / 12 with a p90 of 4.0 s (`evals/results/bug-hunt.md`).
After the later changes on 24 Dec, the eight hardest passed again on the backup models (8 / 8, 0 violations, `evals/results/recheck.md`).
"Success" is strict: the wrong quantity, a silent swap or an untrue "I've added it" all fail.

```bash
npm run eval                                 # all 40 on localhost, about 13 minutes (paced for free LLM limits)
npm run eval -- --ids 12,12,12 --name try    # one case, three times
BASE_URL=https://twiggy-genie-umber.vercel.app npm run eval -- --name live
npm run eval:show -- after 5,12             # read the saved conversations
```

Every conversation is saved in `evals/results/`. Cost uses list prices per million tokens (input/output): Gemini 3.5 Flash-Lite
$0.30/$2.50, Gemini 3.1 Flash-Lite $0.25/$1.50, GPT-OSS 120B on Groq $0.15/$0.60, at ₹90 per dollar.

## Feature status

| Feature | Status |
|---|---|
| M1 auth + profile · M2 commerce API · M3 MCP server | ✅ |
| M4 Genie agent: web chat, tool calls, live cart, preview and yes | ✅ |
| M5 guardrails in code, for the saved profile and for allergies said in chat | ✅ |
| M6 evals: 40 requests end to end, judged against the raw dataset | ✅ |
| G1 streaming + visible tool trace · G3 live order tracking (SSE) | ✅ |
| G2 preference memory: "my usual" from past orders, and saving an allergy said in chat to the profile | ✅ |
| Hinglish, Hindi and Telugu (bonus) | ✅ |
| Group orders by shared link (bonus) | ✅ |
| Voice in and out: English, Hinglish, Hindi, Telugu (bonus) | ✅ in browsers with speech recognition |
| Live attack page `/break-it` | ✅ |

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
| 21 Dec | Claude Code | MCP server, output schemas, MCP client smoke test | Chose stateless JSON mode over sessions/SSE (serverless); kept tools as thin wrappers so guardrails can't diverge between REST and MCP |
| 22 Dec | Claude Code | Genie agent, chat API, model fallback, tests | Took `place_order` away from the model; found in testing that free LLM quotas run out mid-chat, so added a fallback chain and compact tool results |
| 23 Dec | Claude Code | Web app, chat-only allergy rules, live tracking, retry when rate-limited | Made the stated limit a warning when the user later asks for more; moved "spicy" handling from the prompt to the server so every MCP client benefits |
| 23 Dec | Claude Code | Redesigned the web app: drawn dishes, the cart as a thali, dish cards, bill card, moving scooter, an opening page that reacts to typing, petals on ordering | Rejected the first, plainer design and asked for a stronger one |
| 23 Dec | Claude Code | Audit of the whole project, then a real order from the Claude app | Fixed what it showed: a "nuts" allergy missed peanuts, `GET /mcp` answered 200, deliveries looked wrong because they are simulated |
| 24 Dec | Claude Code | Clean-up: one error path for all routes, search split from the catalogue, SQL out of the routes | Asked for a full review of structure and code; behaviour kept, checked with all tests |
| 24 Dec | Claude Code | Eval script, judge and its tests, fixes for what failed | A prompt rule for the egg fried rice failure still failed 2 of 3 runs, so replaced it with a search hint and a button check in code |
| 24 Dec | Claude Code | Chat screen: hidden-dish counts with reasons, picture answers, step line, and a light theme | Rejected the dark green look as not professional enough; asked for a cleaner one |
| 24 Dec | Claude Code | Full check before release: architecture page, limit on wrong passwords, accessibility fixes | Chose an in-memory count over a new table: no database change, and its limits are written down |
| 24 Dec | Claude Code | Compared the project with public launch checklists: rate limits, content security policy, account deletion, privacy page, 404 and error pages, share preview, GitHub checks | Left out what doesn't apply: cookie banner (one login cookie), refund policy (no payments), analytics |
| 25 Dec | Claude Code | "My usual" and group orders by shared link, live eval run | Chose one set of rules for the whole group instead of rules per dish: simpler, and food can be shared safely |
| 25 Dec | Claude Code | New look (brass thali on wine red) and a second review of the day's code | Rejected the light grey look as not good enough |
| 25 Dec | Claude Code | Fuzz test, live attack page, voice, rules in Hindi script | The fuzz test found two crashes (null characters, a broken cookie); both fixed |
| 25 Dec | Claude Code | Telugu, and fixes from a real voice test in Safari | I tested by speaking Telugu: my yes was not understood and Genie asked for one without a button |
| 25 Dec | Claude Code | New design with a real photo for each of the 46 dishes | Rejected the drawn food; chose this one from three mock-ups |
| 25 Dec | Claude Code | Check from zero: fresh clone, every screen, 40 evals, messy conversations | Two more free models as backups, and prices now always come with a real dish name, after a model made one up |
| 26 Dec | Claude Code | About 250 everyday messages through the rules, then messy conversations with the real AI | Asked for one more bug hunt before submitting. It found "under 2k" read as ₹2 and a mushroom allergy ignored without a word; both fixed |
| 26 Dec | Claude Code | Demo video: recorded the live site, edited, first draft of the script | The voice and the Claude app recording are mine. Rejected the first sound mix; it had been cleaned too hard |
| 26 Dec | Claude Code | Full check from zero: fresh clone, 38 screens in five sizes, all 40 evals live | Asked for it before submitting. It found a backup model that hung for 20 s and made replies slow; the model order is changed |

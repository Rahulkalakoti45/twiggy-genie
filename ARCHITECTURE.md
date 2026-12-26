# Architecture

One Next.js app on Vercel, one Postgres database on Neon. Three ways in, one set of rules.

```mermaid
flowchart TB
  web["Web app<br/>src/components"]
  ext["Claude, Cursor, any MCP client"]
  rest["Scripts and graders"]
  friends["Friends with a group link<br/>/g/code, no account"]

  subgraph app["Next.js app on Vercel"]
    chat["POST /api/chat<br/>Genie: gate → prompt → tools<br/>src/lib/genie"]
    mcp["/mcp<br/>14 thin tools<br/>src/lib/mcp"]
    api["/api/*<br/>thin REST routes"]
    core["Business rules<br/>search, cart, orders, guardrails, simulator<br/>src/lib/commerce"]
  end

  llm["LLMs, tried in order<br/>Gemini 3.5 Flash-Lite → Gemini 3.1 Flash-Lite → three models on Groq"]
  db[("Postgres on Neon")]

  web --> chat
  web --> api
  friends -- "cookie per friend" --> api
  ext -- "bearer token" --> mcp
  rest -- "bearer token" --> api
  chat -- "MCP over HTTP, the user's own token" --> mcp
  chat <--> llm
  mcp --> core
  api --> core
  core --> db
```

- **The user always comes from the token**, in `getUser()`. No route or tool accepts a user id. Friends in a group order have no account:
  the random code in the link lets them in, and a cookie says which friend they are. They can change the cart, never order.
- **REST and MCP call the same functions**, so a rule can't exist in one and be missing in the other.
- **Genie is a normal MCP client.** It has no private way in, so what works for Genie works for Claude.

## One order, step by step

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie (code)
  participant L as LLM
  participant M as /mcp and business rules
  U->>G: "dosa under 300"
  G->>G: decide(): ask, act, show the bill, or place?
  G->>L: prompt + live cart + tools, without place_order
  L->>M: search_restaurants, add_to_cart, preview_order
  M-->>G: bill + confirmation_id
  G->>G: over ₹300? against what the user said? → back to the LLM
  G-->>U: bill, and a question written by code
  U->>G: "yes"
  G->>G: whole message is a yes, right after our own question
  G->>M: place_order(confirmation_id), no LLM involved
  M->>M: id unused? not expired? same cart? open? safe?
  M-->>U: order placed, live tracking starts
```

**How it decides to ask or act** (`decide()` in `src/lib/genie/gate.ts`). Nothing concrete, like "something nice" with an empty cart:
it must ask. A dish, price or cuisine: it acts. It never asks twice in a row. Only the unclear middle is left to the model.

## Where each rule lives

| Rule | Enforced in | For |
|---|---|---|
| Diet and allergies of the profile | `commerce/guardrails.ts`, used by search, menu, cart, preview and order | every client |
| Closed restaurant, one restaurant per cart, quantity limits | `commerce/cart.ts`, `commerce/orders.ts` | every client |
| Confirmation id, second yes above ₹2,000 | `commerce/orders.ts` | every client |
| Diet and allergies of everybody in a group order | `commerce/eaters.ts`: every rule above asks `eatersOf(user)` who eats | every client |
| Order only after a real "yes" | `genie/gate.ts` | Genie |
| Price limit, allergy or diet said in the chat | `genie/gate.ts`, `genie/tools.ts` | Genie |
| Warning for an allergy the menu has no data for | `genie/intent.ts` finds it, `genie/tools.ts` puts it on the bill | Genie; other assistants are told in the server instructions |
| Instructions hidden in restaurant descriptions | removed when seeding (`sanitize.ts`), and tools label the text as data | every client |

**Why the confirmation id lives in code.** A prompt is a request, and a model can ignore it. The id is a random value stored with a
SHA-256 of the cart, prices and address the user was shown. It works once, for that user, for that cart, for 10 minutes.
`place_order` locks its row, so two clicks at the same moment still make one order.

An outside assistant such as Claude does get `place_order`, and the server can't see what the user typed there. It can guarantee that a
bill was made for exactly this cart. That the user said yes to it depends on that assistant.

## Group orders

`eatersOf(user)` returns the user, or while their group is open, the user with the strictest diet and all allergies of the group. Search,
menu, cart, preview and order all call it, so one function made the whole system, Claude included, safe for a group.

The friends' dishes go into the host's normal cart. That is why nothing had to change in the confirmation id: a friend's change gives the cart
another fingerprint, so the host's old yes fails with `CART_CHANGED`. Joining and ordering lock the same row, so no order can miss an
allergy that arrives at the same moment.

`group_picks` points to the cart line with `ON DELETE CASCADE`: when a dish leaves the cart, who picked it goes too. `splitBill` then gives each
friend what they picked and the host the rest, so the shares always add up to the bill.

## Proof, not promises

`/break-it` runs eight attacks from the visitor's browser against the real `/mcp`, as an assistant that ignores every rule: invented id, changed cart, one yes
used three times at once, a dish with an allergen, a restaurant description with a hidden command, a stranger's id, a hidden big total, a friend's late allergy.
An attack counts as blocked only if the server's own answer says so. If one got through, the page would show it.

## Data model

```mermaid
erDiagram
  users ||--o{ sessions : "logs in with"
  users ||--o| carts : has
  users ||--o{ order_confirmations : "is shown"
  users ||--o{ orders : places
  users ||--o{ conversations : "talks in"
  users ||--o{ group_orders : hosts
  group_orders ||--o{ group_members : "is joined by"
  group_members ||--o{ group_picks : wants
  cart_items ||--o{ group_picks : "is split into"
  restaurants ||--o{ dishes : serves
  carts ||--o{ cart_items : contains
  dishes ||--o{ cart_items : "is in"
  order_confirmations ||--o| orders : "becomes"
  restaurants ||--o{ orders : receives
  orders ||--|{ order_items : "keeps name and price of"
  orders ||--|{ order_events : "has timeline"

  users { uuid id  text diet  text[] allergens  text city  int default_budget }
  sessions { text token_hash "SHA-256, never the token"  timestamptz expires_at }
  dishes { text id  int price  text veg_type  text[] allergens  int prep_minutes }
  order_confirmations { text id  text cart_hash  int total  timestamptz used_at }
  orders { uuid id  text confirmation_id "unique"  text status  int total }
  conversations { uuid id  jsonb messages "written only by the server" }
```

`db/schema.sql` has every column. Checks such as `quantity BETWEEN 1 AND 50` and the unique `confirmation_id` are in the database too.

## Trade-offs

| Choice | What we gain | What it costs |
|---|---|---|
| Genie calls `/mcp` over HTTP, not the functions directly | Our own agent tests the MCP server on every message | Extra round trips in each turn |
| Stateless MCP, JSON answers | Fits serverless: nothing to lose between requests | No messages started by the server |
| Order status worked out from the time, not by a timer | Survives restarts, needs no background job | Status is saved when somebody reads the order |
| Search filters in TypeScript | Rules are pure functions with unit tests; a city has only 20 restaurants | Would move to SQL with a bigger catalogue |
| Free LLM tiers with a fallback chain | Costs nothing and keeps answering when one provider stops | Slower and slightly worse choices on the backups. Rules hold on all of them |
| One token for the website and MCP | One login system to get right | A leaked token gives full access to that account until it expires (30 days) |
| One set of rules for a whole group | Everybody can taste everything, and no dish needs an owner to be safe | A vegetarian friend means vegetarian food for all |
| Browsers ask for group news every 4 s | No open connections to manage on serverless | A change shows up a few seconds late |
| Rate limits counted in memory | No database write per request | Each server instance counts for itself |

## With more time

OAuth for MCP instead of a pasted token, a paid LLM tier, real addresses instead of the city centre, and real payment.

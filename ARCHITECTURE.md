# Architecture

One Next.js app on Vercel, one Postgres database on Neon. Three ways in, one set of rules.

```mermaid
flowchart TB
  web["Web app<br/>src/components"]
  ext["Claude, Cursor, any MCP client"]
  rest["Scripts and graders"]

  subgraph app["Next.js app on Vercel"]
    chat["POST /api/chat<br/>Genie: gate → prompt → tools<br/>src/lib/genie"]
    mcp["/mcp<br/>12 thin tools<br/>src/lib/mcp"]
    api["/api/*<br/>thin REST routes"]
    core["Business rules<br/>search, cart, orders, guardrails, simulator<br/>src/lib/commerce"]
  end

  llm["LLMs, tried in order<br/>Gemini 3.5 Flash-Lite → Gemini 3.1 Flash-Lite → GPT-OSS 120B on Groq"]
  db[("Postgres on Neon")]

  web --> chat
  web --> api
  ext -- "bearer token" --> mcp
  rest -- "bearer token" --> api
  chat -- "MCP over HTTP, the user's own token" --> mcp
  chat <--> llm
  mcp --> core
  api --> core
  core --> db
```

- **The user always comes from the token**, in `getUser()`. No route or tool accepts a user id.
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
| Order only after a real "yes" | `genie/gate.ts` | Genie |
| Price limit, allergy or diet said in the chat | `genie/gate.ts`, `genie/tools.ts` | Genie |
| Instructions hidden in restaurant descriptions | removed when seeding (`sanitize.ts`), and tools label the text as data | every client |

**Why the confirmation id lives in code.** A prompt is a request, and a model can ignore it. The id is a random value stored with a
SHA-256 of the cart, prices and address the user was shown. It works once, for that user, for that cart, for 10 minutes.
`place_order` locks its row, so two clicks at the same moment still make one order.

An outside assistant such as Claude does get `place_order`, and the server can't see what the user typed there. It can guarantee that a
bill was made for exactly this cart. That the user said yes to it depends on that assistant.

## Data model

```mermaid
erDiagram
  users ||--o{ sessions : "logs in with"
  users ||--o| carts : has
  users ||--o{ order_confirmations : "is shown"
  users ||--o{ orders : places
  users ||--o{ conversations : "talks in"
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
| Wrong-password count in memory | No database write per attempt | Each server instance counts for itself |

## With more time

OAuth for MCP instead of a pasted token, a paid LLM tier, real addresses instead of the city centre, and real payment.

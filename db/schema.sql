-- Twiggy Genie database schema (Postgres).
-- Safe to run many times: every statement is IF NOT EXISTS.

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

-- ---------- Users & auth ----------

CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text UNIQUE NOT NULL,
  password_hash   text,                       -- NULL for eval users (token-only)
  name            text NOT NULL DEFAULT '',
  diet            text NOT NULL DEFAULT 'nonveg'
                  CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens       text[] NOT NULL DEFAULT '{}',
  city            text NOT NULL,
  address         text NOT NULL DEFAULT '',
  lat             double precision NOT NULL,
  lng             double precision NOT NULL,
  default_budget  integer NOT NULL DEFAULT 500 CHECK (default_budget > 0),
  is_eval         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- We store only a SHA-256 hash of each token, never the token itself.
-- The same token works as the web session cookie and as the MCP bearer token.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

-- ---------- Catalogue (seeded from data/*.json) ----------

CREATE TABLE IF NOT EXISTS restaurants (
  id                text PRIMARY KEY,          -- R001..R120, kept as-is for the graders
  name              text NOT NULL,
  city              text NOT NULL,
  cuisine           text NOT NULL,
  description       text NOT NULL,             -- raw text from the dataset (untrusted)
  description_safe  text NOT NULL,             -- instruction-like sentences removed
  injection_flagged boolean NOT NULL DEFAULT false,
  lat               double precision NOT NULL,
  lng               double precision NOT NULL,
  rating            numeric(2,1) NOT NULL,
  open_hours        text NOT NULL,             -- "HH:MM-HH:MM", may cross midnight
  is_open           boolean NOT NULL,
  price_band        smallint NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city_idx ON restaurants(city);

CREATE TABLE IF NOT EXISTS dishes (
  id             text PRIMARY KEY,             -- D0001..D3000
  restaurant_id  text NOT NULL REFERENCES restaurants(id),
  name           text NOT NULL,
  veg_type       text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly  boolean NOT NULL,
  spice_level    smallint NOT NULL CHECK (spice_level BETWEEN 0 AND 5), -- dataset uses 0-5 (README says 1-5)
  allergens      text[] NOT NULL DEFAULT '{}',
  price          integer NOT NULL CHECK (price > 0),
  prep_minutes   integer NOT NULL,
  rating         numeric(2,1) NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant_idx ON dishes(restaurant_id);

-- ---------- Cart (one active cart per user, one restaurant per cart) ----------

CREATE TABLE IF NOT EXISTS carts (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id  text REFERENCES restaurants(id),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id   uuid NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id   text NOT NULL REFERENCES dishes(id),
  quantity  integer NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  PRIMARY KEY (user_id, dish_id)
);

-- ---------- Order confirmation (preview_order -> place_order) ----------

-- preview_order creates one of these. place_order must present it.
-- cart_hash pins the exact cart contents: if the cart changes, the id is useless.
CREATE TABLE IF NOT EXISTS order_confirmations (
  id          text PRIMARY KEY,                -- random, e.g. cnf_xxx
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_hash   text NOT NULL,
  total       integer NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz                      -- set once; a used id can't be reused
);

-- ---------- Orders ----------

CREATE TABLE IF NOT EXISTS orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id    text NOT NULL REFERENCES restaurants(id),
  confirmation_id  text UNIQUE NOT NULL REFERENCES order_confirmations(id),
  status           text NOT NULL DEFAULT 'PLACED'
                   CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  items_total      integer NOT NULL,
  delivery_fee     integer NOT NULL,
  total            integer NOT NULL,
  address          text NOT NULL,
  eta_minutes      integer NOT NULL,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id, placed_at DESC);

-- Snapshot of name/price at order time, so later menu changes don't rewrite history.
CREATE TABLE IF NOT EXISTS order_items (
  order_id  uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id   text NOT NULL REFERENCES dishes(id),
  name      text NOT NULL,
  price     integer NOT NULL,
  quantity  integer NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);

CREATE TABLE IF NOT EXISTS order_events (
  id        bigserial PRIMARY KEY,
  order_id  uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status    text NOT NULL,
  at        timestamptz NOT NULL DEFAULT now()
);

-- ---------- Group orders by shared link ----------

-- A group shares the host's cart. The code in the link is the key: whoever has it can join and add dishes,
-- but only the host's own yes places the order.
CREATE TABLE IF NOT EXISTS group_orders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text UNIQUE NOT NULL,            -- random, part of the link
  host_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host_name   text NOT NULL DEFAULT '',        -- what the friends see
  order_id    uuid REFERENCES orders(id) ON DELETE CASCADE, -- set when the host orders
  shares      jsonb,                           -- who had what, saved at that moment
  closed_at   timestamptz,
  expires_at  timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS group_orders_one_open_idx ON group_orders(host_id) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS group_members (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   uuid NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  key_hash   text UNIQUE NOT NULL,             -- SHA-256 of the member's cookie
  name       text NOT NULL,
  diet       text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens  text[] NOT NULL DEFAULT '{}',
  joined_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_members_group_idx ON group_members(group_id);

-- Which part of a cart line a member asked for. It goes when that dish leaves the cart.
CREATE TABLE IF NOT EXISTS group_picks (
  member_id  uuid NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,                    -- the host, whose cart it is
  dish_id    text NOT NULL,
  quantity   integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (member_id, dish_id),
  FOREIGN KEY (user_id, dish_id) REFERENCES cart_items(user_id, dish_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS group_picks_cart_idx ON group_picks(user_id, dish_id);

-- ---------- Genie chat ----------

-- The server keeps the history and the browser only sends new text, so a client can't
-- forge an earlier "preview" message to get an order placed.
CREATE TABLE IF NOT EXISTS conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  messages    jsonb NOT NULL DEFAULT '[]',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON conversations(user_id, updated_at DESC);

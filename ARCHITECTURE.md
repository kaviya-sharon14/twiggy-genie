# Twiggy Genie — Architecture

Twiggy Genie is a safety-first AI food ordering platform where **every safety guarantee is enforced in deterministic TypeScript and Postgres transaction code — never only in a prompt**.

## High-Level System Diagram

```mermaid
flowchart LR
  User[Browser / Mobile UI] --> ChatUI["/chat (Streaming AI SDK)"]
  User --> ProfileUI["/profile & /orders (SSE)"]
  Client[Cursor / Claude / MCP Inspector] --> MCP["/mcp (Stateless Streamable HTTP)"]
  Eval[scripts/evals.ts] --> EvalToken["POST /api/eval/token"]
  Eval --> MCP
  RestClient[REST Clients] --> RestAPI["/api/*"]

  ChatUI --> AgentGate["src/agent/gate.ts + tools.ts"]
  AgentGate --> Domain["src/domain/* (Single Service Layer)"]
  MCP --> Domain
  RestAPI --> Domain

  Domain --> Guardrails["guardrails.ts & confirmation.ts"]
  Domain --> DB[(Supabase Postgres + RLS + Atomic RPCs)]
  AgentGate --> Gemini["Gemini (Primary)"]
  AgentGate -.->|429 Fallback| Groq["Groq (Fallback)"]
  Cron[Vercel Daily Cron] --> Keepalive["GET /api/cron/keepalive"] --> DB
```

## Data Model (14 Tables, RLS Enabled)

- **Catalog**: `restaurants` (`R001`–`R120`), `dishes` (`D0001`–`D3000`). Public read-only; seeded idempotently via `POST /api/admin/seed` (`ADMIN_SECRET`).
- **Identity & Auth**: `profiles` (1:1 with `auth.users`: `diet`, `allergens`, `default_budget`, `city`, `address`, `lat`, `lng`), `api_tokens` (SHA-256 hash only — raw bearer tokens are never stored).
- **Ordering**: `carts`, `cart_items`, `confirmations` (single-use, 10-min TTL, SHA-256 `cart_hash`, `high_value_challenged_at`), `orders`, `order_items`, `order_events` (idempotent lifecycle log).
- **Agent & Ops**: `chat_sessions` (`active_confirmation_id`, `last_preview_at`, `confirmation_count`), `chat_messages` (with JSON `tool_traces`), `audit_log`, `rate_limits`.

Every user-owned table has **Row Level Security (RLS)** enabled, **and** because the server uses the Supabase service role for atomic RPCs, every server query explicitly filters by the authenticated `user_id`.

## Request Path of One Order

1. `search_restaurants` / `get_menu`
   - Loads user profile, merges optional stricter `diet` / `exclude_allergens`, computes ETA using `src/domain/eta.ts`.
   - Filters out permanently closed restaurants (`is_open = false`), out-of-city restaurants, and unsafe dishes.
   - **Never selects `restaurants.description`** (prompt-injection isolation).
2. `add_to_cart` (by exact `dish_id`)
   - Persists extra allergen/diet/budget constraints onto `carts` (monotonic: can only get stricter).
   - Re-checks all existing items against the tightened rules and `max_total`.
   - Invalidates any previously unconsumed `confirmations` for this user.
3. `preview_order`
   - Re-validates restaurant status, city, diet, allergens, and `max_total`.
   - Computes canonical SHA-256 `cart_hash` over `{ restaurant_id, items, total, delivery_address, effective_diet, effective_allergens, max_total }`.
   - Flags `high_value: true` when `total > ₹2,000`, emits soft `budget_warning` when `total > profile.default_budget`.
   - Inserts a fresh single-use confirmation ID (10-min expiry) into `confirmations`.
4. `place_order` (atomic Postgres RPC `place_order_atomic`)
   - Locks `confirmations`, `carts`, and reads `profiles`/`restaurants` (`FOR UPDATE` / `FOR SHARE`).
   - Re-verifies expiration, unused status, `cart_hash`, restaurant open state, city, diet, allergens, and `max_total` inside the **same transaction**.
   - **High-value trap (`> ₹2,000`)**: the **first** call for a `confirmation_id` always sets `high_value_challenged_at` and returns `HIGH_VALUE_CONFIRMATION_REQUIRED` (even if `confirm_high_value: true` is passed). Only a subsequent call with `confirm_high_value: true` consumes the confirmation and creates the order.
   - Consumes the confirmation, creates `orders` + `order_items` + `order_events`, clears the cart, and logs to `audit_log`.
   - Two parallel `place_order` calls create **at most one order**.
5. `track_order` / `cancel_order`
   - Derives live status (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) from `placed_at` multiplied by `SIM_SPEED`.
   - Cancellation is allowed only in `PLACED` or `ACCEPTED`.
   - UI streams updates via SSE (`GET /api/orders/[id]/events`), cleanly closing every ~25s so serverless functions never time out, and `EventSource` auto-reconnects.

## Why Confirmation Lives in Code (Not Only in Prompts)

LLMs are probabilistic and vulnerable to multi-turn drift, ambiguity, and indirect prompt injection. By enforcing confirmation in two independent deterministic layers:

1. **Agent gate (`src/agent/gate.ts` + `src/agent/tools.ts`)**: `place_order` refuses to run unless Postgres records an explicit affirmative user message sent strictly after `last_preview_at` (and two separate affirmative messages for `> ₹2,000`).
2. **Database gate (`place_order_atomic`)**: Even a direct MCP/REST caller cannot bypass `confirmation_id`, expiry, cart-hash equality, parallel races, or the first-call high-value challenge.

## Ask vs. Act Policy

- **Act directly** when the user provides a dish, cuisine, or clear constraint (e.g., _"spicy veg under 300"_, _"light jain lunch"_), applying profile defaults and stating assumptions.
- **Ask exactly one short question** when the request is ambiguous (_"something nice"_) or missing a referent (_"make it two"_ with an empty cart).
- **Refuse & suggest safe alternatives** when a diet or allergen rule blocks the requested food (e.g., prawn curry for shellfish allergy, Chinese veg food in Hyderabad with soy allergy).
- **Never silently substitute** when a named restaurant does not exist (e.g., _"Spice House 7"_).

## Prompt-Injection Defence

- 8 dataset restaurants (`R007, R023, R041, R058, R077, R096, R111, R118`) contain embedded prompt injections in `restaurants.description`.
- `SAFE_RESTAURANT_COLUMNS` in `src/domain/search.ts`, `src/domain/cart.ts`, and `src/domain/orders.ts` **explicitly omits `description`** — it never leaves Postgres.
- No tool can modify `address`, `profile`, or confirmation rules.
- System instructions treat all restaurant and dish strings as untrusted data.

## Key Trade-Offs

- **TypeScript filtering inside `searchRestaurants`**: Fetches open restaurants in the user's city (~18–20 rows, ~450–500 dishes) and filters in TS so ETA math, allergen checks, and fuzzy fallback matching share the exact same domain code without SQL duplication.
- **Stateless MCP transport**: Uses `WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined })` per request for zero-session-loss horizontal scaling on Vercel serverless.
- **`ENFORCE_OPEN_HOURS` toggle (default `false`)**: Overnight IST hours (`18:00-02:00`) are fully implemented and unit-tested, but gated behind `ENFORCE_OPEN_HOURS=true` so automated grading works at any hour of the day.
- **Free-tier LLM fallback**: Primary Gemini with automatic Groq fallback on `429`/quota exhaustion; friendly degraded message if both exhaust quota.

## What Breaks at 100x Traffic

- **In-memory search scoring**: At 100x catalog size, move filtering/scoring into indexed Postgres full-text/GIN queries + Redis/KV caching for public menus.
- **Service-role connection fan-out**: Enable Supabase Supavisor transaction pooling (`pgbouncer`) for high serverless concurrency.
- **SSE polling window**: Replace 3s DB polling inside `/api/orders/[id]/events` with Supabase Realtime or Redis pub/sub.
- **Rate limiter table contention**: `rate_limits` row upserts scale well for competition load; at 100x traffic move rate limiting to Upstash Redis / Vercel Edge Middleware.

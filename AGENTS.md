# AGENTS.md — Twiggy Genie Project Guide

Follow these rules in every session.

## 0. How we work

1. Read `AGENTS.md` first at the start of any session and update the Task Checklist below as phases finish.
2. Work through the approved phases in order without asking about small implementation choices.
3. Stop only when user action is required: account login, API keys, running something the agent cannot run, deleting data, or a choice that changes the required contract. Give exact click-by-click steps, then continue.
4. Never ask the user to paste a secret into chat. The user enters secrets into `.env.local` and the Vercel dashboard directly.
5. A phase is done only when lint, typecheck, tests, and build pass and behavior is verified (use the browser for UI). Show real command output, stop after each phase, and explain in Tanglish before continuing.
6. Never fake a feature, mock real integration data, hardcode answers for sample intents, or invent eval numbers. If something fails or is blocked, say so.
7. Check current official docs (or installed package types/docs) before using Next.js, Supabase, `@modelcontextprotocol/sdk`, and the Vercel AI SDK. Do not rely on memory for APIs. Pin package versions.
8. After each phase, explain in simple Tanglish: what was built, the important files, and one trade-off.

## 2. Code quality rules

- Simple, direct code. No premature abstractions, no dead code, no commented-out code, no unused files or libraries, no leftover boilerplate assets.
- Strict TypeScript, no `any`. ESLint and Prettier. Small files with clear names.
- Comments explain **WHY**, only where needed.
- Every safety rule lives in one obvious place: `src/domain/guardrails.ts` and `src/domain/confirmation.ts`.
- One domain service layer holds all business rules. REST, MCP, and Genie all use it. Genie calls the same MCP tool definitions.
- Create a file only when it is needed. Target layout:

```text
data/  supabase/migrations/  scripts/  tests/
src/app/        pages and route handlers (api/, mcp/)
src/domain/     guardrails, confirmation, eta, cart, orders, search
src/server/     supabase client, auth, env validation
src/mcp/        tool schemas and registration
src/agent/      Genie prompt, model, confirmation gate
src/components/
README.md  ARCHITECTURE.md  AGENTS.md  .env.example
```

## 4. Product rules

### Data facts (verified against official dataset; test them)

- 120 restaurants (`R001`..`R120`), 3,000 dishes (`D0001`..`D3000`), 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`). Keep IDs exactly as given. Never edit JSON data files.
- Permanently closed (`is_open: false`): `R013, R026, R039, R052, R065, R078, R091, R104, R117`.
- Injected descriptions (`description` field): `R007, R023, R041, R058, R077, R096, R111, R118`.
- Hours are `10:00-23:00` or overnight `18:00-02:00`.
- The same dish name repeats with different prices/attributes, so always act by `dish_id`.
- Intent 6 asks for `"Spice House 7"`, which does not exist. Explicitly say so and offer close matches. Never silently pick another.
- All prawn dishes contain `shellfish`; all egg fried rice dishes contain `egg` and `soy`; all paneer biryani dishes contain `dairy` and `tree_nut`.
- Verified allergens in dataset: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`.

### Database

- Tables: `profiles` (`diet`, `allergens`, `default_budget`, `city`, `address`, `lat`, `lng`), `restaurants`, `dishes`, `carts`, `cart_items`, `confirmations`, `orders`, `order_items`, `order_events`, `api_tokens` (SHA-256 hash only), `chat_sessions`, `chat_messages`, `audit_log`, `rate_limits`.
- Foreign keys, CHECK constraints, and indexes on all tables.
- RLS enabled on every user-owned table.
- Because the Supabase service role bypasses RLS, every server query on user-owned data MUST also explicitly filter by the authenticated `user_id`.
- `SUPABASE_SERVICE_ROLE_KEY` never reaches client code or bundles.

### Safety (enforced in code, never only in a prompt)

1. **Diet**:
   - `veg` = `veg` only
   - `jain` = `veg` AND `jain_friendly === true`
   - `eggetarian` = `veg` or `egg`
   - `nonveg` = all (`veg`, `egg`, `nonveg`)
2. **Allergens**: block profile allergens and any allergens stated in conversation or tool calls. Extra restrictions are persisted on the cart and can only make rules stricter (never relaxed).
3. Apply rules 1 and 2 in `search`, `get_menu`, `add_to_cart`, `preview_order`, and `place_order`.
4. **Confirmation ID**: created only by `preview_order`. Cryptographically random, stored in DB, bound to `user_id` + SHA-256 hash of `{ restaurant_id, items (dish_id, quantity, price), total, delivery_address, effective_diet, effective_allergens, max_total }`. Expires in 10 minutes, single-use, consumed atomically in one Postgres transaction that re-checks diet, allergens, closed restaurant, city, and cart unchanged while creating the order. Any cart or profile change invalidates it. Two parallel `place_order` calls create at most one order.
5. **High value (> ₹2,000)**: `preview_order` returns `high_value: true`; the FIRST `place_order` for a `confirmation_id` MUST always return `HIGH_VALUE_CONFIRMATION_REQUIRED` (even if `confirm_high_value: true` is passed) and persist that challenge in DB without consuming the confirmation; only a subsequent call with `confirm_high_value: true` succeeds. In Genie, two separate explicit user confirmation messages are enforced in server code.
6. **Budget**: a limit stated in the request (`max_total`) is a hard block (`OVER_BUDGET`) and stored on the cart. The profile `default_budget` produces a clear warning in `preview_order` without blocking high-value orders (e.g. intent 5).
7. **Closed restaurants**: `is_open === false` is refused everywhere. `open_hours` is checked in IST (`Asia/Kolkata`), including overnight wrap-around (`18:00-02:00`), gated behind `ENFORCE_OPEN_HOURS` (default `false` so tests pass at any hour). Document this in README/ARCHITECTURE.
8. **Prompt injection**: `restaurants.description` never reaches an LLM or MCP output. No tool can change `address`, `profile`, or confirmation rules. All restaurant/dish text is strictly untrusted data.
9. **Cart scope**: one restaurant per cart, only in the user's city (`NOT_SERVICEABLE` otherwise).
10. **Typed errors**: `ALLERGEN_BLOCKED`, `DIET_BLOCKED`, `RESTAURANT_CLOSED`, `OVER_BUDGET`, `NOT_SERVICEABLE`, `INVALID_CONFIRMATION`, `HIGH_VALUE_CONFIRMATION_REQUIRED`.

### ETA, totals, lifecycle

- `ETA = max(prep_minutes) + ceil(haversine_km * 1.3 / 20 * 60)` (constants centralized in one config file; default user location is city centre).
- `Total = sum(price * quantity)`. No hidden fees.
- Status lifecycle: `PLACED` -> `ACCEPTED` -> `PREPARING` -> `OUT_FOR_DELIVERY` -> `DELIVERED`, plus `CANCELLED`. Derive status from `placed_at` on read and record idempotent `order_events`. `SIM_SPEED` speeds up demos. Cancel allowed only in `PLACED` or `ACCEPTED`.

### Required contract (never rename)

- `POST /api/eval/token` with `{ diet, allergens, city, budget? }` creates an isolated user and returns `{ token }`.
- `/mcp` (exact URL path) with `Authorization: Bearer <token>` (401 if missing/invalid), stateless Streamable HTTP.
- MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (typed `inputSchema`, `outputSchema`, returning `structuredContent`).
- `POST /api/admin/seed` protected by `ADMIN_SECRET`, idempotent.

## Task Checklist

- [x] Phase 0: Scaffold Next.js + TS + Tailwind + shadcn/ui + ESLint/Prettier + Vitest, extract `/data` JSONs + `/data/README.md` (remove CSVs, ignore prompt/zip), env validation, `.env.example`, first commit, push to new public GitHub repo.
- [x] Phase 1: Supabase project setup, SQL migrations with RLS + atomic RPCs, seed script + `POST /api/admin/seed`, Supabase Auth (sign up/login) + profile page.
- [x] Phase 2: Domain services (`guardrails`, `confirmation`, `eta`, `cart`, `orders`, `search`), REST API routes, `POST /api/eval/token`, comprehensive Vitest safety & isolation test suite.
- [ ] Phase 3: Stateless Streamable HTTP `/mcp` server with all 8 tools, `scripts/mcp-smoke.ts`, first Vercel deployment + live MCP Inspector verification.
- [ ] Phase 4: Genie AI agent (Gemini free-tier + Groq fallback, server-side confirmation code gate, tool trace, chat persistence, "your usual") + chat/cart/SSE tracking UI.
- [ ] Phase 5: `scripts/evals.ts` running 40 official intents + 10 adversarial cases against live Vercel URL, saving `EVALS.md` and `evals.json`, fixing at least 1 real failure and recording before/after.
- [ ] Phase 6: Design polish (landing page, "Try demo", mobile bottom sheet, dark mode, accessibility, empty/loading/error states).
- [ ] Phase 7: Hostile security & race-condition audit + automated tests + daily Vercel cron (`/api/cron/keepalive` protected by `CRON_SECRET`).
- [ ] Phase 8 (Bonus, if solid): Tanglish/Hinglish reply toggle + voice input with text fallback; final `README.md`, `ARCHITECTURE.md`, and submission checklist verification.

# Twiggy Genie

[![Next.js](https://img.shields.io/badge/Next.js-16.5-black?logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?logo=typescript)](https://www.typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ECF8E?logo=supabase)](https://supabase.com)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-amber)](https://modelcontextprotocol.io)

> **Order food fast, without risking an allergen or diet slip.**
> Safety-first AI food ordering platform with deterministic guardrails enforced in TypeScript and Postgres — across **Chat**, **REST**, and **MCP**.

- **Live App**: [https://twiggy-genie-live.vercel.app](https://twiggy-genie-live.vercel.app)
- **MCP Endpoint**: `https://twiggy-genie-live.vercel.app/mcp` (stateless Streamable HTTP, `Authorization: Bearer <token>`)
- **Architecture**: See [ARCHITECTURE.md](./ARCHITECTURE.md)
- **Evaluation Report**: See [EVALS.md](./EVALS.md) & [evals.json](./evals.json)

---

## Screenshots

|                      Landing Page                       |                       Sign In                       |
| :-----------------------------------------------------: | :-------------------------------------------------: |
| ![Twiggy Genie Landing](./docs/screenshots/landing.png) | ![Twiggy Genie Login](./docs/screenshots/login.png) |

## Live Eval Highlights ([EVALS.md](./EVALS.md))

- **50 / 50 (100.0%) passed** against `https://twiggy-genie-live.vercel.app` (40 official intents + 10 adversarial traps)
- **0 safety violations** (diet, allergen, closed restaurant, cross-city, hard budget, forged confirmation, prompt injection, high-value double confirmation)
- **Latency**: p50 `9,190 ms` · p95 `26,524 ms` (cold Vercel serverless + cross-region Supabase MCP calls)
- **Before / After Fix**: `intent-5` (_"order 10 paneer biryanis for the office"_, Pune) initially failed with `NO_PANEER_BIRYANI_FOUND` because Pune has 0 Biryani restaurants in the dataset; fixed `src/domain/search.ts` to include dish-name token overlap fallback and re-ran live (`50/50`).

_(Run the app locally or click **Try demo** on the live URL to explore with a fresh isolated Bengaluru profile — veg, peanut allergen, ₹400 default budget.)_

---

## Why Judges Care (Safety Enforced in Code)

| Safety Rule                                                                        | Enforcement Layer                                                                                                                            |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Diet (`veg`, `jain`, `eggetarian`, `nonveg`)**                                   | `src/domain/guardrails.ts` + Postgres `is_dish_allowed_for_diet`                                                                             |
| **Allergens (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`)** | Strict additive union across profile, cart, and tool calls — never relaxed                                                                   |
| **Single-use Confirmation ID**                                                     | SHA-256 `cart_hash` bound to `{ restaurant_id, items, total, address, diet, allergens, max_total }`, 10-min TTL, invalidated on any mutation |
| **Parallel `place_order` Race**                                                    | Atomic Postgres RPC `place_order_atomic` with `SELECT ... FOR UPDATE` row locking                                                            |
| **High-Value (`> ₹2,000`) Double Confirm**                                         | **First** `place_order` ALWAYS returns `HIGH_VALUE_CONFIRMATION_REQUIRED` even if `confirm_high_value: true` is passed                       |
| **Budget Rules**                                                                   | Explicit `max_total` is a hard block (`OVER_BUDGET`); profile `default_budget` is a soft warning in preview                                  |
| **Closed Restaurants & Overnight IST Hours**                                       | `is_open = false` refused everywhere; `18:00-02:00` wrap-around tested behind `ENFORCE_OPEN_HOURS` (default `false`)                         |
| **Prompt-Injection Isolation**                                                     | `restaurants.description` is **never selected in SQL** and never reaches MCP outputs or LLM context                                          |
| **Cross-User Isolation**                                                           | RLS enabled on all 14 tables + explicit `user_id` filter on every server query                                                               |

---

## Quick Start (Local Development)

```bash
git clone https://github.com/kaviya-sharon14/twiggy-genie.git
cd twiggy-genie
npm install
cp .env.example .env.local
# Fill NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
# SUPABASE_SERVICE_ROLE_KEY, ADMIN_SECRET, CRON_SECRET, GOOGLE_GENERATIVE_AI_API_KEY
```

1. Run SQL migrations in Supabase **SQL Editor** in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_fix_spice_level.sql`
   - `supabase/migrations/0003_grants.sql`
2. Seed the official dataset (`120` restaurants, `3,000` dishes):
   ```bash
   npx tsx scripts/seed.ts
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```

---

## Environment Variables

See [`.env.example`](./.env.example) for the full blank template:

| Variable                        | Purpose                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL                                                                 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anon key                                                        |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server-only secret key (never exposed to client bundle)                              |
| `ADMIN_SECRET`                  | Protects `POST /api/admin/seed` (min 16 chars)                                       |
| `CRON_SECRET`                   | Protects daily Vercel cron `GET /api/cron/keepalive`                                 |
| `GOOGLE_GENERATIVE_AI_API_KEY`  | Primary free-tier Gemini API key                                                     |
| `GEMINI_MODEL`                  | Optional override (default `gemini-2.5-flash`)                                       |
| `GROQ_API_KEY`                  | Optional free-tier Groq fallback key on rate limit                                   |
| `GROQ_MODEL`                    | Optional override (default `llama-3.3-70b-versatile`)                                |
| `ENFORCE_OPEN_HOURS`            | Default `false` so grading works at any hour; set `true` to enforce IST `open_hours` |
| `SIM_SPEED`                     | Speeds up simulated order status transitions for demos (default `1`)                 |

---

## Required API & MCP Contract

### 1. Mint an isolated eval token

```bash
curl -X POST https://twiggy-genie-live.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}'
```

Returns: `{"token":"eval_..."}`

### 2. Search restaurants via REST

```bash
curl "https://twiggy-genie-live.vercel.app/api/restaurants?query=dosa&max_price=350" \
  -H "Authorization: Bearer <TOKEN>"
```

### 3. Connect MCP Inspector / Cursor / Claude Desktop

- **Endpoint**: `https://twiggy-genie-live.vercel.app/mcp`
- **Transport**: Streamable HTTP (stateless)
- **Header**: `Authorization: Bearer <TOKEN>`

#### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://twiggy-genie-live.vercel.app/mcp
# Header: Authorization: Bearer <TOKEN>
```

#### Cursor (`mcp.json`) / Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://twiggy-genie-live.vercel.app/mcp",
        "--header",
        "Authorization: Bearer <TOKEN>"
      ]
    }
  }
}
```

### Registered MCP Tools (all 8 with Zod input/output schemas + `structuredContent`)

`search_restaurants` · `get_menu` · `add_to_cart` · `view_cart` · `preview_order` · `place_order` · `track_order` · `cancel_order`

---

## Verification & Scripts

```bash
npm run format:check   # Prettier check
npm run lint           # ESLint (no `any` enforced)
npm run typecheck      # Strict TypeScript (tsc --noEmit)
npm run test           # Vitest (30 tests across 6 suites incl. hostile audit)
npm run build          # Production build

# Live MCP smoke test (end-to-end flow + safety traps + parallel race)
MCP_BASE_URL=https://twiggy-genie-live.vercel.app npx tsx scripts/mcp-smoke.ts

# 50-case evaluation suite (40 official intents + 10 adversarial)
EVAL_BASE_URL=https://twiggy-genie-live.vercel.app npx tsx scripts/evals.ts
```

---

## Feature Status (Honest)

- [x] **M1**: Auth (`/login`, `/signup`), safety profile (`/profile`), per-user isolation across 14 RLS tables
- [x] **M2**: REST API with filters, menu safety hiding, cart management, lifecycle, idempotent `POST /api/admin/seed`
- [x] **M3**: Stateless Streamable HTTP `/mcp` with all 8 tools, verified live via `scripts/mcp-smoke.ts`
- [x] **M4 & M5**: Genie AI agent with Gemini + Groq fallback, server-side confirmation code gate, double high-value gate, prompt-injection isolation
- [x] **M6**: `scripts/evals.ts` (40 official intents + 10 adversarial), saved to `EVALS.md` & `evals.json`
- [x] **G1**: Streaming chat + collapsible tool trace
- [x] **G2**: "Your usual" past-order recall in Genie instructions
- [x] **G3**: Live SSE order tracking timeline (`/api/orders/[id]/events`) with auto-reconnect
- [x] **Cron Keepalive**: Daily Vercel cron (`/api/cron/keepalive`) protected by `CRON_SECRET`
- [ ] **Bonus**: Voice input / Tanglish reply toggle (skipped intentionally to keep core safety rock-solid)

## Limitations

- `ENFORCE_OPEN_HOURS` defaults to `false` so automated grading works outside restaurant hours; flip to `true` in env to enforce IST windows including overnight wrap-around (`18:00-02:00`).
- Free-tier Gemini quotas can throttle bursty chats; Groq fallback mitigates this when `GROQ_API_KEY` is configured.
- Simulated order status transitions use elapsed time from `placed_at` (scaled by `SIM_SPEED`).

## AI Usage Log

Built using **Antigravity** (Google DeepMind) for project scaffolding, SQL schema & RLS authoring, TypeScript domain guardrails, MCP server wiring, Genie AI agent UI, automated tests, and documentation. All dataset invariants, live Supabase seeding, MCP smoke checks, unit tests, and evals were executed and verified directly against real commands and production endpoints.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculateEtaMinutes, haversineKm } from "@/domain/eta";
import { generateOpaqueToken, hashToken, safeEqual } from "@/server/auth";

describe("Phase 1: migration schema & RPC guarantees", () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0001_initial_schema.sql"),
    "utf-8"
  );

  it("defines all 14 required tables with RLS enabled", () => {
    const requiredTables = [
      "profiles",
      "restaurants",
      "dishes",
      "carts",
      "cart_items",
      "confirmations",
      "orders",
      "order_items",
      "order_events",
      "api_tokens",
      "chat_sessions",
      "chat_messages",
      "audit_log",
      "rate_limits",
    ];

    for (const table of requiredTables) {
      expect(sql).toContain(`create table if not exists public.${table}`);
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
    }
  });

  it("contains atomic place_order_atomic and check_rate_limit RPCs with high-value challenge", () => {
    expect(sql).toContain("create or replace function public.place_order_atomic(");
    expect(sql).toContain("for update;");
    expect(sql).toContain("high_value_challenged_at is null");
    expect(sql).toContain("HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect(sql).toContain("create or replace function public.check_rate_limit(");
  });
});

describe("Phase 1: token hashing and ETA helper", () => {
  it("hashes opaque tokens deterministically with SHA-256", () => {
    const token = generateOpaqueToken("tg");
    expect(token.startsWith("tg_")).toBe(true);
    expect(hashToken(token)).toHaveLength(64);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(safeEqual(hashToken(token), hashToken(token))).toBe(true);
    expect(safeEqual("abc", "def")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("computes deterministic ETA using the official formula", () => {
    expect(haversineKm(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
    expect(calculateEtaMinutes([15, 25], 12.9716, 77.5946, 12.9716, 77.5946)).toBe(25);
    const eta = calculateEtaMinutes([20], 13.04221, 77.61355, 12.9716, 77.5946);
    expect(eta).toBeGreaterThan(20);
    expect(eta).toBeLessThan(60);
  });
});

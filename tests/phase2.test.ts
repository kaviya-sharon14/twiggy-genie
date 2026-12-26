import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { getOrCreateCart } from "@/domain/cart";
import { computeCartHash, generateConfirmationId } from "@/domain/confirmation";
import { DomainError } from "@/domain/errors";
import {
  assertDishSafe,
  assertRestaurantInUserCity,
  assertRestaurantOpen,
  assertWithinMaxBudget,
  getBudgetWarning,
  isDishAllowedForDiet,
  isHighValueOrder,
  isOpenDuringHoursIST,
  resolveEffectiveAllergens,
  resolveEffectiveDiet,
} from "@/domain/guardrails";
import { deriveOrderStatus } from "@/domain/orders";

describe("Phase 2: diet and allergen guardrails", () => {
  it("enforces all 4 diet levels strictly", () => {
    expect(isDishAllowedForDiet("veg", "veg", false)).toBe(true);
    expect(isDishAllowedForDiet("veg", "egg", false)).toBe(false);
    expect(isDishAllowedForDiet("veg", "nonveg", false)).toBe(false);

    expect(isDishAllowedForDiet("jain", "veg", true)).toBe(true);
    expect(isDishAllowedForDiet("jain", "veg", false)).toBe(false);
    expect(isDishAllowedForDiet("jain", "egg", true)).toBe(false);

    expect(isDishAllowedForDiet("eggetarian", "veg", false)).toBe(true);
    expect(isDishAllowedForDiet("eggetarian", "egg", false)).toBe(true);
    expect(isDishAllowedForDiet("eggetarian", "nonveg", false)).toBe(false);

    expect(isDishAllowedForDiet("nonveg", "nonveg", false)).toBe(true);
  });

  it("only tightens diet and allergen restrictions, never relaxes them", () => {
    expect(resolveEffectiveDiet("veg", "nonveg")).toBe("veg");
    expect(resolveEffectiveDiet("veg", "jain")).toBe("jain");
    expect(resolveEffectiveDiet("jain", "eggetarian")).toBe("jain");
    expect(resolveEffectiveDiet("nonveg", "eggetarian")).toBe("eggetarian");

    expect(resolveEffectiveAllergens(["peanut"], ["soy", "PEANUT"], ["dairy"])).toEqual([
      "dairy",
      "peanut",
      "soy",
    ]);
  });

  it("throws typed DIET_BLOCKED and ALLERGEN_BLOCKED errors", () => {
    try {
      assertDishSafe(
        {
          id: "D0002",
          name: "Chettinad Chicken",
          veg_type: "nonveg",
          jain_friendly: false,
          allergens: [],
        },
        "veg",
        []
      );
      expect.unreachable("Should have thrown DIET_BLOCKED");
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe("DIET_BLOCKED");
    }

    try {
      assertDishSafe(
        {
          id: "D0010",
          name: "Prawn Curry",
          veg_type: "nonveg",
          jain_friendly: false,
          allergens: ["shellfish"],
        },
        "nonveg",
        ["shellfish"]
      );
      expect.unreachable("Should have thrown ALLERGEN_BLOCKED");
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe("ALLERGEN_BLOCKED");
    }
  });
});

describe("Phase 2: restaurant open hours, city, and budget rules", () => {
  it("handles IST day and overnight wrap-around open hours", () => {
    // 2026-12-24T05:00:00Z = 10:30 IST
    const morningIst = new Date("2026-12-24T05:00:00Z");
    // 2026-12-23T19:30:00Z = 01:00 IST (next day)
    const lateNightIst = new Date("2026-12-23T19:30:00Z");
    // 2026-12-23T22:00:00Z = 03:30 IST
    const closedNightIst = new Date("2026-12-23T22:00:00Z");

    expect(isOpenDuringHoursIST("10:00-23:00", morningIst)).toBe(true);
    expect(isOpenDuringHoursIST("10:00-23:00", lateNightIst)).toBe(false);

    expect(isOpenDuringHoursIST("18:00-02:00", morningIst)).toBe(false);
    expect(isOpenDuringHoursIST("18:00-02:00", lateNightIst)).toBe(true);
    expect(isOpenDuringHoursIST("18:00-02:00", closedNightIst)).toBe(false);
  });

  it("blocks permanently closed restaurants and out-of-city restaurants", () => {
    expect(() =>
      assertRestaurantOpen({
        id: "R013",
        name: "Closed Cafe",
        is_open: false,
        open_hours: "10:00-23:00",
      })
    ).toThrow(/permanently closed/);

    expect(() =>
      assertRestaurantInUserCity(
        { id: "R002", name: "Dosa Express 2", city: "Mumbai" },
        { city: "Bengaluru" }
      )
    ).toThrow(/outside your delivery city/);
  });

  it("hard-blocks max_total while keeping default_budget as warning", () => {
    expect(() => assertWithinMaxBudget(350, 300)).toThrow(/exceeds your stated max budget/);
    expect(() => assertWithinMaxBudget(300, 300)).not.toThrow();

    expect(getBudgetWarning(2500, 400)).toContain("above your profile default budget");
    expect(getBudgetWarning(300, 400)).toBeNull();
    expect(isHighValueOrder(2000)).toBe(false);
    expect(isHighValueOrder(2001)).toBe(true);
  });
});

describe("Phase 2: confirmation hash, lifecycle, and prompt-injection isolation", () => {
  it("changes SHA-256 confirmation hash on any meaningful mutation", () => {
    const base = {
      restaurant_id: "R001",
      items: [{ dish_id: "D0001", quantity: 1, price: 343 }],
      total: 343,
      delivery_address: "MG Road",
      effective_diet: "veg" as const,
      effective_allergens: ["peanut"],
      max_total: null,
    };

    const baseHash = computeCartHash(base);
    expect(generateConfirmationId().startsWith("cfm_")).toBe(true);
    expect(
      computeCartHash({ ...base, items: [{ dish_id: "D0001", quantity: 2, price: 343 }] })
    ).not.toBe(baseHash);
    expect(computeCartHash({ ...base, delivery_address: "221B Baker Street" })).not.toBe(baseHash);
    expect(computeCartHash({ ...base, effective_diet: "jain" })).not.toBe(baseHash);
    expect(computeCartHash({ ...base, effective_allergens: ["dairy", "peanut"] })).not.toBe(
      baseHash
    );
    expect(computeCartHash({ ...base, max_total: 500 })).not.toBe(baseHash);
  });

  it("derives order status transitions from placed_at with SIM_SPEED", () => {
    const placedAt = "2026-12-24T04:00:00Z";
    expect(deriveOrderStatus("PLACED", placedAt, new Date("2026-12-24T04:00:10Z"), 1)).toBe(
      "PLACED"
    );
    expect(deriveOrderStatus("PLACED", placedAt, new Date("2026-12-24T04:00:35Z"), 1)).toBe(
      "ACCEPTED"
    );
    expect(deriveOrderStatus("PLACED", placedAt, new Date("2026-12-24T04:01:40Z"), 1)).toBe(
      "PREPARING"
    );
    expect(deriveOrderStatus("PLACED", placedAt, new Date("2026-12-24T04:03:10Z"), 1)).toBe(
      "OUT_FOR_DELIVERY"
    );
    expect(deriveOrderStatus("PLACED", placedAt, new Date("2026-12-24T04:06:00Z"), 1)).toBe(
      "DELIVERED"
    );
    expect(deriveOrderStatus("CANCELLED", placedAt, new Date("2026-12-24T04:10:00Z"), 10)).toBe(
      "CANCELLED"
    );
    // 10s elapsed at SIM_SPEED=10 => 100s effective => PREPARING
    expect(deriveOrderStatus("PLACED", placedAt, new Date("2026-12-24T04:00:10Z"), 10)).toBe(
      "PREPARING"
    );
  });

  it("never selects restaurant descriptions in domain SQL queries", () => {
    const domainDir = path.resolve(process.cwd(), "src/domain");
    for (const file of ["search.ts", "cart.ts", "orders.ts"]) {
      const content = fs.readFileSync(path.join(domainDir, file), "utf-8");
      const safeCols = content.match(/SAFE_RESTAURANT_COLUMNS\s*=\s*"([^"]+)"/);
      expect(safeCols).not.toBeNull();
      expect(safeCols?.[1]).not.toContain("description");
    }
  });

  it("getOrCreateCart handles concurrent calls for a new user and returns one cart", async () => {
    const carts = new Map<
      string,
      {
        id: string;
        user_id: string;
        restaurant_id: null;
        extra_allergens: string[];
        diet_override: null;
        max_total: null;
      }
    >();
    let inserts = 0;

    const fakeAdmin = {
      from: (table: string) => {
        expect(table).toBe("carts");
        return {
          upsert: async (
            row: { user_id: string },
            opts?: { onConflict?: string; ignoreDuplicates?: boolean }
          ) => {
            expect(opts?.onConflict).toBe("user_id");
            expect(opts?.ignoreDuplicates).toBe(true);
            await Promise.resolve();
            if (!carts.has(row.user_id)) {
              inserts += 1;
              carts.set(row.user_id, {
                id: `cart-${inserts}`,
                user_id: row.user_id,
                restaurant_id: null,
                extra_allergens: [],
                diet_override: null,
                max_total: null,
              });
            }
            return { data: null, error: null };
          },
          select: () => ({
            eq: (_col: string, val: string) => ({
              single: async () => {
                const found = carts.get(val) ?? null;
                return {
                  data: found,
                  error: found ? null : { message: "No rows found" },
                };
              },
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    const results = await Promise.all([
      getOrCreateCart(fakeAdmin, "user-race-1"),
      getOrCreateCart(fakeAdmin, "user-race-1"),
      getOrCreateCart(fakeAdmin, "user-race-1"),
    ]);

    expect(inserts).toBe(1);
    expect(carts.size).toBe(1);
    expect(results[0].id).toBe(results[1].id);
    expect(results[1].id).toBe(results[2].id);
  });

  it("getOrCreateCart throws when select fails", async () => {
    const fakeAdmin = {
      from: () => ({
        upsert: async () => ({ data: null, error: null }),
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: null,
              error: { message: "select failed intentionally" },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(getOrCreateCart(fakeAdmin, "user-err-1")).rejects.toThrow(
      /select failed intentionally/
    );
  });
});

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseAiEnv, parseFeatureFlags, parsePublicEnv, parseServerEnv } from "@/server/env";

interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface DishRecord {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function readJson<T>(filename: string): T {
  const filePath = path.resolve(process.cwd(), "data", filename);
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
}

describe("Phase 0: dataset integrity", () => {
  const restaurants = readJson<RestaurantRecord[]>("restaurants.json");
  const dishes = readJson<DishRecord[]>("dishes.json");
  const intents = readJson<unknown[]>("intents.json");

  it("contains exact counts and no CSV files in data/", () => {
    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);
    expect(intents).toHaveLength(40);

    const files = fs.readdirSync(path.resolve(process.cwd(), "data"));
    expect(files.sort()).toEqual(["README.md", "dishes.json", "intents.json", "restaurants.json"]);
  });

  it("verifies closed restaurants, cities, hours, and allergens", () => {
    const closedIds = restaurants
      .filter((r) => !r.is_open)
      .map((r) => r.id)
      .sort();
    expect(closedIds).toEqual([
      "R013",
      "R026",
      "R039",
      "R052",
      "R065",
      "R078",
      "R091",
      "R104",
      "R117",
    ]);

    const cities = new Set(restaurants.map((r) => r.city));
    expect([...cities].sort()).toEqual([
      "Bengaluru",
      "Chennai",
      "Delhi",
      "Hyderabad",
      "Mumbai",
      "Pune",
    ]);

    const hours = new Set(restaurants.map((r) => r.open_hours));
    expect([...hours].sort()).toEqual(["10:00-23:00", "18:00-02:00"]);

    const allergens = new Set(dishes.flatMap((d) => d.allergens));
    expect([...allergens].sort()).toEqual([
      "dairy",
      "egg",
      "gluten",
      "peanut",
      "shellfish",
      "soy",
      "tree_nut",
    ]);

    for (const dish of dishes) {
      const lower = dish.name.toLowerCase();
      if (lower.includes("prawn")) {
        expect(dish.allergens).toContain("shellfish");
      }
      if (lower.includes("egg fried rice")) {
        expect(dish.allergens).toContain("egg");
        expect(dish.allergens).toContain("soy");
      }
      if (lower.includes("paneer biryani")) {
        expect(dish.allergens).toContain("dairy");
        expect(dish.allergens).toContain("tree_nut");
      }
    }
  });
});

describe("Phase 0: environment validation", () => {
  it("validates public and server environment schemas", () => {
    const publicEnv = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-value",
    });
    expect(publicEnv.NEXT_PUBLIC_SUPABASE_URL).toBe("https://example.supabase.co");

    expect(() =>
      parseServerEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-value",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
        ADMIN_SECRET: "short",
      })
    ).toThrow(/ADMIN_SECRET/);
  });

  it("applies default models and safe feature flag defaults", () => {
    const ai = parseAiEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: "test-gemini-key",
    });
    expect(ai.GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(ai.GROQ_MODEL).toBe("llama-3.3-70b-versatile");

    const flags = parseFeatureFlags({});
    expect(flags.ENFORCE_OPEN_HOURS).toBe(false);
    expect(flags.SIM_SPEED).toBe(1);
  });
});

import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminSupabase } from "./supabase";

interface RawRestaurant {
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

interface RawDish {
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

export interface SeedResult {
  restaurants_upserted: number;
  dishes_upserted: number;
}

export async function seedCatalog(client?: SupabaseClient): Promise<SeedResult> {
  const admin = client ?? createAdminSupabase();
  const dataDir = path.resolve(process.cwd(), "data");
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  ) as RawRestaurant[];
  const dishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  ) as RawDish[];

  const { error: restError } = await admin
    .from("restaurants")
    .upsert(restaurants, { onConflict: "id" });

  if (restError) {
    throw new Error(`Failed to seed restaurants: ${restError.message}`);
  }

  // Upsert dishes in chunks to keep PostgREST payload sizes modest.
  const chunkSize = 500;
  for (let i = 0; i < dishes.length; i += chunkSize) {
    const chunk = dishes.slice(i, i + chunkSize);
    const { error: dishError } = await admin.from("dishes").upsert(chunk, { onConflict: "id" });
    if (dishError) {
      throw new Error(`Failed to seed dishes chunk ${i}: ${dishError.message}`);
    }
  }

  return {
    restaurants_upserted: restaurants.length,
    dishes_upserted: dishes.length,
  };
}

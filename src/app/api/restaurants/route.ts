import { NextResponse } from "next/server";
import { searchRestaurants } from "@/domain/search";
import { ALLERGENS, DIETS } from "@/domain/types";
import { getRequestAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

function parseNumber(val: string | null): number | undefined {
  if (!val || val.trim() === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const sp = new URL(req.url).searchParams;
    const rawDiet = sp.get("diet") ?? (sp.get("veg") === "true" ? "veg" : undefined);
    const diet = DIETS.includes(rawDiet as (typeof DIETS)[number])
      ? (rawDiet as (typeof DIETS)[number])
      : undefined;

    const rawExclude = sp.get("exclude_allergens") ?? "";
    const exclude_allergens = rawExclude
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => ALLERGENS.includes(s as (typeof ALLERGENS)[number]));

    const admin = createAdminSupabase();
    const result = await searchRestaurants(admin, auth.userId, {
      query: sp.get("query") ?? sp.get("q") ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      diet,
      exclude_allergens: exclude_allergens.length > 0 ? exclude_allergens : undefined,
      max_price: parseNumber(sp.get("max_price")),
      max_eta_minutes: parseNumber(sp.get("max_eta")),
      min_rating: parseNumber(sp.get("min_rating")),
      min_spice_level: parseNumber(sp.get("min_spice")),
      max_spice_level: parseNumber(sp.get("max_spice")),
      limit: parseNumber(sp.get("limit")),
    });

    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { ALLERGENS, CITIES, CITY_CENTRES, DIETS } from "@/domain/types";
import { getRequestAuth } from "@/server/auth";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(80).optional(),
  diet: z.enum(DIETS).optional(),
  allergens: z.array(z.enum(ALLERGENS)).optional(),
  default_budget: z.number().int().positive().max(100000).nullable().optional(),
  city: z.enum(CITIES).optional(),
  address: z.string().trim().min(3).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export async function GET(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("profiles")
    .select("id, display_name, diet, allergens, default_budget, city, address, lat, lng")
    .eq("id", auth.userId)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "PROFILE_NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json({ profile: data });
}

export async function PATCH(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {
    ...parsed.data,
    updated_at: new Date().toISOString(),
  };

  if (parsed.data.allergens) {
    updates.allergens = [...new Set(parsed.data.allergens)].sort();
  }

  // If city changed without explicit coordinates, reset to that city's centre.
  if (parsed.data.city && parsed.data.lat === undefined && parsed.data.lng === undefined) {
    const centre = CITY_CENTRES[parsed.data.city];
    updates.lat = centre.lat;
    updates.lng = centre.lng;
  }

  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("profiles")
    .update(updates)
    .eq("id", auth.userId)
    .select("id, display_name, diet, allergens, default_budget, city, address, lat, lng")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: "UPDATE_FAILED", message: error?.message ?? "Could not update profile" },
      { status: 500 }
    );
  }

  // Safety rule: any profile change invalidates pending unconsumed confirmations.
  await admin
    .from("confirmations")
    .update({ invalidated_at: new Date().toISOString() })
    .eq("user_id", auth.userId)
    .is("consumed_at", null)
    .is("invalidated_at", null);

  return NextResponse.json({ profile: data });
}

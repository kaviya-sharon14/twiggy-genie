import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { CITY_CENTRES } from "@/domain/types";
import { errorResponse } from "@/server/http";
import { createAdminSupabase, createServerSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

/**
 * Creates a fresh isolated demo user, signs them in via Supabase cookie session,
 * and pre-configures a realistic Bengaluru profile (veg, peanut allergen, ₹400 budget).
 */
export async function POST(req: Request) {
  try {
    const admin = createAdminSupabase();
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip")?.trim() ||
      "unknown";

    const { data: allowed } = await admin.rpc("check_rate_limit", {
      p_bucket: `demo_user:${ip}`,
      p_limit: 30,
      p_window_seconds: 3600,
    });

    if (allowed === false) {
      return NextResponse.json(
        { error: "RATE_LIMITED", message: "Too many demo sessions created. Try again shortly." },
        { status: 429 }
      );
    }

    const email = `demo-${crypto.randomUUID()}@twiggy.local`;
    const password = crypto.randomBytes(24).toString("base64url");

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: "Demo Guest" },
    });

    if (createError || !created.user) {
      throw new Error(`Could not create demo user: ${createError?.message}`);
    }

    const centre = CITY_CENTRES.Bengaluru;
    await admin.from("profiles").upsert({
      id: created.user.id,
      display_name: "Demo Guest",
      diet: "veg",
      allergens: ["peanut"],
      default_budget: 400,
      city: "Bengaluru",
      address: "MG Road, Bengaluru City Centre",
      lat: centre.lat,
      lng: centre.lng,
    });

    const serverClient = await createServerSupabase();
    const { error: signInError } = await serverClient.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      throw new Error(`Demo sign-in failed: ${signInError.message}`);
    }

    return NextResponse.json({
      ok: true,
      redirect: "/chat",
      profile: {
        city: "Bengaluru",
        diet: "veg",
        allergens: ["peanut"],
        default_budget: 400,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

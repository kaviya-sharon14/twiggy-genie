import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ALLERGENS, CITIES, CITY_CENTRES, DIETS } from "@/domain/types";
import { generateOpaqueToken, hashToken } from "@/server/auth";
import { errorResponse, parseJsonBody } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

const evalTokenSchema = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)).optional().default([]),
  city: z.enum(CITIES),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

/**
 * Required contract: POST /api/eval/token
 * Creates an isolated user with the requested profile and returns { token }.
 * Generous DB-backed rate limit: 120 requests per hour per client IP.
 */
export async function POST(req: Request) {
  const body = await parseJsonBody(req);
  const parsed = evalTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminSupabase();
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip")?.trim() ||
      "unknown";

    const { data: allowed, error: rlError } = await admin.rpc("check_rate_limit", {
      p_bucket: `eval_token:${ip}`,
      p_limit: 120,
      p_window_seconds: 3600,
    });

    if (!rlError && allowed === false) {
      return NextResponse.json(
        { error: "RATE_LIMITED", message: "Too many eval tokens requested. Try again later." },
        { status: 429 }
      );
    }

    const email = `eval-${crypto.randomUUID()}@twiggy.local`;
    const password = crypto.randomBytes(24).toString("base64url");

    const { data: created, error: userError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: `Eval (${parsed.data.city})` },
    });

    if (userError || !created.user) {
      throw new Error(`Could not create isolated eval user: ${userError?.message}`);
    }

    const userId = created.user.id;
    const centre = CITY_CENTRES[parsed.data.city];
    const allergens = [...new Set(parsed.data.allergens)].sort();

    const { error: profileError } = await admin.from("profiles").upsert({
      id: userId,
      display_name: `Eval (${parsed.data.city})`,
      diet: parsed.data.diet,
      allergens,
      default_budget: parsed.data.budget ?? null,
      city: parsed.data.city,
      address: `${parsed.data.city} City Centre`,
      lat: centre.lat,
      lng: centre.lng,
    });

    if (profileError) {
      throw new Error(`Could not initialize eval profile: ${profileError.message}`);
    }

    const rawToken = generateOpaqueToken("eval");
    const { error: tokenError } = await admin.from("api_tokens").insert({
      user_id: userId,
      token_hash: hashToken(rawToken),
      label: "eval",
      is_eval: true,
    });

    if (tokenError) {
      throw new Error(`Could not create eval token: ${tokenError.message}`);
    }

    return NextResponse.json({ token: rawToken });
  } catch (err) {
    return errorResponse(err);
  }
}

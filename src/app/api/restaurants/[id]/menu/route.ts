import { NextResponse } from "next/server";
import { getMenu } from "@/domain/search";
import { ALLERGENS, DIETS } from "@/domain/types";
import { getRequestAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const sp = new URL(req.url).searchParams;
    const rawDiet = sp.get("diet");
    const diet = DIETS.includes(rawDiet as (typeof DIETS)[number])
      ? (rawDiet as (typeof DIETS)[number])
      : undefined;

    const rawExclude = sp.get("exclude_allergens") ?? "";
    const exclude_allergens = rawExclude
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => ALLERGENS.includes(s as (typeof ALLERGENS)[number]));

    const admin = createAdminSupabase();
    const menu = await getMenu(admin, auth.userId, id, {
      diet,
      exclude_allergens: exclude_allergens.length > 0 ? exclude_allergens : undefined,
    });

    return NextResponse.json(menu);
  } catch (err) {
    return errorResponse(err);
  }
}

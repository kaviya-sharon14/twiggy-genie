import { NextResponse } from "next/server";
import { z } from "zod";
import { addToCart } from "@/domain/cart";
import { ALLERGENS, DIETS } from "@/domain/types";
import { getRequestAuth } from "@/server/auth";
import { errorResponse, parseJsonBody } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

const addItemSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(50),
  mode: z.enum(["add", "set"]).optional().default("add"),
  exclude_allergens: z.array(z.enum(ALLERGENS)).optional(),
  diet: z.enum(DIETS).optional(),
  max_total: z.number().int().positive().max(100000).optional(),
});

export async function POST(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await parseJsonBody(req);
  const parsed = addItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminSupabase();
    const cart = await addToCart(admin, auth.userId, parsed.data);
    return NextResponse.json(cart);
  } catch (err) {
    return errorResponse(err);
  }
}

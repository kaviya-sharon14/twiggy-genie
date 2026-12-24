import { NextResponse } from "next/server";
import { viewCart } from "@/domain/cart";
import { getRequestAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const admin = createAdminSupabase();
    const cart = await viewCart(admin, auth.userId);
    return NextResponse.json(cart);
  } catch (err) {
    return errorResponse(err);
  }
}

import { NextResponse } from "next/server";
import { cancelOrder } from "@/domain/orders";
import { getRequestAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const admin = createAdminSupabase();
    const order = await cancelOrder(admin, auth.userId, id, "rest");
    return NextResponse.json(order);
  } catch (err) {
    return errorResponse(err);
  }
}

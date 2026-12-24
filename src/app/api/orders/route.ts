import { NextResponse } from "next/server";
import { z } from "zod";
import { listOrders, placeOrder } from "@/domain/orders";
import { getRequestAuth } from "@/server/auth";
import { errorResponse, parseJsonBody } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

const placeOrderSchema = z.object({
  confirmation_id: z.string().trim().min(1),
  confirm_high_value: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const admin = createAdminSupabase();
    const orders = await listOrders(admin, auth.userId);
    return NextResponse.json({ orders });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await parseJsonBody(req);
  const parsed = placeOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminSupabase();
    const order = await placeOrder(admin, auth.userId, parsed.data, "rest");
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

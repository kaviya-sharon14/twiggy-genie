import { NextResponse } from "next/server";
import { previewOrder } from "@/domain/orders";
import { getRequestAuth } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const admin = createAdminSupabase();
    const preview = await previewOrder(admin, auth.userId, "rest");
    return NextResponse.json(preview);
  } catch (err) {
    return errorResponse(err);
  }
}

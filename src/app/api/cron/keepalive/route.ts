import { NextResponse } from "next/server";
import { safeEqual } from "@/server/auth";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

/**
 * Daily Vercel Cron endpoint protected by CRON_SECRET.
 * Runs a lightweight SELECT so the free-tier Supabase project stays active.
 */
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || cronSecret.length < 16) {
    return NextResponse.json({ error: "CRON_NOT_CONFIGURED" }, { status: 500 });
  }

  const provided =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    req.headers.get("x-cron-secret") ??
    "";

  if (!provided || !safeEqual(provided, cronSecret)) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const admin = createAdminSupabase();
    const { count, error } = await admin
      .from("restaurants")
      .select("id", { count: "exact", head: true });

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({
      ok: true,
      restaurants_count: count ?? 0,
      checked_at: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: "KEEPALIVE_FAILED", message: (err as Error).message },
      { status: 500 }
    );
  }
}

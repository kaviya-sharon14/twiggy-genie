import { NextResponse } from "next/server";
import { safeEqual } from "@/server/auth";
import { getServerEnv } from "@/server/env";
import { seedCatalog } from "@/server/seed";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let adminSecret: string;
  try {
    adminSecret = getServerEnv().ADMIN_SECRET;
  } catch (err) {
    return NextResponse.json(
      { error: "SERVER_MISCONFIGURED", message: (err as Error).message },
      { status: 500 }
    );
  }

  const provided =
    req.headers.get("x-admin-secret") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";

  if (!provided || !safeEqual(provided, adminSecret)) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Valid ADMIN_SECRET is required." },
      { status: 401 }
    );
  }

  try {
    const result = await seedCatalog();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: "SEED_FAILED", message: (err as Error).message },
      { status: 500 }
    );
  }
}

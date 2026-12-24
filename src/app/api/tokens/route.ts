import { NextResponse } from "next/server";
import { z } from "zod";
import { generateOpaqueToken, getRequestAuth, hashToken } from "@/server/auth";
import { errorResponse, parseJsonBody } from "@/server/http";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

const createTokenSchema = z.object({
  label: z.string().trim().min(1).max(40).optional().default("mcp"),
});

export async function POST(req: Request) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await parseJsonBody(req);
  const parsed = createTokenSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR" }, { status: 400 });
  }

  try {
    const rawToken = generateOpaqueToken("tg");
    const admin = createAdminSupabase();
    const { error } = await admin.from("api_tokens").insert({
      user_id: auth.userId,
      token_hash: hashToken(rawToken),
      label: parsed.data.label,
      is_eval: false,
    });
    if (error) {
      throw new Error(error.message);
    }
    return NextResponse.json({ token: rawToken, label: parsed.data.label }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

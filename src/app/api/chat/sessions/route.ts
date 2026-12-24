import { NextResponse } from "next/server";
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
    const sessionId = new URL(req.url).searchParams.get("session_id");

    if (sessionId) {
      const { data: session } = await admin
        .from("chat_sessions")
        .select(
          "id, title, active_confirmation_id, last_preview_at, confirmation_count, created_at"
        )
        .eq("id", sessionId)
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (!session) {
        return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
      }

      const { data: messages } = await admin
        .from("chat_messages")
        .select("id, role, content, tool_traces, created_at")
        .eq("session_id", sessionId)
        .eq("user_id", auth.userId)
        .order("created_at", { ascending: true });

      return NextResponse.json({ session, messages: messages ?? [] });
    }

    const { data: sessions } = await admin
      .from("chat_sessions")
      .select("id, title, active_confirmation_id, last_preview_at, confirmation_count, updated_at")
      .eq("user_id", auth.userId)
      .order("updated_at", { ascending: false })
      .limit(15);

    return NextResponse.json({ sessions: sessions ?? [] });
  } catch (err) {
    return errorResponse(err);
  }
}

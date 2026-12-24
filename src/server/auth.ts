import crypto from "node:crypto";
import { createAdminSupabase, createServerSupabase } from "./supabase";

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateOpaqueToken(prefix = "tg"): string {
  return `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface AuthContext {
  userId: string;
  source: "session" | "token";
  isEval?: boolean;
}

/**
 * Authenticates via `Authorization: Bearer <token>` (hashed lookup in api_tokens).
 * Returns null if header is missing, malformed, revoked, or unknown.
 */
export async function authenticateBearerToken(req: Request): Promise<AuthContext | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return null;

  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;

  const rawToken = match[1].trim();
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("api_tokens")
    .select("id, user_id, is_eval, revoked_at")
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .maybeSingle();

  if (error || !data) return null;

  // Fire-and-forget last_used_at update to avoid adding a DB round-trip to every request.
  void admin
    .from("api_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(
      () => undefined,
      () => undefined
    );

  return {
    userId: data.user_id as string,
    source: "token",
    isEval: Boolean(data.is_eval),
  };
}

/**
 * Authenticates via Supabase Auth session cookie first, falling back to Bearer token.
 */
export async function getRequestAuth(req: Request): Promise<AuthContext | null> {
  const bearer = await authenticateBearerToken(req);
  if (bearer) return bearer;

  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;
    return {
      userId: user.id,
      source: "session",
    };
  } catch {
    return null;
  }
}

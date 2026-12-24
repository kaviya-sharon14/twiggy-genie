import type { SupabaseClient } from "@supabase/supabase-js";

export type AuditSource = "rest" | "mcp" | "agent" | "system";
export type AuditStatus = "ok" | "blocked" | "error";

export async function logAuditEvent(
  admin: SupabaseClient,
  entry: {
    userId: string | null;
    source: AuditSource;
    action: string;
    status: AuditStatus;
    errorCode?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await admin.from("audit_log").insert({
      user_id: entry.userId,
      source: entry.source,
      action: entry.action,
      status: entry.status,
      error_code: entry.errorCode ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch {
    // Audit logging must not crash the primary request path.
  }
}

import type { SupabaseClient } from "@supabase/supabase-js";

const EXPLICIT_YES_PATTERNS: RegExp[] = [
  /^(yes|yep|yeah|yup|sure|ok|okay|confirm|confirmed|go ahead|place (the |my )?order|proceed|do it|order it|approve|approved|haan|ha|sari|seri|aama|ama|pottudunga|order podu|confirm pannunga)[.!,]*$/i,
  /\b(yes[,\s]+(please|go ahead|place|confirm|proceed|order)|i confirm( the order)?|confirm (and |to )?place|place the order|place my order|go ahead and (place|order)|confirm high value|approve (this|the) order)\b/i,
];

const NEGATION_OR_HEDGE_PATTERNS: RegExp[] = [
  /\b(no|nope|nah|nahi|nahin|never|mat\s+karo|don'?t|do not|cancel|stop|wait|hold on|maybe|not sure|not yet|later|change|swap|remove|add|instead|actually|what about|can you|could you|should i)\b/i,
  /\b(venam|vendam|vena|venda|illa|illai|ille|podadha|podatheenga|podadheenga)\b/i,
  /\bpanna(dh|th)[a-z]*\b/i,
  /\?/,
];

/**
 * Deterministic server-side check for whether a user message is an explicit,
 * unambiguous confirmation. Ambiguous replies ("maybe", "looks good?", "ok wait")
 * MUST return false.
 */
export function isExplicitConfirmationMessage(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned || cleaned.length > 160) return false;
  if (NEGATION_OR_HEDGE_PATTERNS.some((re) => re.test(cleaned))) return false;
  return EXPLICIT_YES_PATTERNS.some((re) => re.test(cleaned));
}

export interface GateState {
  sessionId: string;
  activeConfirmationId: string | null;
  lastPreviewAt: string | null;
  confirmationCount: number;
  highValue: boolean;
  highValueChallenged: boolean;
  canPlaceOrder: boolean;
  canConfirmHighValue: boolean;
  reason: string;
}

/**
 * Reads the persisted chat session and confirmation record to determine whether
 * the agent is legally allowed to call place_order in THIS turn.
 *
 * - Normal order (<= ₹2,000): requires >= 1 explicit user confirmation message sent
 *   strictly after the latest preview_order.
 * - High-value order (> ₹2,000): requires 2 SEPARATE explicit user confirmation
 *   messages after preview_order (first triggers HIGH_VALUE_CONFIRMATION_REQUIRED;
 *   second allows confirm_high_value: true).
 */
export async function evaluateConfirmationGate(
  admin: SupabaseClient,
  userId: string,
  sessionId: string
): Promise<GateState> {
  const { data: session } = await admin
    .from("chat_sessions")
    .select("id, active_confirmation_id, last_preview_at, confirmation_count")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!session || !session.active_confirmation_id || !session.last_preview_at) {
    return {
      sessionId,
      activeConfirmationId: null,
      lastPreviewAt: null,
      confirmationCount: 0,
      highValue: false,
      highValueChallenged: false,
      canPlaceOrder: false,
      canConfirmHighValue: false,
      reason:
        "No active preview_order confirmation exists yet. Call preview_order and wait for user confirmation.",
    };
  }

  const { data: conf } = await admin
    .from("confirmations")
    .select("id, high_value, high_value_challenged_at, consumed_at, invalidated_at, expires_at")
    .eq("id", session.active_confirmation_id)
    .eq("user_id", userId)
    .maybeSingle();

  if (
    !conf ||
    conf.consumed_at !== null ||
    conf.invalidated_at !== null ||
    new Date(conf.expires_at as string).getTime() <= Date.now()
  ) {
    return {
      sessionId,
      activeConfirmationId: null,
      lastPreviewAt: session.last_preview_at as string,
      confirmationCount: 0,
      highValue: false,
      highValueChallenged: false,
      canPlaceOrder: false,
      canConfirmHighValue: false,
      reason: "The previous confirmation expired or was invalidated. Call preview_order again.",
    };
  }

  const confirmationCount = Number(session.confirmation_count ?? 0);
  const highValue = Boolean(conf.high_value);
  const highValueChallenged = conf.high_value_challenged_at !== null;

  if (confirmationCount < 1) {
    return {
      sessionId,
      activeConfirmationId: conf.id as string,
      lastPreviewAt: session.last_preview_at as string,
      confirmationCount,
      highValue,
      highValueChallenged,
      canPlaceOrder: false,
      canConfirmHighValue: false,
      reason: "Waiting for the user's explicit confirmation message after preview_order.",
    };
  }

  if (highValue) {
    const canConfirmHighValue = confirmationCount >= 2 && highValueChallenged;
    return {
      sessionId,
      activeConfirmationId: conf.id as string,
      lastPreviewAt: session.last_preview_at as string,
      confirmationCount,
      highValue,
      highValueChallenged,
      // Allowed on count >= 1 so the FIRST call triggers HIGH_VALUE_CONFIRMATION_REQUIRED in DB.
      canPlaceOrder: true,
      canConfirmHighValue,
      reason: canConfirmHighValue
        ? "Two separate explicit confirmations received for high-value order."
        : "High-value order (> ₹2,000): first call triggers challenge; second separate explicit user confirmation is required before confirm_high_value: true.",
    };
  }

  return {
    sessionId,
    activeConfirmationId: conf.id as string,
    lastPreviewAt: session.last_preview_at as string,
    confirmationCount,
    highValue: false,
    highValueChallenged,
    canPlaceOrder: true,
    canConfirmHighValue: false,
    reason: "Explicit user confirmation received after preview_order.",
  };
}

/**
 * Call once per incoming user message BEFORE running the LLM.
 * If the session has an active, valid confirmation from a prior preview_order
 * and this user message is an explicit yes, increments confirmation_count.
 */
export async function recordUserMessageForGate(
  admin: SupabaseClient,
  userId: string,
  sessionId: string,
  userText: string
): Promise<GateState> {
  const { data: session } = await admin
    .from("chat_sessions")
    .select("id, active_confirmation_id, last_preview_at, confirmation_count")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (session?.active_confirmation_id && session.last_preview_at) {
    const { data: conf } = await admin
      .from("confirmations")
      .select("id, consumed_at, invalidated_at, expires_at")
      .eq("id", session.active_confirmation_id)
      .eq("user_id", userId)
      .maybeSingle();

    const valid =
      conf &&
      conf.consumed_at === null &&
      conf.invalidated_at === null &&
      new Date(conf.expires_at as string).getTime() > Date.now();

    if (valid && isExplicitConfirmationMessage(userText)) {
      const nextCount = Number(session.confirmation_count ?? 0) + 1;
      await admin
        .from("chat_sessions")
        .update({
          confirmation_count: nextCount,
          updated_at: new Date().toISOString(),
        })
        .eq("id", sessionId)
        .eq("user_id", userId);
    }
  }

  return evaluateConfirmationGate(admin, userId, sessionId);
}

export async function recordPreviewForGate(
  admin: SupabaseClient,
  userId: string,
  sessionId: string,
  confirmationId: string
): Promise<void> {
  await admin
    .from("chat_sessions")
    .update({
      active_confirmation_id: confirmationId,
      last_preview_at: new Date().toISOString(),
      confirmation_count: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId)
    .eq("user_id", userId);
}

export async function clearGateAfterOrder(
  admin: SupabaseClient,
  userId: string,
  sessionId: string
): Promise<void> {
  await admin
    .from("chat_sessions")
    .update({
      active_confirmation_id: null,
      last_preview_at: null,
      confirmation_count: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId)
    .eq("user_id", userId);
}

import { convertToModelMessages, isStepCount, streamText, type UIMessage } from "ai";
import { NextResponse } from "next/server";
import { getModelCandidates, isRateLimitOrQuotaError } from "@/agent/model";
import { recordUserMessageForGate } from "@/agent/gate";
import { buildGenieSystemPrompt, type ReplyStyle } from "@/agent/prompt";
import { buildGenieTools, type RecordedToolTrace } from "@/agent/tools";
import { getUserUsualOrders } from "@/agent/usual";
import { getProfileByUserId } from "@/domain/search";
import { logAuditEvent } from "@/server/audit";
import { getRequestAuth } from "@/server/auth";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function extractLatestUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role !== "user") continue;
    const textParts = (msg.parts ?? [])
      .filter(
        (p): p is { type: "text"; text: string } => p.type === "text" && typeof p.text === "string"
      )
      .map((p) => p.text);
    if (textParts.length > 0) return textParts.join("\n").trim();
  }
  return "";
}

async function ensureChatSession(
  admin: ReturnType<typeof createAdminSupabase>,
  userId: string,
  requestedSessionId?: string | null,
  firstMessage?: string
): Promise<string> {
  if (requestedSessionId) {
    const { data: existing } = await admin
      .from("chat_sessions")
      .select("id")
      .eq("id", requestedSessionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (existing?.id) return existing.id as string;
  }

  const title = (firstMessage ?? "New order").slice(0, 60) || "New order";
  const { data: created, error } = await admin
    .from("chat_sessions")
    .insert({ user_id: userId, title })
    .select("id")
    .single();

  if (error || !created) {
    throw new Error(`Could not create chat session: ${error?.message}`);
  }
  return created.id as string;
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const auth = await getRequestAuth(req);
  if (!auth) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { messages?: UIMessage[]; sessionId?: string; replyStyle?: ReplyStyle };
  try {
    body = (await req.json()) as {
      messages?: UIMessage[];
      sessionId?: string;
      replyStyle?: ReplyStyle;
    };
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length === 0) {
    return NextResponse.json({ error: "EMPTY_MESSAGES" }, { status: 400 });
  }

  let candidates;
  try {
    candidates = getModelCandidates();
  } catch (err) {
    return NextResponse.json(
      {
        error: "AI_NOT_CONFIGURED",
        message:
          (err instanceof Error ? err.message : "AI provider keys missing.") +
          " Add GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY to your environment.",
      },
      { status: 503 }
    );
  }

  const admin = createAdminSupabase();
  const userText = extractLatestUserText(messages);
  const sessionId = await ensureChatSession(admin, auth.userId, body.sessionId, userText);

  const [profile, gate, usuals] = await Promise.all([
    getProfileByUserId(admin, auth.userId),
    recordUserMessageForGate(admin, auth.userId, sessionId, userText),
    getUserUsualOrders(admin, auth.userId, 3),
    userText
      ? admin.from("chat_messages").insert({
          session_id: sessionId,
          user_id: auth.userId,
          role: "user",
          content: userText,
        })
      : Promise.resolve(null),
  ]);

  const replyStyle: ReplyStyle =
    body.replyStyle === "tanglish" ||
    body.replyStyle === "hinglish" ||
    body.replyStyle === "english"
      ? body.replyStyle
      : "auto";

  const instructions = buildGenieSystemPrompt({ profile, gate, usuals, replyStyle });
  const modelMessages = await convertToModelMessages(messages);

  let lastError: unknown = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const traces: RecordedToolTrace[] = [];

    try {
      const tools = buildGenieTools({
        admin,
        userId: auth.userId,
        sessionId,
        traces,
      });

      const result = streamText({
        model: candidate.model,
        instructions,
        messages: modelMessages,
        tools,
        stopWhen: isStepCount(8),
        providerOptions: {
          google: {
            thinkingConfig: {
              thinkingLevel: "minimal",
            },
          },
        },
        onFinish: async ({ text, usage }) => {
          const latencyMs = Date.now() - startedAt;
          const inputTokens = usage?.inputTokens ?? 0;
          const outputTokens = usage?.outputTokens ?? 0;
          const totalTokens = inputTokens + outputTokens;

          try {
            await admin.from("chat_messages").insert({
              session_id: sessionId,
              user_id: auth.userId,
              role: "assistant",
              content: text || "",
              tool_traces: traces,
            });
            await admin
              .from("chat_sessions")
              .update({ updated_at: new Date().toISOString() })
              .eq("id", sessionId)
              .eq("user_id", auth.userId);
            await logAuditEvent(admin, {
              userId: auth.userId,
              source: "agent",
              action: "chat_turn",
              status: "ok",
              metadata: {
                session_id: sessionId,
                model: `${candidate.provider}:${candidate.modelId}`,
                input_tokens: inputTokens,
                output_tokens: outputTokens,
                total_tokens: totalTokens,
                tool_calls: traces.length,
                latency_ms: latencyMs,
              },
            });
          } catch {
            // Do not break streaming finish if persistence fails.
          }
        },
      });

      return result.toUIMessageStreamResponse({
        headers: {
          "X-Twiggy-Session-Id": sessionId,
          "X-Twiggy-Model": `${candidate.provider}:${candidate.modelId}`,
        },
        onError: (err) => {
          if (isRateLimitOrQuotaError(err)) {
            return "QUOTA_EXHAUSTED: Free AI quota reached. Please try again shortly or browse/order directly.";
          }
          const msg = err instanceof Error ? err.message : "Unexpected AI provider error.";
          return `AGENT_ERROR: ${msg.slice(0, 240)}`;
        },
      });
    } catch (err) {
      lastError = err;
      const hasFallback = i < candidates.length - 1;
      if (hasFallback && isRateLimitOrQuotaError(err)) {
        continue;
      }
      break;
    }
  }

  const friendlyMessage = isRateLimitOrQuotaError(lastError)
    ? "Genie is taking a quick breather because the free AI quota was reached. You can still browse, update your cart, and place orders directly, or retry in a minute."
    : lastError instanceof Error
      ? lastError.message
      : "Genie hit an unexpected error.";

  return NextResponse.json(
    {
      error: isRateLimitOrQuotaError(lastError) ? "QUOTA_EXHAUSTED" : "AGENT_ERROR",
      message: friendlyMessage,
    },
    { status: isRateLimitOrQuotaError(lastError) ? 429 : 500 }
  );
}

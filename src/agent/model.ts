import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";
import { getAiEnv } from "@/server/env";

export interface ModelCandidate {
  provider: "gemini" | "groq";
  modelId: string;
  model: LanguageModel;
}

/**
 * Returns configured LLM candidates in priority order:
 * 1. Free-tier Google Gemini primary
 * 2. Groq fallback on rate-limit / quota errors
 */
export function getModelCandidates(): ModelCandidate[] {
  const aiEnv = getAiEnv();
  const candidates: ModelCandidate[] = [];

  if (aiEnv.GOOGLE_GENERATIVE_AI_API_KEY) {
    const google = createGoogleGenerativeAI({
      apiKey: aiEnv.GOOGLE_GENERATIVE_AI_API_KEY,
    });
    candidates.push({
      provider: "gemini",
      modelId: aiEnv.GEMINI_MODEL,
      model: google(aiEnv.GEMINI_MODEL),
    });
  }

  if (aiEnv.GROQ_API_KEY) {
    const groq = createGroq({
      apiKey: aiEnv.GROQ_API_KEY,
    });
    candidates.push({
      provider: "groq",
      modelId: aiEnv.GROQ_MODEL,
      model: groq(aiEnv.GROQ_MODEL),
    });
  }

  return candidates;
}

export function isRateLimitOrQuotaError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /(429|503|rate.?limit|quota|resource.?exhausted|too many requests|overloaded|high demand|temporarily unavailable|capacity)/i.test(
    text
  );
}

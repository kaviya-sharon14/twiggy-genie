import { z } from "zod";

const booleanFlagSchema = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((val) => val === "true" || val === "1");

const simSpeedSchema = z
  .string()
  .optional()
  .transform((val) => {
    if (!val || val.trim() === "") return 1;
    const parsed = Number(val);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : NaN;
  })
  .refine((val) => !Number.isNaN(val), {
    message: "SIM_SPEED must be a positive number",
  });

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  NEXT_PUBLIC_APP_URL: z.string().url().optional().or(z.literal("")),
});

export const serverEnvSchema = publicEnvSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
  ADMIN_SECRET: z.string().min(16, "ADMIN_SECRET must be at least 16 characters"),
  CRON_SECRET: z.string().min(16).optional().or(z.literal("")),
});

export const aiEnvSchema = z.object({
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional().default(""),
  GEMINI_MODEL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : "gemini-3.5-flash-lite")),
  GROQ_API_KEY: z.string().optional().default(""),
  GROQ_MODEL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : "llama-3.3-70b-versatile")),
});

export const featureFlagsSchema = z.object({
  ENFORCE_OPEN_HOURS: booleanFlagSchema,
  SIM_SPEED: simSpeedSchema,
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type AiEnv = z.infer<typeof aiEnvSchema>;
export type FeatureFlags = z.infer<typeof featureFlagsSchema>;

function formatIssues(issues: z.ZodIssue[]): string {
  return issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`).join("; ");
}

export function parsePublicEnv(raw: Record<string, string | undefined>): PublicEnv {
  const result = publicEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid public environment configuration: ${formatIssues(result.error.issues)}`
    );
  }
  return result.data;
}

export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid server environment configuration: ${formatIssues(result.error.issues)}`
    );
  }
  return result.data;
}

export function parseAiEnv(raw: Record<string, string | undefined>): AiEnv {
  const result = aiEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid AI environment configuration: ${formatIssues(result.error.issues)}`);
  }
  if (!result.data.GOOGLE_GENERATIVE_AI_API_KEY && !result.data.GROQ_API_KEY) {
    throw new Error(
      "Invalid AI environment configuration: at least one of GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY is required"
    );
  }
  return result.data;
}

export function parseFeatureFlags(raw: Record<string, string | undefined>): FeatureFlags {
  const result = featureFlagsSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid feature flag configuration: ${formatIssues(result.error.issues)}`);
  }
  return result.data;
}

export function getPublicEnv(): PublicEnv {
  return parsePublicEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
}

export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv must only be called on the server");
  }
  return parseServerEnv(process.env);
}

export function getAiEnv(): AiEnv {
  if (typeof window !== "undefined") {
    throw new Error("getAiEnv must only be called on the server");
  }
  return parseAiEnv(process.env);
}

export function getFeatureFlags(): FeatureFlags {
  return parseFeatureFlags(process.env);
}

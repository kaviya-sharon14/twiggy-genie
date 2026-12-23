import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getPublicEnv, getServerEnv } from "./env";

export async function createServerSupabase(): Promise<SupabaseClient> {
  const env = getPublicEnv();
  const cookieStore = await cookies();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies; proxy.ts refreshes sessions on requests.
        }
      },
    },
  });
}

let cachedAdminClient: SupabaseClient | null = null;

/**
 * Service-role client bypasses RLS. Every query on user-owned tables using this
 * client MUST explicitly filter by the authenticated user_id.
 */
export function createAdminSupabase(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("createAdminSupabase must never run in the browser");
  }
  if (cachedAdminClient) {
    return cachedAdminClient;
  }
  const env = getServerEnv();
  cachedAdminClient = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cachedAdminClient;
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/profile-form";
import type { Profile } from "@/domain/types";
import { createServerSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  let profile: Profile | null = null;
  let configError: string | null = null;

  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      redirect("/login");
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name, diet, allergens, default_budget, city, address, lat, lng")
      .eq("id", user.id)
      .single();

    if (error || !data) {
      configError = "Profile row not found. Run the Supabase migration first.";
    } else {
      profile = data as Profile;
    }
  } catch (err) {
    // Allow redirect() thrown by Next.js to propagate cleanly.
    if (
      err &&
      typeof err === "object" &&
      "digest" in err &&
      typeof err.digest === "string" &&
      err.digest.startsWith("NEXT_REDIRECT")
    ) {
      throw err;
    }
    configError = (err as Error).message;
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm font-medium text-amber-600 hover:underline">
          ← Twiggy Genie
        </Link>
      </div>
      {configError ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          {configError}
        </div>
      ) : (
        profile && <ProfileForm initialProfile={profile} />
      )}
    </main>
  );
}

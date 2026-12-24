import { redirect } from "next/navigation";
import { ChatWorkbench } from "@/components/chat-workbench";
import { viewCart } from "@/domain/cart";
import { getProfileByUserId } from "@/domain/search";
import { createAdminSupabase, createServerSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string }>;
}) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const sp = await searchParams;
  const admin = createAdminSupabase();
  const [profile, cart] = await Promise.all([
    getProfileByUserId(admin, user.id),
    viewCart(admin, user.id),
  ]);

  return (
    <ChatWorkbench
      profile={profile}
      initialCart={cart}
      initialPrompt={typeof sp.prompt === "string" ? sp.prompt : undefined}
    />
  );
}

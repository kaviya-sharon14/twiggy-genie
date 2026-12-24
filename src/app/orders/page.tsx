import Link from "next/link";
import { redirect } from "next/navigation";
import { OrderTracker } from "@/components/order-tracker";
import { listOrders } from "@/domain/orders";
import { createAdminSupabase, createServerSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const admin = createAdminSupabase();
  const orders = await listOrders(admin, user.id);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/chat" className="text-xs font-medium text-amber-600 hover:underline">
            ← Back to Genie Chat
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Your Orders</h1>
        </div>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500 dark:border-stone-800 dark:bg-stone-900">
          No orders placed yet. Start a chat with Genie to place your first safe order.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <OrderTracker key={order.order_id} orderId={order.order_id} initialOrder={order} />
          ))}
        </div>
      )}
    </main>
  );
}

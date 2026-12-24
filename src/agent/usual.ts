import type { SupabaseClient } from "@supabase/supabase-js";

export interface UsualOrderSummary {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  total: number;
  count: number;
  last_ordered_at: string;
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
  }>;
}

/**
 * Computes the user's most frequently ordered past meals ("your usual")
 * strictly scoped to the authenticated user_id.
 */
export async function getUserUsualOrders(
  admin: SupabaseClient,
  userId: string,
  limit = 3
): Promise<UsualOrderSummary[]> {
  const { data: orders, error } = await admin
    .from("orders")
    .select(
      "id, restaurant_id, total, placed_at, status, restaurants (name), order_items (dish_id, dish_name, quantity, unit_price)"
    )
    .eq("user_id", userId)
    .neq("status", "CANCELLED")
    .order("placed_at", { ascending: false })
    .limit(20);

  if (error || !orders || orders.length === 0) return [];

  const grouped = new Map<string, UsualOrderSummary>();

  for (const row of orders as Array<{
    id: string;
    restaurant_id: string;
    total: number;
    placed_at: string;
    restaurants: { name?: string } | Array<{ name?: string }> | null;
    order_items: Array<{
      dish_id: string;
      dish_name: string;
      quantity: number;
      unit_price: number;
    }>;
  }>) {
    const items = [...(row.order_items ?? [])].sort((a, b) => a.dish_id.localeCompare(b.dish_id));
    if (items.length === 0) continue;

    const signature = `${row.restaurant_id}:${items.map((i) => `${i.dish_id}x${i.quantity}`).join(",")}`;
    const restObj = Array.isArray(row.restaurants) ? row.restaurants[0] : row.restaurants;
    const existing = grouped.get(signature);

    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(signature, {
        order_id: row.id,
        restaurant_id: row.restaurant_id,
        restaurant_name: restObj?.name ?? row.restaurant_id,
        total: row.total,
        count: 1,
        last_ordered_at: row.placed_at,
        items,
      });
    }
  }

  return [...grouped.values()]
    .sort((a, b) => b.count - a.count || b.last_ordered_at.localeCompare(a.last_ordered_at))
    .slice(0, limit);
}

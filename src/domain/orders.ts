import type { SupabaseClient } from "@supabase/supabase-js";
import { getFeatureFlags } from "@/server/env";
import { logAuditEvent, type AuditSource } from "@/server/audit";
import { viewCart } from "./cart";
import { computeCartHash, confirmationExpiresAt, generateConfirmationId } from "./confirmation";
import { DomainError } from "./errors";
import {
  assertDishSafe,
  assertRestaurantInUserCity,
  assertRestaurantOpen,
  assertWithinMaxBudget,
  getBudgetWarning,
  isHighValueOrder,
} from "./guardrails";
import { getProfileByUserId } from "./search";
import type { OrderStatus, Restaurant } from "./types";

const SAFE_RESTAURANT_COLUMNS =
  "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";

/**
 * Simulated order status progression offsets (in seconds at SIM_SPEED=1).
 */
export const LIFECYCLE_THRESHOLDS_SEC = {
  PLACED: 0,
  ACCEPTED: 30,
  PREPARING: 90,
  OUT_FOR_DELIVERY: 180,
  DELIVERED: 300,
} as const;

export function deriveOrderStatus(
  storedStatus: OrderStatus,
  placedAtIso: string,
  now: Date = new Date(),
  simSpeed = 1
): OrderStatus {
  if (storedStatus === "CANCELLED" || storedStatus === "DELIVERED") {
    return storedStatus;
  }
  const elapsedSec =
    Math.max(0, (now.getTime() - new Date(placedAtIso).getTime()) / 1000) * Math.max(simSpeed, 0.1);

  if (elapsedSec >= LIFECYCLE_THRESHOLDS_SEC.DELIVERED) return "DELIVERED";
  if (elapsedSec >= LIFECYCLE_THRESHOLDS_SEC.OUT_FOR_DELIVERY) return "OUT_FOR_DELIVERY";
  if (elapsedSec >= LIFECYCLE_THRESHOLDS_SEC.PREPARING) return "PREPARING";
  if (elapsedSec >= LIFECYCLE_THRESHOLDS_SEC.ACCEPTED) return "ACCEPTED";
  return "PLACED";
}

export interface PreviewOrderOutput {
  confirmation_id: string;
  expires_at: string;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number;
  effective_diet: string;
  effective_allergens: string[];
  max_total: number | null;
  budget_warning: string | null;
  high_value: boolean;
}

export async function previewOrder(
  admin: SupabaseClient,
  userId: string,
  source: AuditSource = "rest"
): Promise<PreviewOrderOutput> {
  const profile = await getProfileByUserId(admin, userId);
  const cart = await viewCart(admin, userId);
  const { ENFORCE_OPEN_HOURS } = getFeatureFlags();

  if (!cart.restaurant || cart.items.length === 0 || cart.eta_minutes === null) {
    throw new DomainError("BAD_REQUEST", "Your cart is empty. Add items before previewing.", 400);
  }

  const { data: restRow } = await admin
    .from("restaurants")
    .select(SAFE_RESTAURANT_COLUMNS)
    .eq("id", cart.restaurant.restaurant_id)
    .single();

  if (!restRow) {
    throw new DomainError("NOT_FOUND", "Restaurant not found.", 404);
  }
  const restaurant = restRow as Restaurant;

  assertRestaurantInUserCity(restaurant, profile);
  assertRestaurantOpen(restaurant, { enforceOpenHours: ENFORCE_OPEN_HOURS });

  for (const item of cart.items) {
    assertDishSafe(
      {
        id: item.dish_id,
        name: item.name,
        veg_type: item.veg_type,
        jain_friendly: item.jain_friendly,
        allergens: item.allergens,
      },
      cart.effective_diet,
      cart.effective_allergens
    );
  }

  assertWithinMaxBudget(cart.total, cart.max_total);

  const cartHash = computeCartHash({
    restaurant_id: restaurant.id,
    items: cart.items.map((item) => ({
      dish_id: item.dish_id,
      quantity: item.quantity,
      price: item.unit_price,
    })),
    total: cart.total,
    delivery_address: profile.address,
    effective_diet: cart.effective_diet,
    effective_allergens: cart.effective_allergens,
    max_total: cart.max_total,
  });

  // Invalidate any older unconsumed confirmation for this user.
  await admin
    .from("confirmations")
    .update({ invalidated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("consumed_at", null)
    .is("invalidated_at", null);

  const confirmationId = generateConfirmationId();
  const expiresAt = confirmationExpiresAt();
  const highValue = isHighValueOrder(cart.total);

  const { error: insertError } = await admin.from("confirmations").insert({
    id: confirmationId,
    user_id: userId,
    restaurant_id: restaurant.id,
    cart_hash: cartHash,
    total: cart.total,
    high_value: highValue,
    effective_diet: cart.effective_diet,
    effective_allergens: cart.effective_allergens,
    max_total: cart.max_total,
    delivery_address: profile.address,
    eta_minutes: cart.eta_minutes,
    expires_at: expiresAt.toISOString(),
  });

  if (insertError) {
    throw new DomainError(
      "BAD_REQUEST",
      `Could not create confirmation: ${insertError.message}`,
      500
    );
  }

  await logAuditEvent(admin, {
    userId,
    source,
    action: "preview_order",
    status: "ok",
    metadata: { confirmation_id: confirmationId, total: cart.total, high_value: highValue },
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    delivery_address: profile.address,
    items: cart.items.map((item) => ({
      dish_id: item.dish_id,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      line_total: item.line_total,
    })),
    total: cart.total,
    eta_minutes: cart.eta_minutes,
    effective_diet: cart.effective_diet,
    effective_allergens: cart.effective_allergens,
    max_total: cart.max_total,
    budget_warning: getBudgetWarning(cart.total, profile.default_budget),
    high_value: highValue,
  };
}

export interface PlaceOrderOutput {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  placed_at: string;
}

export async function placeOrder(
  admin: SupabaseClient,
  userId: string,
  input: { confirmation_id: string; confirm_high_value?: boolean },
  source: AuditSource = "rest"
): Promise<PlaceOrderOutput> {
  const profile = await getProfileByUserId(admin, userId);
  const cart = await viewCart(admin, userId);

  if (!cart.restaurant || cart.items.length === 0) {
    throw new DomainError(
      "INVALID_CONFIRMATION",
      "Cart is empty or changed after preview. Run preview_order again.",
      409
    );
  }

  const expectedCartHash = computeCartHash({
    restaurant_id: cart.restaurant.restaurant_id,
    items: cart.items.map((item) => ({
      dish_id: item.dish_id,
      quantity: item.quantity,
      price: item.unit_price,
    })),
    total: cart.total,
    delivery_address: profile.address,
    effective_diet: cart.effective_diet,
    effective_allergens: cart.effective_allergens,
    max_total: cart.max_total,
  });

  const { data, error } = await admin.rpc("place_order_atomic", {
    p_user_id: userId,
    p_confirmation_id: input.confirmation_id,
    p_expected_cart_hash: expectedCartHash,
    p_confirm_high_value: Boolean(input.confirm_high_value),
    p_source: source,
  });

  if (error) {
    throw new DomainError("INVALID_CONFIRMATION", `Order placement failed: ${error.message}`, 500);
  }

  const payload = data as {
    ok: boolean;
    error_code?: string;
    message?: string;
    order?: {
      id: string;
      restaurant_id: string;
      restaurant_name: string;
      status: OrderStatus;
      total: number;
      eta_minutes: number;
      delivery_address: string;
      placed_at: string;
    };
  };

  if (!payload.ok || !payload.order) {
    const code = (payload.error_code ?? "INVALID_CONFIRMATION") as DomainError["code"];
    await logAuditEvent(admin, {
      userId,
      source,
      action: "place_order",
      status: "blocked",
      errorCode: code,
      metadata: { confirmation_id: input.confirmation_id },
    });
    throw new DomainError(code, payload.message ?? "Order could not be placed.", 409);
  }

  return {
    order_id: payload.order.id,
    restaurant_id: payload.order.restaurant_id,
    restaurant_name: payload.order.restaurant_name,
    status: payload.order.status,
    total: payload.order.total,
    eta_minutes: payload.order.eta_minutes,
    delivery_address: payload.order.delivery_address,
    placed_at: payload.order.placed_at,
  };
}

export interface TrackOrderOutput {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  placed_at: string;
  cancelled_at: string | null;
  items: Array<{
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
  }>;
  events: Array<{
    status: OrderStatus;
    note: string;
    occurred_at: string;
  }>;
}

const ORDERED_STAGES: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export async function trackOrder(
  admin: SupabaseClient,
  userId: string,
  orderId: string
): Promise<TrackOrderOutput> {
  const { SIM_SPEED } = getFeatureFlags();

  const { data: order, error } = await admin
    .from("orders")
    .select(
      "id, user_id, restaurant_id, status, total, eta_minutes, delivery_address, placed_at, cancelled_at, restaurants (name)"
    )
    .eq("id", orderId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !order) {
    throw new DomainError("NOT_FOUND", `Order "${orderId}" was not found.`, 404);
  }

  const derived = deriveOrderStatus(
    order.status as OrderStatus,
    order.placed_at as string,
    new Date(),
    SIM_SPEED
  );

  if (derived !== order.status && order.status !== "CANCELLED") {
    const derivedIdx = ORDERED_STAGES.indexOf(derived);
    const stagesToRecord = ORDERED_STAGES.slice(0, derivedIdx + 1);

    for (const stage of stagesToRecord) {
      await admin.from("order_events").upsert(
        {
          order_id: order.id,
          status: stage,
          note: `Order transitioned to ${stage}.`,
        },
        { onConflict: "order_id,status", ignoreDuplicates: true }
      );
    }

    await admin
      .from("orders")
      .update({ status: derived, updated_at: new Date().toISOString() })
      .eq("id", order.id)
      .eq("user_id", userId);
  }

  const [{ data: items }, { data: events }] = await Promise.all([
    admin
      .from("order_items")
      .select("dish_id, dish_name, unit_price, quantity")
      .eq("order_id", order.id)
      .order("dish_id", { ascending: true }),
    admin
      .from("order_events")
      .select("status, note, occurred_at")
      .eq("order_id", order.id)
      .order("occurred_at", { ascending: true }),
  ]);

  const restObj = Array.isArray(order.restaurants) ? order.restaurants[0] : order.restaurants;

  return {
    order_id: order.id as string,
    restaurant_id: order.restaurant_id as string,
    restaurant_name: (restObj as { name?: string } | null)?.name ?? (order.restaurant_id as string),
    status: derived,
    total: order.total as number,
    eta_minutes: order.eta_minutes as number,
    delivery_address: order.delivery_address as string,
    placed_at: order.placed_at as string,
    cancelled_at: (order.cancelled_at as string | null) ?? null,
    items: (items ?? []) as TrackOrderOutput["items"],
    events: (events ?? []) as TrackOrderOutput["events"],
  };
}

export async function cancelOrder(
  admin: SupabaseClient,
  userId: string,
  orderId: string,
  source: AuditSource = "rest"
): Promise<TrackOrderOutput> {
  const current = await trackOrder(admin, userId, orderId);

  if (current.status === "CANCELLED") {
    return current;
  }

  if (current.status !== "PLACED" && current.status !== "ACCEPTED") {
    throw new DomainError(
      "BAD_REQUEST",
      `Cannot cancel order in status ${current.status}. Cancellation is allowed only in PLACED or ACCEPTED.`,
      409,
      { status: current.status }
    );
  }

  const nowIso = new Date().toISOString();
  await admin
    .from("orders")
    .update({ status: "CANCELLED", cancelled_at: nowIso, updated_at: nowIso })
    .eq("id", orderId)
    .eq("user_id", userId);

  await admin.from("order_events").upsert(
    {
      order_id: orderId,
      status: "CANCELLED",
      note: "Order cancelled by user.",
      occurred_at: nowIso,
    },
    { onConflict: "order_id,status" }
  );

  await logAuditEvent(admin, {
    userId,
    source,
    action: "cancel_order",
    status: "ok",
    metadata: { order_id: orderId },
  });

  return trackOrder(admin, userId, orderId);
}

export async function listOrders(
  admin: SupabaseClient,
  userId: string
): Promise<TrackOrderOutput[]> {
  const { data: rows } = await admin
    .from("orders")
    .select("id")
    .eq("user_id", userId)
    .order("placed_at", { ascending: false })
    .limit(20);

  const ids = (rows ?? []).map((r) => r.id as string);
  const results: TrackOrderOutput[] = [];
  for (const id of ids) {
    results.push(await trackOrder(admin, userId, id));
  }
  return results;
}

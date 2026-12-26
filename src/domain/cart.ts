import type { SupabaseClient } from "@supabase/supabase-js";
import { getFeatureFlags } from "@/server/env";
import { calculateEtaMinutes } from "./eta";
import { DomainError } from "./errors";
import {
  assertDishSafe,
  assertRestaurantInUserCity,
  assertRestaurantOpen,
  assertWithinMaxBudget,
  getBudgetWarning,
  isHighValueOrder,
  resolveEffectiveAllergens,
  resolveEffectiveDiet,
} from "./guardrails";
import { getProfileByUserId } from "./search";
import type { CartItemWithDish, CartRecord, Diet, Dish, Restaurant } from "./types";

const SAFE_RESTAURANT_COLUMNS =
  "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";
const SAFE_DISH_COLUMNS =
  "id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating";

export interface CartView {
  cart_id: string;
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    cuisine: string;
  } | null;
  items: CartItemWithDish[];
  total: number;
  item_count: number;
  eta_minutes: number | null;
  effective_diet: Diet;
  effective_allergens: string[];
  max_total: number | null;
  budget_warning: string | null;
  high_value: boolean;
}

export interface AddToCartInput {
  dish_id: string;
  quantity: number;
  mode?: "add" | "set";
  exclude_allergens?: string[];
  diet?: Diet;
  max_total?: number;
}

export async function getOrCreateCart(admin: SupabaseClient, userId: string): Promise<CartRecord> {
  const { error: upsertError } = await admin
    .from("carts")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });

  if (upsertError) {
    throw new DomainError("BAD_REQUEST", `Could not initialize cart: ${upsertError.message}`, 500);
  }

  const { data, error: selectError } = await admin
    .from("carts")
    .select("id, user_id, restaurant_id, extra_allergens, diet_override, max_total")
    .eq("user_id", userId)
    .single();

  if (selectError || !data) {
    throw new DomainError(
      "BAD_REQUEST",
      `Could not initialize cart: ${selectError?.message ?? "row not found"}`,
      500
    );
  }
  return data as CartRecord;
}

export async function invalidatePendingConfirmations(
  admin: SupabaseClient,
  userId: string
): Promise<void> {
  await admin
    .from("confirmations")
    .update({ invalidated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("consumed_at", null)
    .is("invalidated_at", null);
}

export async function viewCart(admin: SupabaseClient, userId: string): Promise<CartView> {
  const profile = await getProfileByUserId(admin, userId);
  const cart = await getOrCreateCart(admin, userId);

  const effectiveDiet = resolveEffectiveDiet(profile.diet, cart.diet_override);
  const effectiveAllergens = resolveEffectiveAllergens(profile.allergens, cart.extra_allergens);

  if (!cart.restaurant_id) {
    return {
      cart_id: cart.id,
      restaurant: null,
      items: [],
      total: 0,
      item_count: 0,
      eta_minutes: null,
      effective_diet: effectiveDiet,
      effective_allergens: effectiveAllergens,
      max_total: cart.max_total,
      budget_warning: null,
      high_value: false,
    };
  }

  const { data: restRow } = await admin
    .from("restaurants")
    .select(SAFE_RESTAURANT_COLUMNS)
    .eq("id", cart.restaurant_id)
    .maybeSingle();

  const { data: rows } = await admin
    .from("cart_items")
    .select(`dish_id, quantity, dishes (${SAFE_DISH_COLUMNS})`)
    .eq("cart_id", cart.id)
    .order("dish_id", { ascending: true });

  const items: CartItemWithDish[] = [];
  let total = 0;
  let itemCount = 0;
  const prepList: number[] = [];

  for (const row of (rows ?? []) as Array<{
    dish_id: string;
    quantity: number;
    dishes: Dish | Dish[] | null;
  }>) {
    const dish = Array.isArray(row.dishes) ? row.dishes[0] : row.dishes;
    if (!dish) continue;
    const lineTotal = dish.price * row.quantity;
    total += lineTotal;
    itemCount += row.quantity;
    prepList.push(dish.prep_minutes);

    items.push({
      dish_id: dish.id,
      name: dish.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
      unit_price: dish.price,
      quantity: row.quantity,
      line_total: lineTotal,
      prep_minutes: dish.prep_minutes,
    });
  }

  const restaurant = restRow as Restaurant | null;
  const eta =
    restaurant && prepList.length > 0
      ? calculateEtaMinutes(prepList, restaurant.lat, restaurant.lng, profile.lat, profile.lng)
      : null;

  return {
    cart_id: cart.id,
    restaurant: restaurant
      ? {
          restaurant_id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
        }
      : null,
    items,
    total,
    item_count: itemCount,
    eta_minutes: eta,
    effective_diet: effectiveDiet,
    effective_allergens: effectiveAllergens,
    max_total: cart.max_total,
    budget_warning: getBudgetWarning(total, profile.default_budget),
    high_value: isHighValueOrder(total),
  };
}

export async function addToCart(
  admin: SupabaseClient,
  userId: string,
  input: AddToCartInput
): Promise<CartView> {
  const mode = input.mode ?? "add";
  if (!Number.isInteger(input.quantity) || input.quantity < 0) {
    throw new DomainError("BAD_REQUEST", "Quantity must be a non-negative integer.", 400);
  }
  if (mode === "add" && input.quantity <= 0) {
    throw new DomainError("BAD_REQUEST", "Quantity must be at least 1 when mode is 'add'.", 400);
  }

  const profile = await getProfileByUserId(admin, userId);
  const cart = await getOrCreateCart(admin, userId);
  const { ENFORCE_OPEN_HOURS } = getFeatureFlags();

  const { data: dishRow, error: dishError } = await admin
    .from("dishes")
    .select(SAFE_DISH_COLUMNS)
    .eq("id", input.dish_id)
    .maybeSingle();

  if (dishError || !dishRow) {
    throw new DomainError("NOT_FOUND", `Dish "${input.dish_id}" was not found.`, 404);
  }
  const dish = dishRow as Dish;

  const { data: restRow, error: restError } = await admin
    .from("restaurants")
    .select(SAFE_RESTAURANT_COLUMNS)
    .eq("id", dish.restaurant_id)
    .maybeSingle();

  if (restError || !restRow) {
    throw new DomainError("NOT_FOUND", `Restaurant "${dish.restaurant_id}" was not found.`, 404);
  }
  const restaurant = restRow as Restaurant;

  // Enforce city and closed restaurant rules everywhere.
  assertRestaurantInUserCity(restaurant, profile);
  assertRestaurantOpen(restaurant, { enforceOpenHours: ENFORCE_OPEN_HOURS });

  // Merge strictness-only safety restrictions (never relaxed).
  const nextDiet = resolveEffectiveDiet(
    resolveEffectiveDiet(profile.diet, cart.diet_override),
    input.diet
  );
  const nextAllergens = resolveEffectiveAllergens(
    profile.allergens,
    cart.extra_allergens,
    input.exclude_allergens
  );
  const nextMaxTotal =
    input.max_total !== undefined
      ? cart.max_total !== null
        ? Math.min(cart.max_total, input.max_total)
        : input.max_total
      : cart.max_total;

  // Handle removal via mode="set", quantity=0
  if (mode === "set" && input.quantity === 0) {
    await admin.from("cart_items").delete().eq("cart_id", cart.id).eq("dish_id", dish.id);

    const { count } = await admin
      .from("cart_items")
      .select("id", { count: "exact", head: true })
      .eq("cart_id", cart.id);

    await admin
      .from("carts")
      .update({
        restaurant_id: (count ?? 0) === 0 ? null : cart.restaurant_id,
        extra_allergens:
          (count ?? 0) === 0 ? [] : nextAllergens.filter((a) => !profile.allergens.includes(a)),
        diet_override: (count ?? 0) === 0 ? null : nextDiet,
        max_total: (count ?? 0) === 0 ? null : nextMaxTotal,
        updated_at: new Date().toISOString(),
      })
      .eq("id", cart.id)
      .eq("user_id", userId);

    await invalidatePendingConfirmations(admin, userId);
    return viewCart(admin, userId);
  }

  // Enforce diet & allergen rules before adding/updating item.
  assertDishSafe(dish, nextDiet, nextAllergens);

  // Enforce single restaurant per cart.
  if (cart.restaurant_id && cart.restaurant_id !== restaurant.id) {
    throw new DomainError(
      "BAD_REQUEST",
      `Your cart already contains items from restaurant ${cart.restaurant_id}. Remove them before ordering from ${restaurant.name} (${restaurant.id}).`,
      409,
      { current_restaurant_id: cart.restaurant_id, requested_restaurant_id: restaurant.id }
    );
  }

  // Fetch current items to verify budget and safety of existing cart with tightened rules.
  const { data: existingRows } = await admin
    .from("cart_items")
    .select(`dish_id, quantity, dishes (${SAFE_DISH_COLUMNS})`)
    .eq("cart_id", cart.id);

  let projectedTotal = 0;
  let newQuantityForDish = input.quantity;

  for (const row of (existingRows ?? []) as Array<{
    dish_id: string;
    quantity: number;
    dishes: Dish | Dish[] | null;
  }>) {
    const existingDish = Array.isArray(row.dishes) ? row.dishes[0] : row.dishes;
    if (!existingDish) continue;

    if (row.dish_id === dish.id) {
      newQuantityForDish = mode === "add" ? row.quantity + input.quantity : input.quantity;
    } else {
      assertDishSafe(existingDish, nextDiet, nextAllergens);
      projectedTotal += existingDish.price * row.quantity;
    }
  }

  projectedTotal += dish.price * newQuantityForDish;
  assertWithinMaxBudget(projectedTotal, nextMaxTotal);

  const extraOnly = nextAllergens.filter(
    (a) => !profile.allergens.map((p) => p.toLowerCase()).includes(a)
  );

  await admin
    .from("carts")
    .update({
      restaurant_id: restaurant.id,
      extra_allergens: extraOnly,
      diet_override: nextDiet,
      max_total: nextMaxTotal,
      updated_at: new Date().toISOString(),
    })
    .eq("id", cart.id)
    .eq("user_id", userId);

  const { error: upsertError } = await admin.from("cart_items").upsert(
    {
      cart_id: cart.id,
      dish_id: dish.id,
      quantity: newQuantityForDish,
    },
    { onConflict: "cart_id,dish_id" }
  );

  if (upsertError) {
    throw new DomainError("BAD_REQUEST", `Failed to update cart item: ${upsertError.message}`, 500);
  }

  await invalidatePendingConfirmations(admin, userId);
  return viewCart(admin, userId);
}

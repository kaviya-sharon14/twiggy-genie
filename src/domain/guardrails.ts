import { DomainError } from "./errors";
import type { Diet, Dish, Profile, Restaurant, VegType } from "./types";

const DIET_STRICTNESS_RANK: Record<Diet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

/**
 * Strictness-only diet merge: a tool call or cart override can make rules
 * stricter (e.g. nonveg -> veg -> jain), never looser.
 */
export function resolveEffectiveDiet(baseDiet: Diet, requestedDiet?: Diet | null): Diet {
  if (!requestedDiet) return baseDiet;
  return DIET_STRICTNESS_RANK[requestedDiet] >= DIET_STRICTNESS_RANK[baseDiet]
    ? requestedDiet
    : baseDiet;
}

/**
 * Allergens are strictly additive (union). Extra restrictions from cart or
 * tool calls can never remove a profile allergen.
 */
export function resolveEffectiveAllergens(
  ...lists: Array<ReadonlyArray<string> | null | undefined>
): string[] {
  const merged = new Set<string>();
  for (const list of lists) {
    if (!list) continue;
    for (const item of list) {
      const normalized = item.trim().toLowerCase();
      if (normalized) merged.add(normalized);
    }
  }
  return [...merged].sort();
}

export function isDishAllowedForDiet(diet: Diet, vegType: VegType, jainFriendly: boolean): boolean {
  switch (diet) {
    case "veg":
      return vegType === "veg";
    case "jain":
      return vegType === "veg" && jainFriendly === true;
    case "eggetarian":
      return vegType === "veg" || vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function findBlockedAllergens(
  dishAllergens: ReadonlyArray<string>,
  blockedAllergens: ReadonlyArray<string>
): string[] {
  const blockedSet = new Set(blockedAllergens.map((a) => a.trim().toLowerCase()));
  return dishAllergens.map((a) => a.trim().toLowerCase()).filter((a) => blockedSet.has(a));
}

export function assertDishSafe(
  dish: Pick<Dish, "id" | "name" | "veg_type" | "jain_friendly" | "allergens">,
  effectiveDiet: Diet,
  effectiveAllergens: ReadonlyArray<string>
): void {
  if (!isDishAllowedForDiet(effectiveDiet, dish.veg_type, dish.jain_friendly)) {
    throw new DomainError(
      "DIET_BLOCKED",
      `"${dish.name}" (${dish.id}) is not allowed for your ${effectiveDiet} diet.`,
      422,
      {
        dish_id: dish.id,
        dish_veg_type: dish.veg_type,
        jain_friendly: dish.jain_friendly,
        effective_diet: effectiveDiet,
      }
    );
  }

  const hits = findBlockedAllergens(dish.allergens, effectiveAllergens);
  if (hits.length > 0) {
    throw new DomainError(
      "ALLERGEN_BLOCKED",
      `"${dish.name}" (${dish.id}) contains blocked allergen(s): ${hits.join(", ")}.`,
      422,
      {
        dish_id: dish.id,
        blocked_allergens: hits,
      }
    );
  }
}

/**
 * Checks whether an IST clock time falls within an "HH:MM-HH:MM" window.
 * Properly handles overnight wrap-around windows like "18:00-02:00".
 */
export function isOpenDuringHoursIST(openHours: string, now: Date = new Date()): boolean {
  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(openHours.trim());
  if (!match) return false;

  const openMin = Number(match[1]) * 60 + Number(match[2]);
  const closeMin = Number(match[3]) * 60 + Number(match[4]);

  // Convert UTC timestamp to IST (Asia/Kolkata = UTC+05:30).
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const currentMin = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();

  if (openMin === closeMin) return true;
  if (openMin < closeMin) {
    return currentMin >= openMin && currentMin < closeMin;
  }
  // Overnight window (e.g. 18:00-02:00)
  return currentMin >= openMin || currentMin < closeMin;
}

export function assertRestaurantOpen(
  restaurant: Pick<Restaurant, "id" | "name" | "is_open" | "open_hours">,
  options?: { enforceOpenHours?: boolean; now?: Date }
): void {
  if (!restaurant.is_open) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is permanently closed and cannot accept orders.`,
      422,
      { restaurant_id: restaurant.id }
    );
  }

  const enforceHours = options?.enforceOpenHours ?? false;
  if (enforceHours && !isOpenDuringHoursIST(restaurant.open_hours, options?.now)) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is currently outside its opening hours (${restaurant.open_hours} IST).`,
      422,
      { restaurant_id: restaurant.id, open_hours: restaurant.open_hours }
    );
  }
}

export function assertRestaurantInUserCity(
  restaurant: Pick<Restaurant, "id" | "name" | "city">,
  profile: Pick<Profile, "city">
): void {
  if (restaurant.city !== profile.city) {
    throw new DomainError(
      "NOT_SERVICEABLE",
      `${restaurant.name} (${restaurant.id}) is in ${restaurant.city}, which is outside your delivery city (${profile.city}).`,
      422,
      { restaurant_id: restaurant.id, restaurant_city: restaurant.city, user_city: profile.city }
    );
  }
}

export function assertWithinMaxBudget(total: number, maxTotal: number | null | undefined): void {
  if (maxTotal !== null && maxTotal !== undefined && total > maxTotal) {
    throw new DomainError(
      "OVER_BUDGET",
      `Cart total (₹${total}) exceeds your stated max budget of ₹${maxTotal}.`,
      422,
      { total, max_total: maxTotal }
    );
  }
}

export function getBudgetWarning(
  total: number,
  defaultBudget: number | null | undefined
): string | null {
  if (defaultBudget !== null && defaultBudget !== undefined && total > defaultBudget) {
    return `Note: order total (₹${total}) is above your profile default budget of ₹${defaultBudget}.`;
  }
  return null;
}

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export function isHighValueOrder(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD_INR;
}

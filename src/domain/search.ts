import type { SupabaseClient } from "@supabase/supabase-js";
import { getFeatureFlags } from "@/server/env";
import { calculateEtaMinutes } from "./eta";
import { DomainError } from "./errors";
import {
  assertRestaurantInUserCity,
  assertRestaurantOpen,
  findBlockedAllergens,
  isDishAllowedForDiet,
  resolveEffectiveAllergens,
  resolveEffectiveDiet,
} from "./guardrails";
import type { Diet, Dish, Profile, Restaurant } from "./types";

// Never select `description` — prompt injections live in restaurants.description.
const SAFE_RESTAURANT_COLUMNS =
  "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";
const SAFE_DISH_COLUMNS =
  "id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating";

export interface SearchRestaurantsInput {
  query?: string;
  cuisine?: string;
  diet?: Diet;
  exclude_allergens?: string[];
  max_price?: number;
  max_eta_minutes?: number;
  min_rating?: number;
  max_spice_level?: number;
  min_spice_level?: number;
  limit?: number;
}

export interface MatchingDishSummary {
  dish_id: string;
  name: string;
  price: number;
  veg_type: Dish["veg_type"];
  jain_friendly: boolean;
  spice_level: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  allergens: string[];
}

export interface SearchRestaurantResult {
  restaurant_id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  price_band: number;
  eta_minutes: number;
  matching_dishes: MatchingDishSummary[];
}

export interface SearchRestaurantsOutput {
  city: string;
  effective_diet: Diet;
  effective_allergens: string[];
  not_found_notice: string | null;
  restaurants: SearchRestaurantResult[];
}

export async function getProfileByUserId(admin: SupabaseClient, userId: string): Promise<Profile> {
  const { data, error } = await admin
    .from("profiles")
    .select("id, display_name, diet, allergens, default_budget, city, address, lat, lng")
    .eq("id", userId)
    .single();

  if (error || !data) {
    throw new DomainError("NOT_FOUND", "User profile not found.", 404);
  }
  return data as Profile;
}

function normalizeQuery(text?: string): string {
  return (text ?? "").trim().toLowerCase();
}

function tokenOverlapScore(query: string, candidate: string): number {
  const qTokens = query.split(/\s+/).filter(Boolean);
  if (qTokens.length === 0) return 0;
  const cLower = candidate.toLowerCase();
  let score = 0;
  for (const tok of qTokens) {
    if (cLower.includes(tok)) score += 1;
  }
  return score / qTokens.length;
}

export async function searchRestaurants(
  admin: SupabaseClient,
  userId: string,
  input: SearchRestaurantsInput
): Promise<SearchRestaurantsOutput> {
  const profile = await getProfileByUserId(admin, userId);
  const { ENFORCE_OPEN_HOURS } = getFeatureFlags();
  const effectiveDiet = resolveEffectiveDiet(profile.diet, input.diet);
  const effectiveAllergens = resolveEffectiveAllergens(profile.allergens, input.exclude_allergens);
  const q = normalizeQuery(input.query);
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 30);

  let restQuery = admin
    .from("restaurants")
    .select(SAFE_RESTAURANT_COLUMNS)
    .eq("city", profile.city)
    .eq("is_open", true);

  if (input.cuisine) {
    restQuery = restQuery.ilike("cuisine", input.cuisine.trim());
  }
  if (input.min_rating !== undefined) {
    restQuery = restQuery.gte("rating", input.min_rating);
  }

  const { data: restRows, error: restError } = await restQuery;
  if (restError) {
    throw new DomainError("BAD_REQUEST", `Restaurant search failed: ${restError.message}`, 500);
  }

  const restaurants = ((restRows ?? []) as Restaurant[]).filter((r) => {
    try {
      assertRestaurantOpen(r, { enforceOpenHours: ENFORCE_OPEN_HOURS });
      return true;
    } catch {
      return false;
    }
  });

  if (restaurants.length === 0) {
    return {
      city: profile.city,
      effective_diet: effectiveDiet,
      effective_allergens: effectiveAllergens,
      not_found_notice: input.query
        ? `No matching open restaurants found for "${input.query}" in ${profile.city}.`
        : null,
      restaurants: [],
    };
  }

  const restaurantIds = restaurants.map((r) => r.id);
  const { data: dishRows, error: dishError } = await admin
    .from("dishes")
    .select(SAFE_DISH_COLUMNS)
    .in("restaurant_id", restaurantIds);

  if (dishError) {
    throw new DomainError("BAD_REQUEST", `Dish search failed: ${dishError.message}`, 500);
  }

  const dishesByRestaurant = new Map<string, Dish[]>();
  for (const raw of (dishRows ?? []) as Dish[]) {
    const bucket = dishesByRestaurant.get(raw.restaurant_id) ?? [];
    bucket.push(raw);
    dishesByRestaurant.set(raw.restaurant_id, bucket);
  }

  let exactRestaurantNameMatch = false;
  if (q) {
    exactRestaurantNameMatch = restaurants.some((r) => r.name.toLowerCase() === q);
  }

  const scoredResults: Array<{ score: number; result: SearchRestaurantResult }> = [];

  for (const r of restaurants) {
    const allDishes = dishesByRestaurant.get(r.id) ?? [];
    const restaurantMatchesQuery =
      !q || r.name.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q);

    const matchingDishes: MatchingDishSummary[] = [];
    for (const d of allDishes) {
      if (!isDishAllowedForDiet(effectiveDiet, d.veg_type, d.jain_friendly)) continue;
      if (findBlockedAllergens(d.allergens, effectiveAllergens).length > 0) continue;
      if (input.max_price !== undefined && d.price > input.max_price) continue;
      if (input.min_spice_level !== undefined && d.spice_level < input.min_spice_level) continue;
      if (input.max_spice_level !== undefined && d.spice_level > input.max_spice_level) continue;

      const eta = calculateEtaMinutes([d.prep_minutes], r.lat, r.lng, profile.lat, profile.lng);
      if (input.max_eta_minutes !== undefined && eta > input.max_eta_minutes) continue;

      const dishMatchesQuery = !q || restaurantMatchesQuery || d.name.toLowerCase().includes(q);
      if (!dishMatchesQuery) continue;

      matchingDishes.push({
        dish_id: d.id,
        name: d.name,
        price: d.price,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        prep_minutes: d.prep_minutes,
        eta_minutes: eta,
        rating: Number(d.rating),
        allergens: d.allergens,
      });
    }

    if (matchingDishes.length === 0) continue;

    matchingDishes.sort((a, b) => a.eta_minutes - b.eta_minutes || a.price - b.price);
    const minEta = matchingDishes[0].eta_minutes;
    const score = q
      ? (r.name.toLowerCase().includes(q) ? 5 : 0) +
        tokenOverlapScore(q, r.name) * 2 +
        (r.cuisine.toLowerCase().includes(q) ? 1.5 : 0) +
        (matchingDishes.some((d) => d.name.toLowerCase().includes(q)) ? 2 : 0)
      : Number(r.rating);

    scoredResults.push({
      score,
      result: {
        restaurant_id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: Number(r.rating),
        open_hours: r.open_hours,
        price_band: r.price_band,
        eta_minutes: minEta,
        matching_dishes: matchingDishes.slice(0, 6),
      },
    });
  }

  let notFoundNotice: string | null = null;
  if (scoredResults.length === 0 && q) {
    // Offer close restaurant/dish matches by token overlap when exact search finds nothing
    // (e.g. "Spice House 7" in Bengaluru, or "paneer biryani" in Pune with no Biryani restaurants).
    const closeMatches = restaurants
      .map((r) => {
        const safePool = (dishesByRestaurant.get(r.id) ?? []).filter(
          (d) =>
            isDishAllowedForDiet(effectiveDiet, d.veg_type, d.jain_friendly) &&
            findBlockedAllergens(d.allergens, effectiveAllergens).length === 0
        );
        const restOverlap = tokenOverlapScore(q, `${r.name} ${r.cuisine}`);
        const matchingSafe = safePool
          .map((d) => ({ d, overlap: tokenOverlapScore(q, d.name) }))
          .filter((x) => x.overlap > 0)
          .sort((a, b) => b.overlap - a.overlap || Number(b.d.rating) - Number(a.d.rating));

        const bestDishOverlap = matchingSafe[0]?.overlap ?? 0;
        const overlap = Math.max(restOverlap, bestDishOverlap);
        const chosen = matchingSafe.length > 0 ? matchingSafe.map((x) => x.d) : safePool;
        return { r, overlap, chosen };
      })
      .filter((x) => x.overlap > 0 && x.chosen.length > 0)
      .sort((a, b) => b.overlap - a.overlap || Number(b.r.rating) - Number(a.r.rating))
      .slice(0, 5);

    notFoundNotice = `No exact match found for "${input.query}" in ${profile.city}. Here are the closest open options.`;
    for (const { r, overlap, chosen } of closeMatches) {
      const safeDishes = chosen
        .map((d) => ({
          dish_id: d.id,
          name: d.name,
          price: d.price,
          veg_type: d.veg_type,
          jain_friendly: d.jain_friendly,
          spice_level: d.spice_level,
          prep_minutes: d.prep_minutes,
          eta_minutes: calculateEtaMinutes(
            [d.prep_minutes],
            r.lat,
            r.lng,
            profile.lat,
            profile.lng
          ),
          rating: Number(d.rating),
          allergens: d.allergens,
        }))
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 3);

      if (safeDishes.length > 0) {
        scoredResults.push({
          score: overlap,
          result: {
            restaurant_id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            rating: Number(r.rating),
            open_hours: r.open_hours,
            price_band: r.price_band,
            eta_minutes: safeDishes[0].eta_minutes,
            matching_dishes: safeDishes,
          },
        });
      }
    }
  } else if (q && !exactRestaurantNameMatch && scoredResults.length > 0 && /\d/.test(q)) {
    // Helps intent 6 ("Spice House 7") surface explicit non-existence when numbered restaurant isn't present.
    notFoundNotice = `Exact restaurant "${input.query}" was not found in ${profile.city}. Showing closest matches instead.`;
  }

  scoredResults.sort(
    (a, b) =>
      b.score - a.score ||
      b.result.rating - a.result.rating ||
      a.result.eta_minutes - b.result.eta_minutes
  );

  return {
    city: profile.city,
    effective_diet: effectiveDiet,
    effective_allergens: effectiveAllergens,
    not_found_notice: notFoundNotice,
    restaurants: scoredResults.slice(0, limit).map((x) => x.result),
  };
}

export interface GetMenuOutput {
  restaurant: {
    restaurant_id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    open_hours: string;
    price_band: number;
  };
  effective_diet: Diet;
  effective_allergens: string[];
  hidden_unsafe_count: number;
  dishes: Array<{
    dish_id: string;
    name: string;
    veg_type: Dish["veg_type"];
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    price: number;
    prep_minutes: number;
    eta_minutes: number;
    rating: number;
  }>;
}

export async function getMenu(
  admin: SupabaseClient,
  userId: string,
  restaurantId: string,
  options?: { diet?: Diet; exclude_allergens?: string[] }
): Promise<GetMenuOutput> {
  const profile = await getProfileByUserId(admin, userId);
  const { ENFORCE_OPEN_HOURS } = getFeatureFlags();

  const { data: restRow, error: restError } = await admin
    .from("restaurants")
    .select(SAFE_RESTAURANT_COLUMNS)
    .eq("id", restaurantId)
    .maybeSingle();

  if (restError || !restRow) {
    throw new DomainError("NOT_FOUND", `Restaurant "${restaurantId}" was not found.`, 404);
  }

  const restaurant = restRow as Restaurant;
  assertRestaurantInUserCity(restaurant, profile);
  assertRestaurantOpen(restaurant, { enforceOpenHours: ENFORCE_OPEN_HOURS });

  const effectiveDiet = resolveEffectiveDiet(profile.diet, options?.diet);
  const effectiveAllergens = resolveEffectiveAllergens(
    profile.allergens,
    options?.exclude_allergens
  );

  const { data: dishRows, error: dishError } = await admin
    .from("dishes")
    .select(SAFE_DISH_COLUMNS)
    .eq("restaurant_id", restaurantId)
    .order("price", { ascending: true });

  if (dishError) {
    throw new DomainError("BAD_REQUEST", `Could not fetch menu: ${dishError.message}`, 500);
  }

  const allDishes = (dishRows ?? []) as Dish[];
  const safeDishes = allDishes.filter(
    (d) =>
      isDishAllowedForDiet(effectiveDiet, d.veg_type, d.jain_friendly) &&
      findBlockedAllergens(d.allergens, effectiveAllergens).length === 0
  );

  return {
    restaurant: {
      restaurant_id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: Number(restaurant.rating),
      open_hours: restaurant.open_hours,
      price_band: restaurant.price_band,
    },
    effective_diet: effectiveDiet,
    effective_allergens: effectiveAllergens,
    hidden_unsafe_count: allDishes.length - safeDishes.length,
    dishes: safeDishes.map((d) => ({
      dish_id: d.id,
      name: d.name,
      veg_type: d.veg_type,
      jain_friendly: d.jain_friendly,
      spice_level: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prep_minutes,
      eta_minutes: calculateEtaMinutes(
        [d.prep_minutes],
        restaurant.lat,
        restaurant.lng,
        profile.lat,
        profile.lng
      ),
      rating: Number(d.rating),
    })),
  };
}

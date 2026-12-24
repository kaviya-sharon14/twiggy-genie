import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { addToCart, viewCart } from "@/domain/cart";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "@/domain/orders";
import { getMenu, searchRestaurants } from "@/domain/search";
import { ALLERGENS, DIETS, ORDER_STATUSES, VEG_TYPES } from "@/domain/types";
import type { AuditSource } from "@/server/audit";

const dietSchema = z.enum(DIETS);
const allergenSchema = z.enum(ALLERGENS);

export const searchRestaurantsInputSchema = z.object({
  query: z.string().trim().optional().describe("Dish name, restaurant name, or cuisine keyword."),
  cuisine: z.string().trim().optional().describe("Filter by cuisine, e.g. South Indian, Biryani."),
  diet: dietSchema
    .optional()
    .describe("Optional stricter diet constraint (veg, jain, eggetarian, nonveg)."),
  exclude_allergens: z
    .array(allergenSchema)
    .optional()
    .describe("Additional allergens to block in addition to profile allergens."),
  max_price: z.number().int().positive().optional().describe("Maximum dish price in INR."),
  max_eta_minutes: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Maximum delivery ETA in minutes."),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating."),
  min_spice_level: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)."),
  max_spice_level: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(30)
    .optional()
    .describe("Maximum number of restaurants to return."),
});

const matchingDishSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number(),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  allergens: z.array(z.string()),
});

export const searchRestaurantsOutputSchema = z.object({
  city: z.string(),
  effective_diet: dietSchema,
  effective_allergens: z.array(z.string()),
  not_found_notice: z.string().nullable(),
  restaurants: z.array(
    z.object({
      restaurant_id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      rating: z.number(),
      open_hours: z.string(),
      price_band: z.number(),
      eta_minutes: z.number(),
      matching_dishes: z.array(matchingDishSchema),
    })
  ),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().trim().min(1).describe("Restaurant ID, e.g. R001."),
  diet: dietSchema.optional().describe("Optional stricter diet filter."),
  exclude_allergens: z.array(allergenSchema).optional().describe("Additional allergens to hide."),
});

export const getMenuOutputSchema = z.object({
  restaurant: z.object({
    restaurant_id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    open_hours: z.string(),
    price_band: z.number(),
  }),
  effective_diet: dietSchema,
  effective_allergens: z.array(z.string()),
  hidden_unsafe_count: z.number(),
  dishes: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.enum(VEG_TYPES),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      price: z.number(),
      prep_minutes: z.number(),
      eta_minutes: z.number(),
      rating: z.number(),
    })
  ),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().trim().min(1).describe("Exact dish ID, e.g. D0001."),
  quantity: z.number().int().min(0).max(50).describe("Quantity (0 removes when mode='set')."),
  mode: z
    .enum(["add", "set"])
    .optional()
    .default("add")
    .describe("'add' increments; 'set' sets exact quantity."),
  exclude_allergens: z
    .array(allergenSchema)
    .optional()
    .describe("Additional allergens to persist on cart."),
  diet: dietSchema.optional().describe("Optional stricter diet to persist on cart."),
  max_total: z.number().int().positive().optional().describe("Hard cart budget limit in INR."),
});

export const cartOutputSchema = z.object({
  cart_id: z.string(),
  restaurant: z
    .object({
      restaurant_id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.enum(VEG_TYPES),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      unit_price: z.number(),
      quantity: z.number(),
      line_total: z.number(),
      prep_minutes: z.number(),
    })
  ),
  total: z.number(),
  item_count: z.number(),
  eta_minutes: z.number().nullable(),
  effective_diet: dietSchema,
  effective_allergens: z.array(z.string()),
  max_total: z.number().nullable(),
  budget_warning: z.string().nullable(),
  high_value: z.boolean(),
});

export const emptyInputSchema = z.object({});

export const previewOrderOutputSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  delivery_address: z.string(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
    })
  ),
  total: z.number(),
  eta_minutes: z.number(),
  effective_diet: z.string(),
  effective_allergens: z.array(z.string()),
  max_total: z.number().nullable(),
  budget_warning: z.string().nullable(),
  high_value: z.boolean(),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z.string().trim().min(1).describe("Confirmation ID returned by preview_order."),
  confirm_high_value: z
    .boolean()
    .optional()
    .default(false)
    .describe("Required on the second call when total > ₹2,000."),
});

export const placeOrderOutputSchema = z.object({
  order_id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: z.enum(ORDER_STATUSES),
  total: z.number(),
  eta_minutes: z.number(),
  delivery_address: z.string(),
  placed_at: z.string(),
});

export const orderIdInputSchema = z.object({
  order_id: z.string().trim().min(1).describe("UUID of the order."),
});

export const trackOrderOutputSchema = z.object({
  order_id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: z.enum(ORDER_STATUSES),
  total: z.number(),
  eta_minutes: z.number(),
  delivery_address: z.string(),
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      dish_name: z.string(),
      unit_price: z.number(),
      quantity: z.number(),
    })
  ),
  events: z.array(
    z.object({
      status: z.enum(ORDER_STATUSES),
      note: z.string(),
      occurred_at: z.string(),
    })
  ),
});

export const TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export function createDomainToolExecutors(
  admin: SupabaseClient,
  userId: string,
  source: AuditSource = "mcp"
) {
  return {
    search_restaurants: (args: z.infer<typeof searchRestaurantsInputSchema>) =>
      searchRestaurants(admin, userId, args),
    get_menu: (args: z.infer<typeof getMenuInputSchema>) =>
      getMenu(admin, userId, args.restaurant_id, {
        diet: args.diet,
        exclude_allergens: args.exclude_allergens,
      }),
    add_to_cart: (args: z.infer<typeof addToCartInputSchema>) => addToCart(admin, userId, args),
    view_cart: () => viewCart(admin, userId),
    preview_order: () => previewOrder(admin, userId, source),
    place_order: (args: z.infer<typeof placeOrderInputSchema>) =>
      placeOrder(admin, userId, args, source),
    track_order: (args: z.infer<typeof orderIdInputSchema>) =>
      trackOrder(admin, userId, args.order_id),
    cancel_order: (args: z.infer<typeof orderIdInputSchema>) =>
      cancelOrder(admin, userId, args.order_id, source),
  };
}

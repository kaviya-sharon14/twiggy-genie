import crypto from "node:crypto";
import type { Diet } from "./types";

export const CONFIRMATION_TTL_MINUTES = 10;

export interface CartHashPayload {
  restaurant_id: string;
  items: Array<{
    dish_id: string;
    quantity: number;
    price: number;
  }>;
  total: number;
  delivery_address: string;
  effective_diet: Diet;
  effective_allergens: string[];
  max_total: number | null;
}

export function computeCartHash(payload: CartHashPayload): string {
  const canonical = {
    restaurant_id: payload.restaurant_id,
    items: [...payload.items]
      .map((item) => ({
        dish_id: item.dish_id,
        quantity: item.quantity,
        price: item.price,
      }))
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id)),
    total: payload.total,
    delivery_address: payload.delivery_address.trim(),
    effective_diet: payload.effective_diet,
    effective_allergens: [
      ...new Set(payload.effective_allergens.map((a) => a.toLowerCase())),
    ].sort(),
    max_total: payload.max_total ?? null,
  };

  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(18).toString("base64url")}`;
}

export function confirmationExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + CONFIRMATION_TTL_MINUTES * 60 * 1000);
}

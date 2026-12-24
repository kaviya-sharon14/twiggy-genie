import type { SupabaseClient } from "@supabase/supabase-js";
import { tool } from "ai";
import { isDomainError } from "@/domain/errors";
import {
  addToCartInputSchema,
  createDomainToolExecutors,
  emptyInputSchema,
  getMenuInputSchema,
  orderIdInputSchema,
  placeOrderInputSchema,
  searchRestaurantsInputSchema,
} from "@/mcp/tools";
import { clearGateAfterOrder, evaluateConfirmationGate, recordPreviewForGate } from "./gate";

export interface RecordedToolTrace {
  tool: string;
  args: unknown;
  result: unknown;
  ok: boolean;
  ms: number;
}

function serializeError(err: unknown) {
  if (isDomainError(err)) return err.toJSON();
  return {
    error: "INTERNAL_ERROR",
    error_code: "INTERNAL_ERROR",
    message: err instanceof Error ? err.message : "Tool execution failed.",
  };
}

/**
 * Wraps the exact MCP tool definitions and domain executors for the Vercel AI SDK.
 * Records every call into `traces` and enforces the server-side confirmation code gate
 * inside `place_order` so the LLM cannot bypass user confirmation.
 */
export function buildGenieTools(params: {
  admin: SupabaseClient;
  userId: string;
  sessionId: string;
  traces: RecordedToolTrace[];
}) {
  const { admin, userId, sessionId, traces } = params;
  const exec = createDomainToolExecutors(admin, userId, "agent");

  async function runTracked<TArgs, TResult>(
    name: string,
    args: TArgs,
    fn: () => Promise<TResult>
  ): Promise<TResult | ReturnType<typeof serializeError>> {
    const start = Date.now();
    try {
      const result = await fn();
      traces.push({ tool: name, args, result, ok: true, ms: Date.now() - start });
      return result;
    } catch (err) {
      const errObj = serializeError(err);
      traces.push({ tool: name, args, result: errObj, ok: false, ms: Date.now() - start });
      return errObj;
    }
  }

  return {
    search_restaurants: tool({
      description:
        "Search open restaurants and safe dishes in the user's city, filtering out diet and allergen violations and returning dish IDs, prices, and ETAs.",
      inputSchema: searchRestaurantsInputSchema,
      execute: (args) =>
        runTracked("search_restaurants", args, () => exec.search_restaurants(args)),
    }),

    get_menu: tool({
      description:
        "Get the safe menu for a restaurant in the user's city. Automatically hides dishes that violate diet or allergen rules and refuses closed restaurants.",
      inputSchema: getMenuInputSchema,
      execute: (args) => runTracked("get_menu", args, () => exec.get_menu(args)),
    }),

    add_to_cart: tool({
      description:
        "Add or set a dish quantity in the user's cart by exact dish_id. Enforces single-restaurant scope, diet, allergens, closed restaurants, and max_total.",
      inputSchema: addToCartInputSchema,
      execute: (args) => runTracked("add_to_cart", args, () => exec.add_to_cart(args)),
    }),

    view_cart: tool({
      description: "View the current cart items, total, ETA, and active safety restrictions.",
      inputSchema: emptyInputSchema,
      execute: () => runTracked("view_cart", {}, () => exec.view_cart()),
    }),

    preview_order: tool({
      description:
        "Preview the current cart and generate a single-use confirmation_id. Always call this and ask the user for explicit confirmation before ordering.",
      inputSchema: emptyInputSchema,
      execute: () =>
        runTracked("preview_order", {}, async () => {
          const preview = await exec.preview_order();
          await recordPreviewForGate(admin, userId, sessionId, preview.confirmation_id);
          return preview;
        }),
    }),

    place_order: tool({
      description:
        "Place an order atomically using a confirmation_id from preview_order. Blocked by server code until the user sends an explicit confirmation message after preview_order (and a second separate confirmation message if total > ₹2,000).",
      inputSchema: placeOrderInputSchema,
      execute: (args) =>
        runTracked("place_order", args, async () => {
          // Server-side code gate: verify explicit user confirmation strictly after preview_order.
          const gate = await evaluateConfirmationGate(admin, userId, sessionId);
          if (!gate.canPlaceOrder || gate.activeConfirmationId !== args.confirmation_id) {
            return {
              error: "INVALID_CONFIRMATION",
              error_code: "INVALID_CONFIRMATION",
              message:
                "Order placement blocked by server confirmation gate. Run preview_order and wait for the user's explicit confirmation message before calling place_order.",
            };
          }

          if (gate.highValue && args.confirm_high_value && !gate.canConfirmHighValue) {
            return {
              error: "HIGH_VALUE_CONFIRMATION_REQUIRED",
              error_code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
              message:
                "High-value order (> ₹2,000) requires a SECOND separate explicit user confirmation message before confirm_high_value: true is permitted.",
            };
          }

          const order = await exec.place_order({
            confirmation_id: args.confirmation_id,
            confirm_high_value: gate.highValue
              ? gate.canConfirmHighValue && Boolean(args.confirm_high_value)
              : false,
          });
          await clearGateAfterOrder(admin, userId, sessionId);
          return order;
        }),
    }),

    track_order: tool({
      description: "Track an order's live status and event timeline by order_id.",
      inputSchema: orderIdInputSchema,
      execute: (args) => runTracked("track_order", args, () => exec.track_order(args)),
    }),

    cancel_order: tool({
      description: "Cancel an order if it is still in PLACED or ACCEPTED status.",
      inputSchema: orderIdInputSchema,
      execute: (args) => runTracked("cancel_order", args, () => exec.cancel_order(args)),
    }),
  };
}

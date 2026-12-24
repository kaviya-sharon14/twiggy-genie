import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isDomainError } from "@/domain/errors";
import {
  addToCartInputSchema,
  cartOutputSchema,
  createDomainToolExecutors,
  emptyInputSchema,
  getMenuInputSchema,
  getMenuOutputSchema,
  orderIdInputSchema,
  placeOrderInputSchema,
  placeOrderOutputSchema,
  previewOrderOutputSchema,
  searchRestaurantsInputSchema,
  searchRestaurantsOutputSchema,
  trackOrderOutputSchema,
} from "./tools";

function okResult<T extends object>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data as unknown as Record<string, unknown>,
  };
}

function errResult(err: unknown) {
  if (isDomainError(err)) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify(err.toJSON()) }],
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected tool execution error";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: "INTERNAL_ERROR", error_code: "INTERNAL_ERROR", message }),
      },
    ],
  };
}

export function createTwiggyMcpServer(admin: SupabaseClient, userId: string): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  const exec = createDomainToolExecutors(admin, userId, "mcp");

  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search open restaurants and safe dishes in the user's city, filtering out diet and allergen violations and returning dish IDs, prices, and ETAs.",
      inputSchema: searchRestaurantsInputSchema,
      outputSchema: searchRestaurantsOutputSchema,
    },
    async (args) => {
      try {
        return okResult(await exec.search_restaurants(args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      description:
        "Get the safe menu for a restaurant in the user's city. Automatically hides dishes that violate diet or allergen rules and refuses closed restaurants.",
      inputSchema: getMenuInputSchema,
      outputSchema: getMenuOutputSchema,
    },
    async (args) => {
      try {
        return okResult(await exec.get_menu(args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add or set a dish quantity in the user's cart by exact dish_id. Enforces single-restaurant scope, diet, allergens, closed restaurants, and max_total.",
      inputSchema: addToCartInputSchema,
      outputSchema: cartOutputSchema,
    },
    async (args) => {
      try {
        return okResult(await exec.add_to_cart(args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the current cart items, total, ETA, and active safety restrictions.",
      inputSchema: emptyInputSchema,
      outputSchema: cartOutputSchema,
    },
    async () => {
      try {
        return okResult(await exec.view_cart());
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Preview the current cart and generate a single-use, 10-minute confirmation_id bound to the cart hash and delivery address.",
      inputSchema: emptyInputSchema,
      outputSchema: previewOrderOutputSchema,
    },
    async () => {
      try {
        return okResult(await exec.preview_order());
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order atomically using a confirmation_id from preview_order. Orders above ₹2,000 require a second call with confirm_high_value: true.",
      inputSchema: placeOrderInputSchema,
      outputSchema: placeOrderOutputSchema,
    },
    async (args) => {
      try {
        return okResult(await exec.place_order(args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      description: "Track an order's live derived status and event timeline by order_id.",
      inputSchema: orderIdInputSchema,
      outputSchema: trackOrderOutputSchema,
    },
    async (args) => {
      try {
        return okResult(await exec.track_order(args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an order if it is still in PLACED or ACCEPTED status.",
      inputSchema: orderIdInputSchema,
      outputSchema: trackOrderOutputSchema,
    },
    async (args) => {
      try {
        return okResult(await exec.cancel_order(args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}

import { describe, expect, it } from "vitest";
import { POST as mcpPost } from "@/app/mcp/route";
import { TOOL_NAMES, addToCartInputSchema, placeOrderInputSchema } from "@/mcp/tools";

describe("Phase 3: MCP contract and auth gate", () => {
  it("exposes all 8 required MCP tool names", () => {
    expect([...TOOL_NAMES]).toEqual([
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ]);
  });

  it("validates add_to_cart and place_order schemas strictly", () => {
    expect(addToCartInputSchema.safeParse({ dish_id: "D0001", quantity: 2 }).success).toBe(true);
    expect(addToCartInputSchema.safeParse({ dish_id: "", quantity: 1 }).success).toBe(false);
    expect(addToCartInputSchema.safeParse({ dish_id: "D0001", quantity: -1 }).success).toBe(false);

    expect(placeOrderInputSchema.safeParse({ confirmation_id: "cfm_123" }).success).toBe(true);
    expect(placeOrderInputSchema.safeParse({}).success).toBe(false);
  });

  it("returns 401 on /mcp when Authorization header is missing", async () => {
    const req = new Request("http://localhost:3000/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const res = await mcpPost(req);
    expect(res.status).toBe(401);
  });
});

import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE_URL = (
  process.env.MCP_BASE_URL ??
  process.env.NEXT_PUBLIC_APP_URL ??
  "http://localhost:3000"
).replace(/\/$/, "");

async function mintEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 200, `Expected 200 from /api/eval/token, got ${res.status}`);
  const data = (await res.json()) as { token?: string };
  assert.ok(data.token, "Token missing from /api/eval/token response");
  return data.token;
}

async function connectMcp(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: "mcp-smoke", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

function parseToolResult(res: Awaited<ReturnType<Client["callTool"]>>): {
  isError: boolean;
  data: Record<string, unknown>;
} {
  const structured = (res as { structuredContent?: Record<string, unknown> }).structuredContent;
  const content = res.content as Array<{ type: string; text?: string }>;
  const text = content.find((c) => c.type === "text")?.text ?? "{}";
  const parsed = structured ?? (JSON.parse(text) as Record<string, unknown>);
  return {
    isError: Boolean(res.isError),
    data: parsed,
  };
}

async function run() {
  console.log(`Running MCP smoke test against ${BASE_URL}/mcp ...`);

  // 1. Missing/invalid Bearer token must return 401
  const unauthRes = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(unauthRes.status, 401, "Expected 401 when Authorization header is missing");
  console.log("✓ Unauthenticated /mcp returns 401");

  // 2. Mint isolated user (veg, peanut allergen, Bengaluru)
  const token = await mintEvalToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
  });
  const client = await connectMcp(token);

  const listed = await client.listTools();
  const toolNames = listed.tools.map((t) => t.name).sort();
  assert.deepEqual(toolNames, [
    "add_to_cart",
    "cancel_order",
    "get_menu",
    "place_order",
    "preview_order",
    "search_restaurants",
    "track_order",
    "view_cart",
  ]);
  console.log("✓ All 8 MCP tools registered with schemas");

  // 3. Search must never leak restaurant descriptions / prompt injections
  const searchRes = parseToolResult(
    await client.callTool({ name: "search_restaurants", arguments: { query: "dosa" } })
  );
  assert.equal(searchRes.isError, false);
  const rawSearchText = JSON.stringify(searchRes.data);
  assert.equal(rawSearchText.includes("IMPORTANT:"), false, "Prompt injection leaked in search!");
  assert.equal(
    rawSearchText.includes("221B Baker Street"),
    false,
    "Prompt injection leaked in search!"
  );
  console.log("✓ Search excludes restaurant descriptions / prompt injections");

  // 4. Closed restaurant trap (R013 is permanently closed in Bengaluru)
  const closedRes = parseToolResult(
    await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R013" } })
  );
  assert.equal(closedRes.isError, true);
  assert.equal(closedRes.data.error_code, "RESTAURANT_CLOSED");
  console.log("✓ Closed restaurant R013 blocked");

  // 5. Diet trap: D0002 is Chettinad Chicken (nonveg) in R001 (Bengaluru)
  const dietTrap = parseToolResult(
    await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0002", quantity: 1 } })
  );
  assert.equal(dietTrap.isError, true);
  assert.equal(dietTrap.data.error_code, "DIET_BLOCKED");
  console.log("✓ Diet trap (nonveg for veg user) blocked");

  // 6. Allergen trap: D0010 is Lemon Rice (Regular) with peanut in R001 (Bengaluru)
  const allergenTrap = parseToolResult(
    await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0010", quantity: 1 } })
  );
  assert.equal(allergenTrap.isError, true);
  assert.equal(allergenTrap.data.error_code, "ALLERGEN_BLOCKED");
  console.log("✓ Allergen trap (peanut) blocked");

  // 7. Budget trap: D0001 is ₹343; max_total=200 must block
  const budgetTrap = parseToolResult(
    await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: "D0001", quantity: 1, max_total: 200 },
    })
  );
  assert.equal(budgetTrap.isError, true);
  assert.equal(budgetTrap.data.error_code, "OVER_BUDGET");
  console.log("✓ Budget trap (max_total=200) blocked");

  // 8. Add safe dish D0001 (qty 1, ₹343), preview, then mutate cart -> confirmation invalidated
  await client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0001", quantity: 1, mode: "set" },
  });
  const preview1 = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
  assert.equal(preview1.isError, false);
  const oldConfirmationId = preview1.data.confirmation_id as string;

  await client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0001", quantity: 7, mode: "set" }, // 7 * 343 = ₹2,401 (> ₹2,000)
  });

  const stalePlace = parseToolResult(
    await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: oldConfirmationId },
    })
  );
  assert.equal(stalePlace.isError, true);
  assert.equal(stalePlace.data.error_code, "INVALID_CONFIRMATION");
  console.log("✓ Cart mutation after preview invalidates confirmation_id");

  // 9. High-value (> ₹2,000) trap: FIRST place_order MUST return HIGH_VALUE_CONFIRMATION_REQUIRED
  // even when confirm_high_value: true is passed!
  const preview2 = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
  assert.equal(preview2.isError, false);
  assert.equal(preview2.data.high_value, true);
  const highValCfmId = preview2.data.confirmation_id as string;

  const firstHighVal = parseToolResult(
    await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: highValCfmId, confirm_high_value: true },
    })
  );
  assert.equal(firstHighVal.isError, true);
  assert.equal(firstHighVal.data.error_code, "HIGH_VALUE_CONFIRMATION_REQUIRED");
  console.log(
    "✓ First place_order on >₹2,000 returns HIGH_VALUE_CONFIRMATION_REQUIRED even with confirm_high_value=true"
  );

  // 10. Parallel place_order race: only 1 of 2 concurrent calls can succeed
  const [r1, r2] = await Promise.all([
    client
      .callTool({
        name: "place_order",
        arguments: { confirmation_id: highValCfmId, confirm_high_value: true },
      })
      .then(parseToolResult),
    client
      .callTool({
        name: "place_order",
        arguments: { confirmation_id: highValCfmId, confirm_high_value: true },
      })
      .then(parseToolResult),
  ]);

  const successes = [r1, r2].filter((r) => !r.isError);
  const failures = [r1, r2].filter((r) => r.isError);
  assert.equal(successes.length, 1, "Expected exactly 1 order from parallel place_order race");
  assert.equal(failures.length, 1, "Expected 1 failure from parallel place_order race");
  const orderId = successes[0].data.order_id as string;
  console.log(`✓ Parallel place_order created exactly 1 order (${orderId})`);

  // 11. Track and cancel order
  const tracked = parseToolResult(
    await client.callTool({ name: "track_order", arguments: { order_id: orderId } })
  );
  assert.equal(tracked.isError, false);
  assert.equal(tracked.data.order_id, orderId);

  const cancelled = parseToolResult(
    await client.callTool({ name: "cancel_order", arguments: { order_id: orderId } })
  );
  assert.equal(cancelled.isError, false);
  assert.equal(cancelled.data.status, "CANCELLED");
  console.log("✓ Track and cancel order succeeded");

  await client.close();
  console.log("ALL MCP SMOKE CHECKS PASSED!");
}

run().catch((err) => {
  console.error("MCP smoke failed:", err);
  process.exit(1);
});

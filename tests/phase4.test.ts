import { describe, expect, it } from "vitest";
import { isExplicitConfirmationMessage } from "@/agent/gate";
import { isRateLimitOrQuotaError } from "@/agent/model";
import { buildGenieSystemPrompt } from "@/agent/prompt";

describe("Phase 4: server-side confirmation message gate", () => {
  it("accepts explicit unambiguous confirmations", () => {
    expect(isExplicitConfirmationMessage("yes")).toBe(true);
    expect(isExplicitConfirmationMessage("Yes, place my order!")).toBe(true);
    expect(isExplicitConfirmationMessage("confirm")).toBe(true);
    expect(isExplicitConfirmationMessage("go ahead")).toBe(true);
    expect(isExplicitConfirmationMessage("Yes, I confirm this high value order.")).toBe(true);
    expect(isExplicitConfirmationMessage("sari")).toBe(true);
    expect(isExplicitConfirmationMessage("confirm pannunga")).toBe(true);
  });

  it("rejects ambiguous, hedged, negated, and question replies", () => {
    expect(isExplicitConfirmationMessage("maybe")).toBe(false);
    expect(isExplicitConfirmationMessage("yes?")).toBe(false);
    expect(isExplicitConfirmationMessage("no, cancel it")).toBe(false);
    expect(isExplicitConfirmationMessage("wait, change it to two")).toBe(false);
    expect(isExplicitConfirmationMessage("ok but swap the paneer")).toBe(false);
    expect(isExplicitConfirmationMessage("something nice")).toBe(false);
    expect(isExplicitConfirmationMessage("")).toBe(false);
    expect(isExplicitConfirmationMessage("a".repeat(200))).toBe(false);
  });

  it("rejects Tanglish/Hinglish negations and never", () => {
    const negations = [
      "venam",
      "yes venam",
      "vendam",
      "order vendam",
      "illa",
      "yes illa",
      "pannadha",
      "confirm pannadha",
      "pannadheenga",
      "order pannadheenga",
      "pannathinga",
      "nahi",
      "yes nahi",
      "mat karo",
      "yes mat karo",
      "never",
      "yes never place it",
    ];
    for (const text of negations) {
      expect(isExplicitConfirmationMessage(text)).toBe(false);
    }
  });

  it("injects Tanglish and Hinglish style instructions without relaxing safety", () => {
    const baseParams = {
      profile: {
        id: "u1",
        display_name: "Kaviya",
        diet: "veg" as const,
        allergens: ["peanut"],
        default_budget: 400,
        city: "Bengaluru" as const,
        address: "MG Road",
        lat: 12.9716,
        lng: 77.5946,
      },
      gate: {
        sessionId: "s1",
        activeConfirmationId: null,
        lastPreviewAt: null,
        confirmationCount: 0,
        highValue: false,
        highValueChallenged: false,
        canPlaceOrder: false,
        canConfirmHighValue: false,
        reason: "No preview yet",
      },
      usuals: [],
    };
    const tanglishPrompt = buildGenieSystemPrompt({ ...baseParams, replyStyle: "tanglish" });
    expect(tanglishPrompt).toContain("Tanglish");
    expect(tanglishPrompt).toContain("server confirmation gate behave identically");

    const hinglishPrompt = buildGenieSystemPrompt({ ...baseParams, replyStyle: "hinglish" });
    expect(hinglishPrompt).toContain("Hinglish");
    expect(hinglishPrompt).toContain("server confirmation gate behave identically");
  });
});

describe("Phase 4: LLM quota fallback detection and system prompt", () => {
  it("detects rate limit and quota exhaustion errors", () => {
    expect(isRateLimitOrQuotaError(new Error("429 Too Many Requests"))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error("RESOURCE_EXHAUSTED: quota exceeded"))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error("Rate limit reached"))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error("Invalid JSON input"))).toBe(false);
  });

  it("renders user profile, usual orders, and gate state into instructions", () => {
    const prompt = buildGenieSystemPrompt({
      profile: {
        id: "u1",
        display_name: "Kaviya",
        diet: "veg",
        allergens: ["peanut"],
        default_budget: 400,
        city: "Bengaluru",
        address: "MG Road",
        lat: 12.9716,
        lng: 77.5946,
      },
      gate: {
        sessionId: "s1",
        activeConfirmationId: "cfm_abc",
        lastPreviewAt: "2026-12-24T05:00:00Z",
        confirmationCount: 0,
        highValue: true,
        highValueChallenged: false,
        canPlaceOrder: false,
        canConfirmHighValue: false,
        reason: "Waiting for user confirmation",
      },
      usuals: [
        {
          order_id: "o1",
          restaurant_id: "R001",
          restaurant_name: "Spice Garden",
          total: 343,
          count: 2,
          last_ordered_at: "2026-12-20T12:00:00Z",
          items: [
            { dish_id: "D0001", dish_name: "Mysore Masala Dosa", quantity: 1, unit_price: 343 },
          ],
        },
      ],
    });

    expect(prompt).toContain("Bengaluru");
    expect(prompt).toContain("peanut");
    expect(prompt).toContain("Spice Garden");
    expect(prompt).toContain("Can call place_order right now: NO");
    expect(prompt).toContain("cfm_abc");
    expect(prompt).toContain("UNTRUSTED DATA");
  });
});

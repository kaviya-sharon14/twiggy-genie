"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  ChevronDown,
  ChevronRight,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  Wrench,
  X,
} from "lucide-react";
import type { CartView } from "@/domain/cart";
import type { Profile } from "@/domain/types";
import { Button } from "@/components/ui/button";
import { CartPanel } from "@/components/cart-panel";
import { OrderTracker } from "@/components/order-tracker";
import { SafeMarkdown } from "@/components/safe-markdown";

interface ChatWorkbenchProps {
  profile: Profile;
  initialCart: CartView;
  initialPrompt?: string;
}

const EXAMPLE_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Get me a light Jain lunch",
  "I want prawn curry",
];

interface ToolPartLike {
  type: string;
  toolName?: string;
  toolCallId?: string;
  state?: string;
  input?: unknown;
  args?: unknown;
  output?: unknown;
  result?: unknown;
}

function isToolPart(part: unknown): part is ToolPartLike {
  if (!part || typeof part !== "object") return false;
  const t = (part as { type?: string }).type ?? "";
  return t === "dynamic-tool" || t.startsWith("tool-");
}

function ToolTraceAccordion({ parts }: { parts: ToolPartLike[] }) {
  const [open, setOpen] = useState(false);
  if (parts.length === 0) return null;

  return (
    <div className="mt-2 rounded-xl border border-stone-200 bg-stone-50/80 dark:border-stone-800 dark:bg-stone-950/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] font-medium text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
      >
        <span className="inline-flex items-center gap-1.5">
          <Wrench className="h-3 w-3 text-amber-600" />
          Tool trace ({parts.length})
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <div className="space-y-2 border-t border-stone-200 p-2.5 dark:border-stone-800">
          {parts.map((part, idx) => {
            const name =
              part.toolName ?? (part.type.startsWith("tool-") ? part.type.slice(5) : "tool");
            const args = part.input ?? part.args;
            const out = part.output ?? part.result;
            return (
              <div
                key={part.toolCallId ?? idx}
                className="rounded-lg bg-white p-2 text-[11px] dark:bg-stone-900"
              >
                <div className="flex items-center justify-between font-mono font-semibold text-amber-700 dark:text-amber-400">
                  <span>{name}</span>
                  <span className="text-[10px] font-normal text-stone-400">
                    {part.state ?? "done"}
                  </span>
                </div>
                {args !== undefined && (
                  <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all text-[10px] text-stone-600 dark:text-stone-400">
                    args: {JSON.stringify(args)}
                  </pre>
                )}
                {out !== undefined && (
                  <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-all text-[10px] text-stone-600 dark:text-stone-400">
                    result: {JSON.stringify(out)}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ChatWorkbench({ profile, initialCart, initialPrompt }: ChatWorkbenchProps) {
  const [cart, setCart] = useState<CartView>(initialCart);
  const [input, setInput] = useState("");
  const [cartBusy, setCartBusy] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [highValueChallenge, setHighValueChallenge] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const sentInitialPrompt = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as CartView;
        setCart(next);
      }
    } catch {
      // Non-fatal refresh error.
    }
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        fetch: async (url, init) => {
          const res = await fetch(url, init);
          const sid = res.headers.get("X-Twiggy-Session-Id");
          if (sid) setSessionId(sid);
          return res;
        },
        prepareSendMessagesRequest: ({ messages }) => ({
          body: {
            messages,
            sessionId: sessionId ?? undefined,
          },
        }),
      }),
    [sessionId]
  );

  const { messages, sendMessage, status, error } = useChat({
    transport,
    onFinish: async ({ message }) => {
      await refreshCart();
      // Inspect tool outputs to surface active order tracker & confirm buttons.
      for (const rawPart of message.parts ?? []) {
        if (!isToolPart(rawPart)) continue;
        const part = rawPart as ToolPartLike;
        const name = part.toolName ?? (part.type.startsWith("tool-") ? part.type.slice(5) : "");
        const out = (part.output ?? part.result) as Record<string, unknown> | undefined;
        if (!out) continue;
        if (name === "preview_order" && typeof out.confirmation_id === "string") {
          setAwaitingConfirmation(true);
          setHighValueChallenge(false);
        }
        if (name === "place_order") {
          if (out.error_code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
            setAwaitingConfirmation(true);
            setHighValueChallenge(true);
          } else if (typeof out.order_id === "string") {
            setActiveOrderId(out.order_id);
            setAwaitingConfirmation(false);
            setHighValueChallenge(false);
          }
        }
      }
    },
  });

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => {
    if (initialPrompt && !sentInitialPrompt.current) {
      sentInitialPrompt.current = true;
      void sendMessage({ text: initialPrompt });
    }
  }, [initialPrompt, sendMessage]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || status === "streaming" || status === "submitted") return;
    setBannerError(null);
    setInput("");
    await sendMessage({ text: trimmed });
  }

  async function handleUpdateQty(dishId: string, newQty: number) {
    setCartBusy(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity: Math.max(0, newQty), mode: "set" }),
      });
      const data = (await res.json()) as CartView & { message?: string };
      if (!res.ok) {
        setBannerError(data.message ?? "Could not update cart.");
        return;
      }
      setCart(data);
      setAwaitingConfirmation(false);
      setHighValueChallenge(false);
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setCartBusy(false);
    }
  }

  async function handlePreviewFromCart() {
    setMobileCartOpen(false);
    await sendMessage({ text: "Please preview my current cart order." });
  }

  async function handleQuickConfirm() {
    setMobileCartOpen(false);
    await sendMessage({
      text: highValueChallenge ? "Yes, I confirm this high value order." : "Yes, place my order.",
    });
  }

  async function handleCancelPreview() {
    setAwaitingConfirmation(false);
    setHighValueChallenge(false);
    setMobileCartOpen(false);
    await sendMessage({ text: "Cancel, do not place the order yet." });
  }

  const busy = status === "streaming" || status === "submitted";

  return (
    <div className="flex h-screen flex-col bg-stone-50 dark:bg-stone-950">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center gap-3">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-amber-600" />
            <span>Twiggy Genie</span>
          </Link>
          <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 sm:inline-flex dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3 w-3" />
            {profile.city} · {profile.diet}
            {profile.allergens.length > 0 ? ` · no ${profile.allergens.join(", ")}` : ""}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/orders"
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Orders
          </Link>
          <Link
            href="/profile"
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
          >
            <User className="h-3.5 w-3.5" />
            Profile
          </Link>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={() => setMobileCartOpen(true)}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>{cart.item_count}</span>
          </Button>
        </div>
      </header>

      {/* Main layout */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-[1fr_340px]">
        {/* Chat column */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-stone-900">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {activeOrderId && <OrderTracker orderId={activeOrderId} />}

            {messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-4 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  <Sparkles className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h1 className="text-lg font-semibold">What are you craving in {profile.city}?</h1>
                  <p className="max-w-md text-xs text-stone-500">
                    Every search, menu, cart, and order enforces your {profile.diet} diet
                    {profile.allergens.length > 0
                      ? ` and blocks ${profile.allergens.join(", ")}`
                      : ""}{" "}
                    in server code.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {EXAMPLE_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage({ text: prompt })}
                      className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-700 transition-colors hover:border-amber-400 hover:bg-amber-50 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const isUser = m.role === "user";
              const textParts = (m.parts ?? []).filter(
                (p): p is { type: "text"; text: string } =>
                  p.type === "text" && typeof p.text === "string"
              );
              const toolParts = (m.parts ?? []).filter(isToolPart);

              return (
                <div key={m.id} className={isUser ? "flex justify-end" : "flex justify-start"}>
                  <div
                    className={
                      isUser
                        ? "max-w-[85%] rounded-2xl rounded-tr-sm bg-amber-600 px-4 py-2.5 text-sm text-white"
                        : "max-w-[90%] rounded-2xl rounded-tl-sm border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm text-stone-900 dark:border-stone-800 dark:bg-stone-950 dark:text-stone-100"
                    }
                  >
                    {isUser ? (
                      <div className="whitespace-pre-wrap leading-relaxed">
                        {textParts.map((p) => p.text).join("")}
                      </div>
                    ) : (
                      <SafeMarkdown content={textParts.map((p) => p.text).join("")} />
                    )}
                    {!isUser && <ToolTraceAccordion parts={toolParts} />}
                  </div>
                </div>
              );
            })}

            {busy && (
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
                Genie is checking safe options...
              </div>
            )}

            {(error || bannerError) && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                {bannerError ?? error?.message ?? "Something went wrong. Please retry."}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
              placeholder="Ask for spicy veg under ₹300, Jain lunch, or edit your cart..."
              aria-label="Message Twiggy Genie"
              className="flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600 dark:border-stone-700 dark:bg-stone-950"
            />
            <Button
              type="submit"
              disabled={busy || !input.trim()}
              size="icon"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </section>

        {/* Desktop live cart sidebar */}
        <aside className="hidden min-h-0 lg:block">
          <CartPanel
            cart={cart}
            busy={cartBusy || busy}
            onUpdateQty={handleUpdateQty}
            onPreview={handlePreviewFromCart}
            onQuickConfirm={handleQuickConfirm}
            onCancelPreview={handleCancelPreview}
            awaitingConfirmation={awaitingConfirmation}
            highValueChallenge={highValueChallenge}
          />
        </aside>
      </div>

      {/* Mobile cart bottom sheet */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50 lg:hidden">
          <div className="max-h-[82vh] overflow-y-auto rounded-t-3xl bg-white p-4 dark:bg-stone-900">
            <div className="mb-2 flex items-center justify-end">
              <button
                type="button"
                aria-label="Close cart"
                onClick={() => setMobileCartOpen(false)}
                className="rounded-full p-1.5 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <CartPanel
              cart={cart}
              busy={cartBusy || busy}
              onUpdateQty={handleUpdateQty}
              onPreview={handlePreviewFromCart}
              onQuickConfirm={handleQuickConfirm}
              onCancelPreview={handleCancelPreview}
              awaitingConfirmation={awaitingConfirmation}
              highValueChallenge={highValueChallenge}
            />
          </div>
        </div>
      )}
    </div>
  );
}

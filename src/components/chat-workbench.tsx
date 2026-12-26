"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from "lucide-react";
import type { ReplyStyle } from "@/agent/prompt";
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

interface SpeechRecognitionResultLike {
  readonly isFinal?: boolean;
  readonly 0: { readonly transcript: string };
}

interface SpeechRecognitionEventLike {
  readonly resultIndex?: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function getSpeechLang(style: ReplyStyle): string {
  if (style === "tanglish") return "ta-IN";
  if (style === "hinglish") return "hi-IN";
  return "en-IN";
}

function getSpeechErrorMessage(code?: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was blocked. Allow mic access in your browser settings and try again, or type your message.";
    case "no-speech":
      return "No speech detected — tap the mic and speak clearly, or type your message below.";
    case "audio-capture":
      return "No microphone found. Please connect a mic or type your message.";
    case "network":
      return "Browser speech service could not be reached. Please check your connection or type your message.";
    case "aborted":
      return "";
    default:
      return "Voice input could not complete. You can try again or type your message below.";
  }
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
  const [replyStyle, setReplyStyle] = useState<ReplyStyle>("auto");
  const [voiceUnavailableMsg, setVoiceUnavailableMsg] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceReplies, setVoiceReplies] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalTranscriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const sentInitialPrompt = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const voiceSupported = useSyncExternalStore(
    () => () => {},
    () => !voiceUnavailableMsg && getSpeechRecognitionCtor() !== null,
    () => false
  );

  const clearVoiceTimer = useCallback(() => {
    if (voiceTimeoutRef.current !== null) {
      clearTimeout(voiceTimeoutRef.current);
      voiceTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearVoiceTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors on unmount.
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [clearVoiceTimer]);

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
            replyStyle,
          },
        }),
      }),
    [sessionId, replyStyle]
  );

  const { messages, sendMessage, status, error } = useChat({
    transport,
    onFinish: async ({ message }) => {
      await refreshCart();
      if (voiceReplies && typeof window !== "undefined" && "speechSynthesis" in window) {
        const spoken = (message.parts ?? [])
          .filter(
            (p): p is { type: "text"; text: string } =>
              p.type === "text" && typeof p.text === "string"
          )
          .map((p) => p.text)
          .join(" ")
          .replace(/[*`#]/g, "")
          .trim();
        if (spoken) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(spoken.slice(0, 500));
          utter.lang = "en-IN";
          window.speechSynthesis.speak(utter);
        }
      }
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
  }, [messages, status, activeOrderId]);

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

  function toggleVoiceInput() {
    if (listening) {
      clearVoiceTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors.
      }
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceUnavailableMsg(true);
      setBannerError(
        "Voice input is not supported in this browser (use Chrome, Edge, or Safari); please type your message."
      );
      return;
    }

    setBannerError(null);
    finalTranscriptRef.current = "";
    interimTranscriptRef.current = "";

    let rec: SpeechRecognitionLike;
    try {
      rec = new Ctor();
    } catch {
      setVoiceUnavailableMsg(true);
      setBannerError("Could not initialize voice input in this browser; please type your message.");
      return;
    }

    rec.lang = getSpeechLang(replyStyle);
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript ?? "";
        if (res?.isFinal) {
          finalText += piece;
        } else {
          interimText += piece;
        }
      }
      finalTranscriptRef.current = finalText.trim();
      interimTranscriptRef.current = interimText.trim();
      const combined = [finalTranscriptRef.current, interimTranscriptRef.current]
        .filter(Boolean)
        .join(" ")
        .trim();
      if (combined) {
        setInput(combined);
      }
    };

    rec.onerror = (event) => {
      clearVoiceTimer();
      setListening(false);
      recognitionRef.current = null;
      const msg = getSpeechErrorMessage(event?.error);
      if (msg) setBannerError(msg);
    };

    rec.onend = () => {
      clearVoiceTimer();
      setListening(false);
      recognitionRef.current = null;
      const textToSend = finalTranscriptRef.current || "";
      if (textToSend) {
        finalTranscriptRef.current = "";
        interimTranscriptRef.current = "";
        setInput("");
        // Voice transcripts go through the exact same sendMessage + server confirmation gate.
        void sendMessage({ text: textToSend });
      }
    };

    recognitionRef.current = rec;
    setListening(true);
    voiceTimeoutRef.current = setTimeout(() => {
      try {
        rec.stop();
      } catch {
        setListening(false);
      }
    }, 10000);

    try {
      rec.start();
    } catch {
      clearVoiceTimer();
      setListening(false);
      recognitionRef.current = null;
      setBannerError(
        "Could not start microphone. Allow mic access in your browser and try again, or type below."
      );
    }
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
          <select
            aria-label="Reply language style"
            value={replyStyle}
            onChange={(e) => setReplyStyle(e.target.value as ReplyStyle)}
            className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
          >
            <option value="auto">Auto</option>
            <option value="english">English</option>
            <option value="tanglish">Tanglish</option>
            <option value="hinglish">Hinglish</option>
          </select>
          <button
            type="button"
            aria-label={voiceReplies ? "Mute spoken replies" : "Speak assistant replies"}
            title={voiceReplies ? "Spoken replies on" : "Spoken replies off"}
            onClick={() => {
              const next = !voiceReplies;
              setVoiceReplies(next);
              if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
            }}
            className={
              voiceReplies
                ? "rounded-lg border border-amber-500 bg-amber-50 p-1.5 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                : "rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
            }
          >
            {voiceReplies ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>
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

            {activeOrderId && <OrderTracker orderId={activeOrderId} />}

            <div ref={scrollEndRef} />
          </div>

          {listening && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 border-t border-amber-200 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              Listening ({getSpeechLang(replyStyle)})… speak now or tap the mic to stop.
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
              placeholder={
                voiceSupported
                  ? "Type or tap mic (English, Tanglish, Hinglish)..."
                  : "Ask for spicy veg under ₹300, Jain lunch, or edit your cart..."
              }
              aria-label="Message Twiggy Genie"
              className="flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600 dark:border-stone-700 dark:bg-stone-950"
            />
            <Button
              type="button"
              variant={listening ? "destructive" : "outline"}
              size="icon"
              disabled={busy || !voiceSupported}
              onClick={toggleVoiceInput}
              aria-label={
                !voiceSupported
                  ? "Voice input not supported in this browser"
                  : listening
                    ? "Stop voice input"
                    : "Start voice input"
              }
              aria-pressed={listening}
              title={
                !voiceSupported
                  ? "Voice input requires Chrome, Edge, or Safari — type your message instead"
                  : listening
                    ? "Listening... click to stop"
                    : `Speak message (${getSpeechLang(replyStyle)})`
              }
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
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

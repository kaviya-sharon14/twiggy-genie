import Link from "next/link";
import { CheckCircle2, Lock, ShieldCheck, Sparkles, Utensils, Zap } from "lucide-react";
import { TryDemoButton } from "@/components/try-demo-button";

const EXAMPLES = [
  {
    title: "Spicy & Fast Under ₹300",
    prompt:
      "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian",
    badge: "Veg · Peanut-free",
  },
  {
    title: "Allergen Trap Check",
    prompt: "I want prawn curry",
    badge: "Shellfish blocked",
  },
  {
    title: "High-Value Double Confirm",
    prompt: "order 10 paneer biryanis for the office",
    badge: "> ₹2,000 gate",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-amber-50/70 via-stone-50 to-stone-50 dark:from-stone-950 dark:via-stone-950 dark:to-stone-900">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <div className="inline-flex items-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
            <Utensils className="h-4 w-4" />
          </span>
          <span>Twiggy Genie</span>
        </div>
        <nav className="flex items-center gap-3 text-sm font-medium">
          <Link
            href="/login"
            className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-stone-900 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800"
          >
            Sign up
          </Link>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-6 py-12 sm:py-20">
        <section className="flex flex-col items-start gap-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-100/70 px-3 py-1 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            India AI Open · Safety-first food ordering over Chat, REST &amp; MCP
          </div>

          <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-stone-900 sm:text-6xl dark:text-stone-50">
            Order food fast, without risking an allergen or diet slip.
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-stone-600 sm:text-lg dark:text-stone-400">
            Twiggy Genie enforces diet rules, allergen blocks, budgets, confirmation hashes, and
            prompt-injection isolation directly in Postgres and TypeScript — never just in a prompt.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <TryDemoButton label="Try demo" />
            <Link
              href="/chat"
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-stone-300 bg-white px-5 text-sm font-medium text-stone-900 shadow-xs hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800"
            >
              Open Genie Chat
            </Link>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          {EXAMPLES.map((ex) => (
            <div
              key={ex.title}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs transition-shadow hover:shadow-md dark:border-stone-800 dark:bg-stone-900"
            >
              <div className="space-y-2">
                <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {ex.badge}
                </span>
                <h2 className="text-base font-semibold">{ex.title}</h2>
                <p className="text-sm text-stone-600 dark:text-stone-400">
                  &ldquo;{ex.prompt}&rdquo;
                </p>
              </div>
              <TryDemoButton
                label="Run in demo"
                initialPrompt={ex.prompt}
                size="sm"
                variant="outline"
              />
            </div>
          ))}
        </section>

        <section className="grid gap-6 border-t border-stone-200 pt-10 sm:grid-cols-3 dark:border-stone-800">
          <div className="space-y-1.5">
            <Lock className="h-5 w-5 text-amber-600" />
            <h3 className="text-sm font-semibold">Atomic confirmation gate</h3>
            <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-400">
              Single-use SHA-256 confirmation IDs locked with Postgres FOR UPDATE. Orders above
              ₹2,000 require two separate confirmations.
            </p>
          </div>
          <div className="space-y-1.5">
            <Sparkles className="h-5 w-5 text-amber-600" />
            <h3 className="text-sm font-semibold">Stateless MCP at /mcp</h3>
            <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-400">
              8 typed tools with Zod input/output schemas and structuredContent, ready for MCP
              Inspector, Cursor, and Claude Desktop.
            </p>
          </div>
          <div className="space-y-1.5">
            <Zap className="h-5 w-5 text-amber-600" />
            <h3 className="text-sm font-semibold">Zero prompt injections</h3>
            <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-400">
              Restaurant descriptions are never selected in SQL and never reach MCP outputs or LLM
              context.
            </p>
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-6 text-xs text-stone-500 dark:border-stone-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            120 restaurants · 3,000 dishes · 6 Indian cities
          </span>
          <span>Built with Next.js, Supabase, MCP SDK &amp; Vercel AI SDK</span>
        </footer>
      </main>
    </div>
  );
}

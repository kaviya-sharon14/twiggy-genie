import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col justify-center gap-6 px-6 py-16">
      <div className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/60 dark:text-amber-300">
        Twiggy Genie · Foundation Ready
      </div>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
        Order food fast, without risking an allergen or diet slip.
      </h1>
      <p className="max-w-2xl text-base text-stone-600 dark:text-stone-400">
        Deterministic safety guardrails, stateless MCP tools, and conversational ordering powered by
        Supabase and Next.js.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="button">Try demo (coming in Phase 4)</Button>
      </div>
    </main>
  );
}

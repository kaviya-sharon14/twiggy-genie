"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

interface TryDemoButtonProps {
  label?: string;
  initialPrompt?: string;
  className?: string;
  size?: "default" | "sm" | "lg";
  variant?: "default" | "outline" | "secondary";
}

export function TryDemoButton({
  label = "Try demo",
  initialPrompt,
  className,
  size = "lg",
  variant = "default",
}: TryDemoButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/demo", { method: "POST" });
      const data = (await res.json()) as { redirect?: string; message?: string; error?: string };
      if (!res.ok) {
        setError(data.message ?? data.error ?? "Could not start demo.");
        return;
      }
      const target = initialPrompt
        ? `/chat?prompt=${encodeURIComponent(initialPrompt)}`
        : (data.redirect ?? "/chat");
      router.push(target);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        onClick={handleClick}
        disabled={loading}
      >
        <Sparkles className="h-4 w-4" />
        {loading ? "Starting demo..." : label}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ALLERGENS, CITIES, DIETS, type Profile } from "@/domain/types";
import { createBrowserSupabase } from "@/lib/supabase-browser";

interface ProfileFormProps {
  initialProfile: Profile;
}

export function ProfileForm({ initialProfile }: ProfileFormProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(initialProfile.display_name);
  const [diet, setDiet] = useState(initialProfile.diet);
  const [allergens, setAllergens] = useState<string[]>(initialProfile.allergens);
  const [city, setCity] = useState(initialProfile.city);
  const [address, setAddress] = useState(initialProfile.address);
  const [budget, setBudget] = useState(
    initialProfile.default_budget !== null ? String(initialProfile.default_budget) : ""
  );
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  function toggleAllergen(allergen: string) {
    setAllergens((prev) =>
      prev.includes(allergen) ? prev.filter((a) => a !== allergen) : [...prev, allergen]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);

    try {
      const parsedBudget = budget.trim() === "" ? null : Number(budget);
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: displayName.trim(),
          diet,
          allergens,
          city,
          address: address.trim(),
          default_budget: parsedBudget,
        }),
      });
      const data = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        setStatus({ type: "err", text: data.message ?? data.error ?? "Failed to save profile." });
        return;
      }
      setStatus({ type: "ok", text: "Profile saved. Any pending order confirmation was reset." });
      router.refresh();
    } catch (err) {
      setStatus({ type: "err", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    const supabase = createBrowserSupabase();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <form
      onSubmit={handleSave}
      className="space-y-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Safety Profile</h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            These rules are enforced in code on every search, menu, cart, and order.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handleSignOut}>
          Sign out
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="name" className="text-sm font-medium">
            Display name
          </label>
          <input
            id="name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="city" className="text-sm font-medium">
            Delivery city
          </label>
          <select
            id="city"
            value={city}
            onChange={(e) => setCity(e.target.value as Profile["city"])}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="address" className="text-sm font-medium">
          Delivery address
        </label>
        <input
          id="address"
          type="text"
          required
          minLength={3}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="diet" className="text-sm font-medium">
            Diet preference
          </label>
          <select
            id="diet"
            value={diet}
            onChange={(e) => setDiet(e.target.value as Profile["diet"])}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
          >
            {DIETS.map((d) => (
              <option key={d} value={d}>
                {d === "nonveg" ? "Non-veg" : d.charAt(0).toUpperCase() + d.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="budget" className="text-sm font-medium">
            Default budget (₹, optional)
          </label>
          <input
            id="budget"
            type="number"
            min={1}
            placeholder="e.g. 400"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950"
          />
          <p className="text-xs text-stone-500">
            Shows a warning in preview without blocking explicit large orders.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-sm font-medium">Allergens to always block</span>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((allergen) => {
            const active = allergens.includes(allergen);
            return (
              <button
                key={allergen}
                type="button"
                onClick={() => toggleAllergen(allergen)}
                aria-pressed={active}
                className={
                  active
                    ? "rounded-full border border-red-600 bg-red-600 px-3 py-1.5 text-xs font-medium text-white"
                    : "rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300"
                }
              >
                {allergen.replace("_", " ")}
              </button>
            );
          })}
        </div>
      </div>

      {status && (
        <div
          role={status.type === "err" ? "alert" : "status"}
          className={
            status.type === "err"
              ? "rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              : "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          }
        >
          {status.text}
        </div>
      )}

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save profile"}
        </Button>
      </div>
    </form>
  );
}

"use client";

import { ShoppingBag, ShieldCheck, AlertTriangle, Minus, Plus } from "lucide-react";
import type { CartView } from "@/domain/cart";
import { Button } from "@/components/ui/button";

interface CartPanelProps {
  cart: CartView | null;
  busy: boolean;
  onUpdateQty: (dishId: string, newQty: number) => void;
  onPreview: () => void;
  onQuickConfirm?: () => void;
  onCancelPreview?: () => void;
  awaitingConfirmation?: boolean;
  highValueChallenge?: boolean;
}

export function CartPanel({
  cart,
  busy,
  onUpdateQty,
  onPreview,
  onQuickConfirm,
  onCancelPreview,
  awaitingConfirmation,
  highValueChallenge,
}: CartPanelProps) {
  const hasItems = Boolean(cart && cart.items.length > 0);

  return (
    <div className="flex h-full flex-col gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-amber-600" />
          <h2 className="text-sm font-semibold">Live Cart</h2>
        </div>
        {cart && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3 w-3" />
            {cart.effective_diet}
          </span>
        )}
      </div>

      {cart && cart.effective_allergens.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {cart.effective_allergens.map((a) => (
            <span
              key={a}
              className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300"
            >
              no {a.replace("_", " ")}
            </span>
          ))}
        </div>
      )}

      {!hasItems ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-500 dark:border-stone-800">
          Your cart is empty. Ask Genie for something spicy, Jain, or under ₹300!
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3">
          {cart?.restaurant && (
            <div className="text-xs text-stone-500">
              From{" "}
              <span className="font-medium text-stone-900 dark:text-stone-100">
                {cart.restaurant.name}
              </span>
              {cart.eta_minutes !== null && <> · ETA {cart.eta_minutes} min</>}
            </div>
          )}

          <ul className="space-y-2">
            {cart?.items.map((item) => (
              <li
                key={item.dish_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50 px-3 py-2 dark:border-stone-800 dark:bg-stone-950/60"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{item.name}</p>
                  <p className="text-[11px] text-stone-500">
                    ₹{item.unit_price} × {item.quantity} = ₹{item.line_total}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Decrease quantity of ${item.name}`}
                    disabled={busy}
                    onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                    className="rounded-md border border-stone-200 p-1 hover:bg-stone-200 disabled:opacity-50 dark:border-stone-700 dark:hover:bg-stone-800"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="w-5 text-center text-xs font-medium">{item.quantity}</span>
                  <button
                    type="button"
                    aria-label={`Increase quantity of ${item.name}`}
                    disabled={busy}
                    onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                    className="rounded-md border border-stone-200 p-1 hover:bg-stone-200 disabled:opacity-50 dark:border-stone-700 dark:hover:bg-stone-800"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {cart?.budget_warning && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{cart.budget_warning}</span>
            </div>
          )}

          {cart?.high_value && (
            <div className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-2 text-[11px] text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>High-value order (above ₹2,000): two separate confirmations required.</span>
            </div>
          )}

          <div className="mt-auto space-y-2 border-t border-stone-200 pt-3 dark:border-stone-800">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Total</span>
              <span>₹{cart?.total ?? 0}</span>
            </div>

            {awaitingConfirmation && onQuickConfirm ? (
              <div className="flex gap-2">
                <Button
                  type="button"
                  className="flex-1"
                  size="sm"
                  disabled={busy}
                  onClick={onQuickConfirm}
                >
                  {highValueChallenge ? "Confirm high value" : "Yes, place order"}
                </Button>
                {onCancelPreview && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={onCancelPreview}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            ) : (
              <Button
                type="button"
                className="w-full"
                size="sm"
                disabled={busy}
                onClick={onPreview}
              >
                Preview order
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

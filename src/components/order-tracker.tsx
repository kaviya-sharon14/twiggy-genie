"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Package, Truck, XCircle } from "lucide-react";
import type { OrderStatus } from "@/domain/types";
import type { TrackOrderOutput } from "@/domain/orders";
import { Button } from "@/components/ui/button";

const STEPS: Array<{
  key: OrderStatus;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "PLACED", label: "Placed", icon: CheckCircle2 },
  { key: "ACCEPTED", label: "Accepted", icon: Clock },
  { key: "PREPARING", label: "Preparing", icon: Package },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Truck },
  { key: "DELIVERED", label: "Delivered", icon: CheckCircle2 },
];

interface OrderTrackerProps {
  orderId: string;
  initialOrder?: TrackOrderOutput | null;
}

export function OrderTracker({ orderId, initialOrder }: OrderTrackerProps) {
  const [order, setOrder] = useState<TrackOrderOutput | null>(initialOrder ?? null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (cancelled) return;
      source = new EventSource(`/api/orders/${orderId}/events`);

      source.addEventListener("order", (event) => {
        if (cancelled) return;
        try {
          const data = JSON.parse((event as MessageEvent).data) as TrackOrderOutput;
          setOrder(data);
        } catch {
          // Ignore malformed event payload.
        }
      });

      source.addEventListener("done", () => {
        source?.close();
      });

      source.addEventListener("reconnect", () => {
        source?.close();
        if (!cancelled) {
          retryTimer = setTimeout(connect, 1500);
        }
      });

      source.onerror = () => {
        source?.close();
        if (!cancelled) {
          retryTimer = setTimeout(connect, 3000);
        }
      };
    }

    connect();

    return () => {
      cancelled = true;
      source?.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [orderId]);

  async function handleCancel() {
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
      const data = (await res.json()) as TrackOrderOutput & { message?: string };
      if (!res.ok) {
        setError(data.message ?? "Could not cancel order.");
        return;
      }
      setOrder(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCancelling(false);
    }
  }

  if (!order) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-500 dark:border-stone-800 dark:bg-stone-900">
        Connecting to live order tracking...
      </div>
    );
  }

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-amber-600">
            Live Order Tracking
          </p>
          <h3 className="text-base font-semibold">{order.restaurant_name}</h3>
          <p className="text-xs text-stone-500">
            ₹{order.total} · ETA {order.eta_minutes} min · {order.delivery_address}
          </p>
        </div>
        <span
          className={
            order.status === "CANCELLED"
              ? "inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300"
              : "inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
          }
        >
          {order.status === "CANCELLED" && <XCircle className="h-3.5 w-3.5" />}
          {order.status.replaceAll("_", " ")}
        </span>
      </div>

      {order.status !== "CANCELLED" && (
        <div className="grid grid-cols-5 gap-1.5">
          {STEPS.map((step, idx) => {
            const Icon = step.icon;
            const active = idx <= currentIdx;
            return (
              <div
                key={step.key}
                className={
                  active
                    ? "flex flex-col items-center gap-1 rounded-lg bg-amber-50 p-2 text-center text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                    : "flex flex-col items-center gap-1 rounded-lg bg-stone-100 p-2 text-center text-stone-400 dark:bg-stone-800/60"
                }
              >
                <Icon className="h-4 w-4" />
                <span className="text-[10px] font-medium leading-tight">{step.label}</span>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {canCancel && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleCancel}
          disabled={cancelling}
        >
          {cancelling ? "Cancelling..." : "Cancel order"}
        </Button>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { CartView, OrderView } from "@/lib/genie/gate";
import { api, errorText, rupees } from "./api";

/** The square veg / non-veg mark printed on every food packet in India. */
export function VegMark({ type }: { type: "veg" | "egg" | "nonveg" }) {
  const [color, label] = { veg: ["#1a7f37", "Vegetarian"], egg: ["#b7791f", "Contains egg"], nonveg: ["#9b2c1c", "Non-vegetarian"] }[type];
  return (
    <span role="img" aria-label={label} title={label} className="mt-1 grid size-3.5 shrink-0 place-items-center border-[1.5px]" style={{ borderColor: color }}>
      <span className="size-1.5 rounded-full" style={{ background: color }} />
    </span>
  );
}

export function CartPanel({ cart, busy, onCart, onCheckout }: { cart: CartView; busy: boolean; onCart: (c: CartView) => void; onCheckout: () => void }) {
  const [error, setError] = useState("");

  async function setQuantity(dishId: string, quantity: number) {
    setError("");
    try {
      onCart((await api<{ cart: CartView }>(`/api/cart/items/${dishId}`, "PATCH", { quantity })).cart);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <section aria-label="Cart" className="bill bg-card px-5 pt-5">
      <h2 className="font-display text-xl font-bold">{cart.restaurant?.name ?? "Your cart"}</h2>
      {cart.empty ? <p className="mt-2 text-muted">Nothing here yet. Ask Genie for a dish and it shows up on this bill.</p> : (
        <>
          <p className="text-sm text-muted">Arrives in about {cart.eta_minutes} min</p>
          <ul className="mt-4 space-y-3">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex gap-2.5">
                <VegMark type={i.veg_type} />
                <div className="min-w-0 flex-1">
                  <p className="leading-snug font-medium">{i.name}</p>
                  <div className="mt-1 flex items-center gap-1 text-sm">
                    <Step label={`One less ${i.name}`} disabled={busy} onClick={() => setQuantity(i.dish_id, i.quantity - 1)}>−</Step>
                    <span className="w-7 text-center tabular-nums">{i.quantity}</span>
                    <Step label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => setQuantity(i.dish_id, i.quantity + 1)}>+</Step>
                  </div>
                </div>
                <p className="tabular-nums">{rupees(i.line_total)}</p>
              </li>
            ))}
          </ul>
          <dl className="mt-4 border-t border-dashed border-ink/30 pt-3">
            <div className="flex justify-between text-sm text-muted"><dt>Delivery</dt><dd>Free</dd></div>
            <div className="flex justify-between text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{rupees(cart.items_total)}</dd></div>
          </dl>
          {cart.above_high_value_threshold
            ? <p className="mt-1 text-sm font-medium text-chilli">Above ₹2,000, so Genie will ask you twice.</p>
            : cart.over_budget && <p className="mt-1 text-sm font-medium text-chilli">Over your usual {rupees(cart.budget)} budget</p>}
          <button disabled={busy} onClick={onCheckout} className="btn btn-quiet mt-4 w-full">Review order</button>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-chilli">{error}</p>}
    </section>
  );
}

function Step({ label, ...props }: { label: string } & React.ComponentProps<"button">) {
  return <button aria-label={label} className="grid size-7 place-items-center rounded border border-line text-base leading-none hover:border-leaf" {...props} />;
}

const STAGES = [
  ["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Being cooked"],
  ["OUT_FOR_DELIVERY", "On its way"], ["DELIVERED", "Delivered"],
] as const;
const isFinal = (o: OrderView) => o.status === "DELIVERED" || o.status === "CANCELLED";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function OrderPanel({ order, onOrder }: { order: OrderView; onOrder: (o: OrderView) => void }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const { order_id } = order;
  const done = isFinal(order);

  // Live updates over Server-Sent Events. The browser reconnects by itself if the stream ends early.
  useEffect(() => {
    if (done) return;
    const events = new EventSource(`/api/orders/${order_id}/events`);
    events.onmessage = (e) => onOrder(JSON.parse(e.data) as OrderView);
    return () => events.close();
  }, [order_id, done, onOrder]);

  async function cancel() {
    if (!asking) return setAsking(true);
    setAsking(false);
    try {
      onOrder(await api<OrderView>(`/api/orders/${order_id}/cancel`, "POST"));
    } catch (err) {
      setError(errorText(err));
    }
  }

  const reached = STAGES.findIndex(([s]) => s === order.status);
  return (
    <section aria-label="Latest order" className="rounded-xl bg-leaf p-5 text-white">
      <h2 className="font-display text-xl font-bold">{order.restaurant.name}</h2>
      <p className="text-sm text-white/80">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, {rupees(order.total)}</p>
      {order.status === "CANCELLED" ? <p role="status" className="mt-4 font-semibold">This order was cancelled.</p> : (
        <ol role="status" className="mt-4">
          {STAGES.map(([status, label], i) => {
            const at = order.timeline.find((t) => t.status === status)?.at;
            return (
              <li key={status} aria-current={i === reached ? "step" : undefined} className="relative flex items-baseline gap-3 pb-3 last:pb-0">
                {i < STAGES.length - 1 && <span className={`absolute top-3 left-[5px] h-full w-0.5 ${i < reached ? "bg-marigold" : "bg-white/25"}`} />}
                <span className={`relative size-3 shrink-0 self-center rounded-full ${i <= reached ? "bg-marigold" : "border-2 border-white/40 bg-leaf"}`} />
                <span className={i === reached ? "font-bold" : i < reached ? "" : "text-white/65"}>{label}</span>
                {at && <time suppressHydrationWarning className="ml-auto text-xs text-white/75 tabular-nums">{clock(at)}</time>}
              </li>
            );
          })}
        </ol>
      )}
      {order.can_cancel && (
        <div className="mt-4 flex items-center gap-4 text-sm">
          <button onClick={cancel} className="font-semibold underline underline-offset-2 focus-visible:outline-marigold">{asking ? "Yes, cancel this order" : "Cancel order"}</button>
          {asking && <button onClick={() => setAsking(false)} className="focus-visible:outline-marigold">Keep it</button>}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-medium">{error}</p>}
    </section>
  );
}

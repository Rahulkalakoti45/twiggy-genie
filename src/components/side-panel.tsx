"use client";

import { useEffect, useRef, useState } from "react";
import type { CartView, OrderView } from "@/lib/genie/gate";
import { rupees } from "@/lib/money";
import { api, errorText } from "./api";
import { DishPhoto, DishPhotos } from "./dish-photo";
import { VegMark } from "./icons";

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

  if (cart.empty) {
    return (
      <section aria-label="Cart">
        <h2 className="title text-2xl">Your order</h2>
        <div data-plate className="relative mt-4 overflow-hidden rounded-3xl">
          <DishPhoto name="Veg Thali" large className="h-56 w-full" />
          <p className="absolute inset-0 grid place-items-end bg-linear-to-t from-ink/90 to-ink/10 p-5 text-lg leading-snug font-bold text-white">Nothing here yet. Ask Genie for a dish and it lands here.</p>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Cart">
      <h2 className="title text-2xl">Your order</h2>
      <DishPhotos names={cart.items.map((i) => i.name)} className="mt-4 h-56 rounded-3xl" />
      <div className="mt-4 flex items-baseline justify-between gap-3">
        <p className="text-lg font-bold">{cart.restaurant?.name}</p>
        <p className="shrink-0 text-sm font-semibold text-muted">{cart.eta_minutes} min</p>
      </div>
      <ul className="mt-3 space-y-3">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="flex gap-2.5">
            <VegMark type={i.veg_type} />
            <div className="min-w-0 flex-1">
              <p className="leading-snug font-semibold">{i.name}</p>
              <div className="mt-1.5 flex w-fit items-center rounded-lg bg-paper text-sm ring-1 ring-line">
                <Step label={`One less ${i.name}`} disabled={busy} onClick={() => setQuantity(i.dish_id, i.quantity - 1)}>−</Step>
                <span className="w-6 text-center font-bold tabular-nums">{i.quantity}</span>
                <Step label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => setQuantity(i.dish_id, i.quantity + 1)}>+</Step>
              </div>
            </div>
            <p className="font-semibold tabular-nums">{rupees(i.line_total)}</p>
          </li>
        ))}
      </ul>
      <dl className="mt-4 border-t border-dashed border-muted/50 pt-3">
        <div className="flex justify-between text-sm"><dt>Delivery</dt><dd className="font-bold text-good">Free</dd></div>
        <div className="flex items-baseline justify-between text-lg font-bold"><dt>Total</dt><dd className="title text-2xl tabular-nums">{rupees(cart.items_total)}</dd></div>
      </dl>
      {cart.above_high_value_threshold
        ? <p className="mt-1 text-sm font-semibold text-chilli">Above ₹2,000, so Genie will ask you twice.</p>
        : cart.over_budget && <p className="mt-1 text-sm font-semibold text-chilli">Over your usual {rupees(cart.budget)} budget</p>}
      <button disabled={busy} onClick={onCheckout} className="btn btn-main mt-4 w-full">Review order</button>
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-chilli">{error}</p>}
    </section>
  );
}

function Step({ label, ...props }: { label: string } & React.ComponentProps<"button">) {
  return <button aria-label={label} className="grid size-8 place-items-center rounded-lg text-lg leading-none hover:bg-tint" {...props} />;
}

const STAGES = [
  ["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Being cooked"],
  ["OUT_FOR_DELIVERY", "On its way"], ["DELIVERED", "Delivered"],
] as const;
const isFinal = (o: OrderView) => o.status === "DELIVERED" || o.status === "CANCELLED";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export function OrderPanel({ order, showPhotos, onOrder }: { order: OrderView; showPhotos: boolean; onOrder: (o: OrderView) => void }) {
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
    <section aria-label="Latest order">
      <h2 className="title text-2xl">{done ? "Your last order" : "On the way to you"}</h2>
      <div className="mt-4 overflow-hidden rounded-3xl bg-paper shadow-lift">
        {showPhotos && <DishPhotos names={order.items.map((i) => i.name)} className="h-48" />}
        <div className="p-5">
          <p className="text-lg font-bold">{order.restaurant.name}</p>
          <p className="text-sm text-muted">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, {rupees(order.total)}</p>
          {order.status === "CANCELLED" ? <p role="status" className="mt-4 font-semibold">This order was cancelled.</p> : (
            <>
              <Ride order={order} />
              <p role="status" className="sr-only">{STAGES[reached]?.[1]}</p>
              <ol className="mt-5">
                {STAGES.map(([status, label], i) => {
                  const at = order.timeline.find((t) => t.status === status)?.at;
                  return (
                    <li key={status} aria-current={i === reached ? "step" : undefined} className="relative flex items-baseline gap-3 pb-3 last:pb-0">
                      {i < STAGES.length - 1 && <span className={`absolute top-3 left-[5px] h-full w-0.5 ${i < reached ? "bg-accent" : "bg-line"}`} />}
                      <span className={`relative size-3 shrink-0 self-center rounded-full ${i <= reached ? "bg-accent" : "border-2 border-line bg-paper"}`} />
                      <span className={i === reached ? "font-bold" : i < reached ? "" : "text-muted"}>{label}</span>
                      {at && <time suppressHydrationWarning className="ml-auto text-xs text-muted tabular-nums">{clock(at)}</time>}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
          {order.can_cancel && (
            <div className="mt-4 flex items-center gap-4 text-sm">
              <button onClick={cancel} className="font-semibold underline underline-offset-2">{asking ? "Yes, cancel this order" : "Cancel order"}</button>
              {asking && <button onClick={() => setAsking(false)}>Keep it</button>}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-sm font-medium text-chilli">{error}</p>}
        </div>
      </div>
    </section>
  );
}

/** A little shop front with an awning. */
export function Shop({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 40 36" aria-hidden className={className}><path d="M4 16H36V35H4Z" fill="#fff" stroke="#e7e7ec" /><path d="M2 6H38L36 17H4Z" fill="#ff4b1f" /><path d="M11 6L10 17H17V6ZM24 6V17H31L30 6Z" fill="#fff1ec" /><rect x="8" y="22" width="9" height="13" fill="#1c1c24" /><rect x="21" y="22" width="11" height="7" fill="#cfd8e6" /></svg>
  );
}

/** The scooter waits at the restaurant, then rides home exactly as long as the delivery takes. */
function Ride({ order }: { order: OrderView }) {
  const scooter = useRef<HTMLDivElement>(null);
  const { status, next_status_at } = order;
  const left = order.timeline.find((t) => t.status === "OUT_FOR_DELIVERY")?.at;

  useEffect(() => {
    if (status !== "OUT_FOR_DELIVERY" || !left || !next_status_at) return;
    const start = Date.parse(left), total = Date.parse(next_status_at) - start;
    const ride = scooter.current?.animate([{ left: "0%" }, { left: "100%" }], { duration: total, fill: "forwards" });
    if (ride) ride.currentTime = Math.max(0, Date.now() - start); // joined midway, e.g. after a reload
    return () => ride?.cancel();
  }, [status, left, next_status_at]);

  return (
    <div aria-hidden className="mt-5 flex items-end gap-2">
      <Shop className="w-9 shrink-0" />
      <div className="relative h-10 flex-1">
        <div className="absolute inset-x-0 bottom-0 h-[3px] rounded bg-[repeating-linear-gradient(90deg,#1c1c24_0_10px,transparent_10px_18px)] opacity-25" />
        <div className="absolute inset-y-0 right-11 left-0">
          <div ref={scooter} className="absolute bottom-[3px] w-11" style={{ left: status === "DELIVERED" ? "100%" : "0%" }}>
            <svg viewBox="0 0 46 36"><rect x="2" y="7" width="15" height="13" rx="2.5" fill="#ff4b1f" /><path d="M4 21H20L25 27H33L30 11H36" stroke="#62626e" strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round" fill="none" /><path d="M20 21L23 12L29 15" stroke="#1c1c24" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" /><circle cx="24" cy="6" r="4.6" fill="#ffb020" /><circle cx="11" cy="29" r="5" fill="#1c1c24" stroke="#fff" strokeWidth="2" /><circle cx="35" cy="29" r="5" fill="#1c1c24" stroke="#fff" strokeWidth="2" /></svg>
          </div>
        </div>
      </div>
      <svg viewBox="0 0 40 36" className="w-9 shrink-0"><path d="M6 17H34V35H6Z" fill="#fff" stroke="#e7e7ec" /><path d="M20 2L38 18H2Z" fill="#1c1c24" /><rect x="16" y="23" width="8" height="12" fill={status === "DELIVERED" ? "#ffb020" : "#62626e"} /></svg>
    </div>
  );
}

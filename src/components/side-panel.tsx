"use client";

import { useEffect, useRef, useState } from "react";
import type { CartView, OrderView } from "@/lib/genie/gate";
import { api, errorText, rupees } from "./api";
import { Thali } from "./dish-art";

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
    <section aria-label="Cart">
      <PlateStage items={cart.items}>
        {cart.empty && (
          <div className="mt-5 text-center">
            <h2 className="font-display text-4xl leading-none font-bold">Your thali is empty</h2>
            <p className="mt-2">Ask Genie for a dish and it lands here.</p>
          </div>
        )}
      </PlateStage>
      {!cart.empty && (
        <div className="slip relative -mt-12">
          <div className="bill bg-card px-5 pt-5 text-ink">
            <h2 className="font-display text-xl font-bold">{cart.restaurant?.name}</h2>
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
            <button disabled={busy} onClick={onCheckout} className="btn btn-main mt-4 w-full">Review order</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-chilli">{error}</p>}
    </section>
  );
}

function Step({ label, ...props }: { label: string } & React.ComponentProps<"button">) {
  return <button aria-label={label} className="grid size-7 place-items-center rounded border border-line text-base leading-none hover:border-ink" {...props} />;
}

const STAGES = [
  ["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Being cooked"],
  ["OUT_FOR_DELIVERY", "On its way"], ["DELIVERED", "Delivered"],
] as const;
const isFinal = (o: OrderView) => o.status === "DELIVERED" || o.status === "CANCELLED";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function OrderPanel({ order, showPlate, onOrder }: { order: OrderView; showPlate: boolean; onOrder: (o: OrderView) => void }) {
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
      {showPlate && <PlateStage items={order.items} />}
      <div className={`relative rounded-2xl border border-line bg-card p-5 ${showPlate ? "-mt-12" : ""}`}>
        <h2 className="font-display text-xl font-bold">{order.restaurant.name}</h2>
        <p className="text-sm text-muted">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, {rupees(order.total)}</p>
        {order.status !== "CANCELLED" && <Ride order={order} />}
        {order.status === "CANCELLED" ? <p role="status" className="mt-4 font-semibold">This order was cancelled.</p> : (
          <div role="status">
          <ol className="mt-4">
              {STAGES.map(([status, label], i) => {
                const at = order.timeline.find((t) => t.status === status)?.at;
                return (
                  <li key={status} aria-current={i === reached ? "step" : undefined} className="relative flex items-baseline gap-3 pb-3 last:pb-0">
                    {i < STAGES.length - 1 && <span className={`absolute top-3 left-[5px] h-full w-0.5 ${i < reached ? "bg-accent" : "bg-line"}`} />}
                    <span className={`relative size-3 shrink-0 self-center rounded-full ${i <= reached ? "bg-accent" : "border-2 border-line bg-card"}`} />
                    <span className={i === reached ? "font-bold" : i < reached ? "" : "text-muted"}>{label}</span>
                    {at && <time suppressHydrationWarning className="ml-auto text-xs text-muted tabular-nums">{clock(at)}</time>}
                  </li>
                );
              })}
            </ol>
        </div>
        )}
        {order.can_cancel && (
          <div className="mt-4 flex items-center gap-4 text-sm">
            <button onClick={cancel} className="font-semibold underline underline-offset-2">{asking ? "Yes, cancel this order" : "Cancel order"}</button>
            {asking && <button onClick={() => setAsking(false)}>Keep it</button>}
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-sm font-medium text-chilli">{error}</p>}
      </div>
    </section>
  );
}

/** The plate on a panel of colour that fills the top of the side panel. The card after it overlaps the colour. */
function PlateStage({ items, children }: { items: { dish_id: string; name: string; quantity: number }[]; children?: React.ReactNode }) {
  return (
    <div className={`-mx-5 -mt-5 bg-accent px-6 pt-6 text-white lg:-mx-6 lg:-mt-6 ${children ? "pb-8" : "pb-18"}`}>
      <Thali dishes={items.map((i) => ({ key: i.dish_id, name: i.name, quantity: i.quantity }))} className="mx-auto w-full max-w-72" />
      {children}
    </div>
  );
}

/** A little shop front with an awning. */
export function Shop({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 40 36" aria-hidden className={className}><path d="M4 16H36V35H4Z" fill="#e3e6eb" /><path d="M2 6H38L36 17H4Z" fill="#f7ad19" /><path d="M11 6L10 17H17V6ZM24 6V17H31L30 6Z" fill="#b3321f" /><rect x="8" y="22" width="9" height="13" fill="#3a3d46" /><rect x="21" y="22" width="11" height="7" fill="#a9c4dc" /></svg>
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
      <Shop className="w-10 shrink-0" />
      <div className="relative h-10 flex-1">
        <div className="absolute inset-x-0 bottom-0 h-[3px] rounded bg-[repeating-linear-gradient(90deg,#17181c_0_10px,transparent_10px_18px)] opacity-30" />
        <div className="absolute inset-y-0 right-11 left-0">
          <div ref={scooter} className="absolute bottom-[3px] w-11" style={{ left: status === "DELIVERED" ? "100%" : "0%" }}>
            <svg viewBox="0 0 46 36"><rect x="2" y="7" width="15" height="13" rx="2" fill="#f7ad19" /><path d="M4 21H20L25 27H33L30 11H36" stroke="#5b5f69" strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round" fill="none" /><path d="M20 21L23 12L29 15" stroke="#e8743b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" /><circle cx="24" cy="6" r="4.6" fill="#b3321f" /><circle cx="11" cy="29" r="5" fill="#17181c" stroke="#fff" strokeWidth="2" /><circle cx="35" cy="29" r="5" fill="#17181c" stroke="#fff" strokeWidth="2" /></svg>
          </div>
        </div>
      </div>
      <svg viewBox="0 0 40 36" className="w-10 shrink-0"><path d="M6 17H34V35H6Z" fill="#e3e6eb" /><path d="M20 2L38 18H2Z" fill="#b3321f" /><rect x="16" y="23" width="8" height="12" fill={status === "DELIVERED" ? "#f7ad19" : "#3a3d46"} /></svg>
    </div>
  );
}

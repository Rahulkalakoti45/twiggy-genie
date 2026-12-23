"use client";

import { useCallback, useRef, useState } from "react";
import type { CartView, GenieData, GenieMessage, OrderView } from "@/lib/genie/gate";
import { api, rupees, type PublicUser } from "./api";
import { Chat } from "./chat";
import { ConnectDialog, ProfileDialog } from "./dialogs";
import { allergenLabel, DIET_LABEL } from "./profile-fields";
import { CartPanel, OrderPanel } from "./side-panel";

type Props = {
  user: PublicUser;
  cart: CartView;
  order: OrderView | null;
  conversation: { id: string; messages: GenieMessage[] } | null;
};

export function GenieApp(initial: Props) {
  const [user, setUser] = useState(initial.user);
  const [cart, setCart] = useState(initial.cart);
  const [order, setOrder] = useState(initial.order);
  const [chat, setChat] = useState({ key: 0, conversation: initial.conversation });
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  const [panelOpen, setPanelOpen] = useState(false); // phones only; always visible on wide screens
  const outboxRef = useRef<((text: string) => void) | null>(null);

  // The chat stream carries cart and order updates as each tool finishes.
  const onData = useCallback((part: { type: string; data: unknown }) => {
    if (part.type === "data-cart") setCart(part.data as CartView);
    if (part.type === "data-order") setOrder(part.data as OrderView);
  }, []);

  const isSaved = (n: GenieData["noted"]) => n.allergens.every((a) => user.allergens.includes(a)) && (!n.diet || n.diet === user.diet);
  async function saveNoted(n: GenieData["noted"]) {
    const saved = await api<{ user: PublicUser }>("/api/me", "PATCH", {
      allergens: [...new Set([...user.allergens, ...n.allergens])], ...(n.diet && { diet: n.diet }),
    }).catch(() => null);
    if (saved) setUser(saved.user);
    else setDialog("profile"); // couldn't save in one click: let them do it by hand
  }

  const active = order && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  const panelLabel = cart.empty ? (active ? "Track order" : "Cart") : `Cart, ${rupees(cart.items_total)}`;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5 sm:gap-4 sm:px-6">
        <p className="font-display text-xl font-bold text-leaf">Twiggy</p>
        <button onClick={() => setDialog("profile")} className="min-w-0 truncate rounded-full bg-mint px-3 py-1.5 text-sm font-medium hover:bg-line" title="Edit your profile">
          {DIET_LABEL[user.diet]}{user.allergens.length ? `, no ${user.allergens.map(allergenLabel).join(", ")}` : ""} in {user.city}
        </button>
        <nav className="ml-auto flex shrink-0 gap-3 text-sm font-semibold text-leaf sm:gap-5">
          <button onClick={() => setDialog("connect")} className="hidden hover:underline sm:block">Use your own AI</button>
          <button disabled={busy} onClick={() => setChat((c) => ({ key: c.key + 1, conversation: null }))} className="hover:underline">New chat</button>
          <button onClick={() => setPanelOpen((o) => !o)} aria-expanded={panelOpen} className="hover:underline lg:hidden">{panelOpen ? "Back to chat" : panelLabel}</button>
        </nav>
      </header>
      <main className="flex min-h-0 flex-1">
        <div className={`min-w-0 flex-1 flex-col ${panelOpen ? "hidden lg:flex" : "flex"}`}>
          <Chat key={chat.key} conversation={chat.conversation} outboxRef={outboxRef} onBusy={setBusy} onData={onData} actions={{ saveNoted, isSaved }} />
        </div>
        <aside className={`w-full space-y-4 overflow-y-auto p-4 lg:block lg:w-88 lg:border-l lg:border-line lg:p-5 ${panelOpen ? "block" : "hidden"}`}>
          <CartPanel cart={cart} busy={busy} onCart={setCart} onCheckout={() => { setPanelOpen(false); outboxRef.current?.("Show me the final bill"); }} />
          {order && <OrderPanel key={order.order_id} order={order} onOrder={setOrder} />}
          <button onClick={() => setDialog("connect")} className="text-sm font-semibold text-leaf underline underline-offset-2 sm:hidden">Use your own AI</button>
        </aside>
      </main>
      {dialog === "profile" && <ProfileDialog user={user} onSaved={setUser} onClose={() => setDialog(null)} />}
      {dialog === "connect" && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

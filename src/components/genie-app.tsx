"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GroupView } from "@/lib/commerce/groups";
import type { CartView, GenieData, GenieMessage, OrderView } from "@/lib/genie/gate";
import { rupees } from "@/lib/money";
import { api, errorText, type PublicUser } from "./api";
import { Chat } from "./chat";
import { ConnectDialog, ProfileDialog } from "./dialogs";
import { GroupDialog, GroupPanel } from "./group";
import { Petals } from "./moments";
import { eatsLabel } from "./profile-fields";
import { CartPanel, OrderPanel } from "./side-panel";

type Props = {
  user: PublicUser;
  cart: CartView;
  order: OrderView | null;
  conversation: { id: string; messages: GenieMessage[] } | null;
  /** What this user can order in their city. */
  cuisines: string[];
  group: GroupView | null;
  /** The order they repeat most, if it can be ordered today. */
  usual: { dish: string; total: number; times: number } | null;
};

export function GenieApp(initial: Props) {
  const router = useRouter();
  const [user, setUser] = useState(initial.user);
  // A new city or diet changes what is on offer, so the server works out `cuisines` again.
  const saveUser = (u: PublicUser) => { setUser(u); router.refresh(); };
  const [cart, setCart] = useState(initial.cart);
  const [order, setOrder] = useState(initial.order);
  const [chat, setChat] = useState({ key: 0, conversation: initial.conversation });
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"profile" | "connect" | "group" | null>(null);
  const [panelOpen, setPanelOpen] = useState(false); // phones only; always visible on wide screens
  const [group, setGroup] = useState(initial.group);
  const [notice, setNotice] = useState("");
  const outboxRef = useRef<((text: string) => void) | null>(null);

  // The chat stream carries cart and order updates as each tool finishes.
  const onData = useCallback((part: { type: string; data: unknown }) => {
    if (part.type === "data-cart") setCart(part.data as CartView);
    if (part.type === "data-order") setOrder(part.data as OrderView);
  }, []);

  // Friends change the shared cart from their own phones, so look for news. Not while Genie works: the stream has it first.
  const together = group?.status === "open";
  useEffect(() => {
    if (busy) return;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      api<{ group: GroupView | null; cart: CartView }>("/api/groups").then((now) => { setGroup(now.group); setCart(now.cart); }, () => {});
    };
    const first = setTimeout(load); // after every reply too: Genie may have opened a group, or ordered
    const timer = together ? setInterval(load, 4000) : undefined;
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [busy, together]);

  const isSaved = (n: GenieData["noted"]) => n.allergens.every((a) => user.allergens.includes(a)) && (!n.diet || n.diet === user.diet);
  async function saveNoted(n: GenieData["noted"]) {
    const saved = await api<{ user: PublicUser }>("/api/me", "PATCH", {
      allergens: [...new Set([...user.allergens, ...n.allergens])], ...(n.diet && { diet: n.diet }),
    }).catch(() => null);
    if (saved) saveUser(saved.user);
    else setDialog("profile"); // couldn't save in one click: let them do it by hand
  }

  /** Swap the plate to one dish from the cards under a reply, then show its bill. */
  async function choose(dishId: string) {
    try {
      const old = cart.items[0]; // the cards only show while there is at most one dish (see canSwap)
      let next = (await api<{ cart: CartView }>("/api/cart/items", "POST", { dish_id: dishId, quantity: old?.quantity ?? 1, replace_cart: true })).cart;
      // Another restaurant's dish is already gone; one from the same restaurant is removed here.
      if (old && next.items.some((i) => i.dish_id === old.dish_id)) {
        next = (await api<{ cart: CartView }>(`/api/cart/items/${old.dish_id}`, "DELETE")).cart;
      }
      setCart(next);
      outboxRef.current?.("Show me the final bill");
    } catch (err) {
      setNotice(errorText(err));
    }
  }

  // Petals fall when an order is placed or delivered while the page is open, not again on reload.
  const momentOf = (o: OrderView | null) => (o && (o.status === "PLACED" || o.status === "DELIVERED") ? o.order_id + o.status : "");
  const moment = momentOf(order);

  // An open group comes first: the link and who has joined are what the host is waiting for.
  const groupPanel = <GroupPanel group={group} onStart={() => setDialog("group")} onClosed={() => setGroup(null)} />;
  const active = order && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  const panelLabel = cart.empty ? (active ? "Track order" : "Cart") : `Cart, ${rupees(cart.items_total)}`;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-2.5 border-b border-line px-4 py-3.5 sm:gap-4 sm:px-8">
        <p className="title text-2xl leading-none text-accent sm:text-3xl">twiggy</p>
        <button onClick={() => setDialog("profile")} className="min-w-0 truncate rounded-xl bg-soft px-3.5 py-2 text-sm font-bold hover:bg-line" title="Edit your profile">
          {eatsLabel(user)} in {user.city}
        </button>
        <nav className="ml-auto flex shrink-0 gap-3 text-sm font-bold sm:gap-6">
          <button onClick={() => setDialog("group")} className="hidden hover:underline md:block">{together ? "Show group link" : "Order together"}</button>
          <button onClick={() => setDialog("connect")} className="hidden hover:underline sm:block">Use your own AI</button>
          <button disabled={busy} onClick={() => { setChat((c) => ({ key: c.key + 1, conversation: null })); router.refresh(); }} className="hover:underline">New<span className="max-sm:sr-only"> chat</span></button>
          <button onClick={() => setPanelOpen((o) => !o)} aria-expanded={panelOpen} data-plate className="hover:underline lg:hidden">{panelOpen ? "Back to chat" : panelLabel}</button>
        </nav>
      </header>
      {notice && <p role="alert" className="px-4 pt-2 font-semibold text-chilli sm:px-6">{notice} <button onClick={() => setNotice("")} className="underline">Dismiss</button></p>}
      <main className="flex min-h-0 flex-1">
        <div className={`min-w-0 flex-1 flex-col ${panelOpen ? "hidden lg:flex" : "flex"}`}>
          <Chat key={chat.key} cuisines={initial.cuisines} usual={initial.usual} conversation={chat.conversation} outboxRef={outboxRef} onBusy={setBusy} onData={onData} actions={{ saveNoted, isSaved, choose, canSwap: cart.items.length < 2 && !(together && group.people.length > 1) }} />
        </div>
        <aside className={`w-full space-y-8 overflow-x-hidden overflow-y-auto border-line bg-soft p-5 lg:block lg:w-100 lg:border-l lg:p-7 ${panelOpen ? "block" : "hidden"}`}>
          {together && groupPanel}
          {/* While food is on its way and the cart is empty, that order comes first. */}
          {!(cart.empty && active) && <CartPanel cart={cart} busy={busy} onCart={setCart} onCheckout={() => { setPanelOpen(false); outboxRef.current?.("Show me the final bill"); }} />}
          {order && <OrderPanel key={order.order_id} order={order} showPhotos={cart.empty && !!active} onOrder={setOrder} />}
          {!together && groupPanel}
          <button onClick={() => setDialog("connect")} className="text-sm font-semibold underline underline-offset-2 sm:hidden">Use your own AI</button>
        </aside>
      </main>
      {moment && moment !== momentOf(initial.order) && <Petals key={moment} />}
      {dialog === "profile" && <ProfileDialog user={user} onSaved={saveUser} onClose={() => setDialog(null)} />}
      {dialog === "group" && <GroupDialog user={user} group={group} onStarted={setGroup} onClose={() => setDialog(null)} />}
      {dialog === "connect" && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

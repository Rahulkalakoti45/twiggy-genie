"use client";

// The page behind a group link. A friend says what they can't eat, picks a dish, and sees their share.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { GroupView, groupMenu } from "@/lib/commerce/groups";
import { rupees } from "@/lib/money";
import { api, errorText } from "./api";
import { DishPhoto } from "./dish-photo";
import { allOfYou, People, Unsafe } from "./group";
import { AllergyField, DietField, eatsLabel } from "./profile-fields";
import { VegMark } from "./icons";

type Seen = { group: GroupView; you: string | null; is_host?: boolean };
type Menu = Awaited<ReturnType<typeof groupMenu>>;

const STATUS: Record<string, string> = {
  PLACED: "The order is placed.", ACCEPTED: "The restaurant accepted the order.", PREPARING: "Your food is being cooked.",
  OUT_FOR_DELIVERY: "The food is on its way.", DELIVERED: "The food has arrived.", CANCELLED: "This order was cancelled.",
};

export function FriendTable({ code }: { code: string }) {
  const path = `/api/groups/${code}`;
  const [seen, setSeen] = useState<Seen | null>(null);
  const [error, setError] = useState("");
  const setGroup = useCallback((group: GroupView) => setSeen((s) => s && { ...s, group }), []);

  // Everybody changes the same cart, so ask for news every few seconds while the page is in view.
  const over = seen?.group.status === "closed" || ["DELIVERED", "CANCELLED"].includes(seen?.group.order?.status ?? "");
  useEffect(() => {
    if (over) return;
    const load = () => api<Seen>(path).then((s) => { setSeen(s); setError(""); }, (err) => setError(errorText(err)));
    const first = setTimeout(load);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 4000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [path, over]);

  if (!seen) return <p role={error ? "alert" : "status"} className="grid min-h-dvh place-items-center px-5 text-center text-xl font-bold">{error || "Opening the group order…"}</p>;
  const { group, you, is_host } = seen;
  const host = group.host_name && group.host_name !== "Guest" ? group.host_name : "Your friend";
  const me = group.people.find((p) => p.id === you);
  const picking = group.status === "open" && !!me;
  return (
    <main className={picking ? "pb-28" : ""}>
      <header className="bg-tint px-5 pt-5 pb-10 sm:px-10">
        <div className="mx-auto max-w-6xl">
          <Link href="/" className="title text-3xl leading-none text-accent">twiggy</Link>
          <h1 className="title mt-8 text-4xl leading-[1.05] sm:text-6xl">
            {group.status === "open" ? (me ? `What would you like, ${me.name}?` : `${host} is ordering food in ${group.city}`) : group.status === "ordered" ? `${host} has ordered` : "This group order is closed"}
          </h1>
          {group.status === "open" && <p className="mt-4 max-w-2xl text-xl">{me ? `These dishes suit ${allOfYou(group.people.length)}: ${eatsLabel(group.needs)}.` : "Say what you can’t eat, then pick your dish. No account needed."}</p>}
          {group.order && <p role="status" className="mt-4 text-xl">{STATUS[group.order.status]}</p>}
        </div>
      </header>

      <div className="mx-auto grid max-w-[77rem] items-start gap-8 px-5 py-8 sm:px-10 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0">
          {is_host && <p className="mb-6 rounded-2xl bg-soft px-5 py-4">This is your own link, for your friends. <Link href="/" className="font-semibold underline underline-offset-2">Back to your chat</Link></p>}
          {group.status === "open" && !me && !is_host && <JoinForm path={path} host={host} onJoined={(s) => setSeen({ ...seen, ...s })} />}
          {picking && <Dishes path={path} group={group} mine={me.items} onChange={setGroup} />}
          {group.status === "ordered" && (
            <div className="overflow-hidden rounded-3xl bg-paper shadow-lift">
              <DishPhoto name={me?.items[0]?.name ?? "Veg Thali"} large className="h-64 w-full" />
              <div className="p-6 sm:p-8">
              <p className="title text-4xl leading-tight">{me ? (me.amount ? `Your share is ${rupees(me.amount)}` : "You have nothing to pay") : `The total is ${rupees(group.total)}`}</p>
              <p className="mt-2 text-lg">{me?.amount ? `Settle it with ${host}. ` : ""}From {group.restaurant?.name}, {rupees(group.total)} in all.</p>
              </div>
            </div>
          )}
          {group.status === "closed" && <p className="text-lg">Ask {host === "Your friend" ? "your friend" : host} for a new link, or <Link href="/" className="font-semibold text-accent underline underline-offset-2">order something yourself</Link>.</p>}
        </div>
        {group.status !== "closed" && (
          <aside className="space-y-4 rounded-3xl bg-soft p-6">
            <h2 className="title text-2xl leading-none">Who’s eating</h2>
            <Unsafe group={group} />
            <People group={group} you={you} />
            {group.total > 0 && <p className="flex justify-between border-t border-dashed border-ink/30 pt-3 text-lg font-bold"><span>Total</span><span className="tabular-nums">{rupees(group.total)}</span></p>}
          </aside>
        )}
      </div>

      {picking && (
        <p role="status" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper px-5 py-4 text-lg sm:px-10">
          <span className="mx-auto flex max-w-6xl items-baseline justify-between gap-4 leading-snug">
            <span>{me.items.length ? `${me.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}. ${host} checks the bill and orders.` : "Pick a dish you like"}</span>
            <strong className="shrink-0 tabular-nums">Yours: {rupees(me.amount)}</strong>
          </span>
        </p>
      )}
    </main>
  );
}

function JoinForm({ path, host, onJoined }: { path: string; host: string; onJoined: (s: Seen) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function join(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      onJoined(await api<Seen>(`${path}/join`, "POST", { name: form.get("name"), diet: form.get("diet"), allergens: form.getAll("allergens") }));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={join} className="max-w-xl space-y-5">
      <label className="block space-y-1 text-sm font-medium">Your name<input name="name" required maxLength={24} autoComplete="given-name" className="field" /></label>
      <DietField />
      <AllergyField />
      <p className="text-sm text-muted">{host === "Your friend" ? "Everybody" : `${host} and everybody`} with this link will see your name, diet and allergies.</p>
      {error && <p role="alert" className="font-medium text-chilli">{error}</p>}
      <button disabled={busy} className="btn btn-main w-full py-3.5">{busy ? "One moment…" : "Show me the food"}</button>
    </form>
  );
}

function Dishes({ path, group, mine, onChange }: { path: string; group: GroupView; mine: GroupView["people"][number]["items"]; onChange: (g: GroupView) => void }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // A new restaurant, or a new friend with an allergy, changes what can be offered.
  const depends = `${group.restaurant?.id} ${group.needs.diet} ${group.needs.allergens}`;
  useEffect(() => {
    let current = true;
    api<Menu>(`${path}/menu`).then((m) => { if (current) setMenu(m); }, (err) => { if (current) setError(errorText(err)); });
    return () => { current = false; };
  }, [path, depends]);

  async function want(dish_id: string, quantity: number) {
    setBusy(true);
    setError("");
    try {
      onChange((await api<{ group: GroupView }>(`${path}/picks`, "PUT", { dish_id, quantity })).group);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  if (!menu) return <p role="status" className="text-lg">{error || "Reading the menu…"}</p>;
  return (
    <section aria-label="Dishes">
      <h2 className="title mb-5 text-2xl leading-tight sm:text-3xl">{menu.restaurant ?? "The first dish anybody picks decides the restaurant"}</h2>
      {error && <p role="alert" className="mb-4 font-semibold text-chilli">{error}</p>}
      {!menu.dishes.length && <p className="text-lg">Nothing on this menu suits everybody. Ask your host to choose another restaurant.</p>}
      <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3">
        {menu.dishes.map((d) => {
          const n = mine.find((i) => i.dish_id === d.id)?.quantity ?? 0;
          return (
            <li key={d.id} className="flex flex-col">
              <DishPhoto name={d.name} large className={`aspect-[4/3] w-full rounded-2xl ${n ? "ring-3 ring-accent ring-offset-2" : ""}`} />
              <h3 className="mt-3 flex gap-1.5 leading-tight font-bold"><VegMark type={d.veg_type} />{d.name}</h3>
              {!menu.restaurant && <p className="mt-1 text-sm text-muted">{d.restaurant}</p>}
              <div className="mt-auto flex min-h-12 items-center justify-between gap-2 pt-2">
                <span className="font-bold tabular-nums">{rupees(d.price)}</span>
                {n ? (
                  <span className="flex items-center gap-1">
                    <Round label={`One less ${d.name}`} disabled={busy} onClick={() => want(d.id, n - 1)}>−</Round>
                    <span className="w-6 text-center font-bold tabular-nums">{n}</span>
                    <Round label={`One more ${d.name}`} disabled={busy || n >= 10} onClick={() => want(d.id, n + 1)}>+</Round>
                  </span>
                ) : <button aria-label={`Add ${d.name}`} disabled={busy} onClick={() => want(d.id, 1)} className="btn btn-quiet px-4 py-2">Add</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Round({ label, ...props }: { label: string } & React.ComponentProps<"button">) {
  return <button aria-label={label} className="grid size-9 place-items-center rounded-lg bg-soft text-lg leading-none hover:bg-line" {...props} />;
}

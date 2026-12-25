"use client";

// Ordering together, as the host sees it: the link to share, who joined, and what each person owes.

import { useState, useSyncExternalStore } from "react";
import type { GroupView } from "@/lib/commerce/groups";
import { SITE_URL } from "@/lib/site";
import { rupees } from "@/lib/money";
import { api, errorText, type PublicUser } from "./api";
import { Dialog } from "./dialogs";
import { eatsLabel } from "./profile-fields";

export const allOfYou = (n: number) => (n === 2 ? "both of you" : `all ${n} of you`);

const noChanges = () => () => {};

export function ShareLink({ code }: { code: string }) {
  // The server doesn't know the address in the browser's bar, so it renders the public one.
  const link = `${useSyncExternalStore(noChanges, () => window.location.origin, () => SITE_URL)}/g/${code}`;
  const [copied, setCopied] = useState("");
  const invite = `Let's order food together. Open this, say what you can't eat, and pick your dish: ${link}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Copied");
    } catch {
      setCopied("Couldn't copy. Select the link instead.");
    }
  }
  return (
    <div className="space-y-2">
      <p className="rounded-xl bg-soft px-3.5 py-2.5 font-mono text-sm break-all select-all">{link.replace(/^https?:\/\//, "")}</p>
      <div className="flex flex-wrap gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer" className="btn btn-main px-4 py-2.5">Send on WhatsApp</a>
        <button onClick={copy} className="btn btn-quiet px-4 py-2.5">Copy link</button>
      </div>
      <p role="status" className="text-sm font-medium empty:hidden">{copied}</p>
    </div>
  );
}

/** Everybody in the group: what they eat, what they picked, what it costs. `you` is the id of the person looking. */
export function People({ group, you }: { group: GroupView; you: string | null }) {
  return (
    <ul className="space-y-3">
      {group.people.map((p) => (
        <li key={p.id} className="flex items-baseline gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{p.id === you ? "You" : p.name || "Host"}</p>
            <p className="text-sm text-muted">{eatsLabel(p)}</p>
            {p.items.length > 0 && <p className="text-sm">{p.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>}
          </div>
          <p className="font-semibold tabular-nums">{p.amount ? rupees(p.amount) : ""}</p>
        </li>
      ))}
    </ul>
  );
}

export function GroupPanel({ group, onStart, onClosed }: { group: GroupView | null; onStart: () => void; onClosed: () => void }) {
  const [error, setError] = useState("");
  if (!group) {
    return (
      <section aria-label="Group order" className="rounded-3xl bg-tint p-6">
        <h2 className="title text-xl">Eating with friends?</h2>
        <p className="mt-1">Send them a link. They say what they can’t eat and pick their own dish.</p>
        <button onClick={onStart} className="btn mt-4 bg-paper hover:bg-ink hover:text-white">Start a group order</button>
      </section>
    );
  }
  async function close() {
    try {
      await api("/api/groups", "DELETE");
      onClosed();
    } catch (err) {
      setError(errorText(err));
    }
  }
  const open = group.status === "open";
  return (
    <section aria-label="Group order" className="space-y-4 rounded-3xl bg-paper p-6 shadow-lift">
      <div>
        <h2 className="title text-xl">{open ? "Ordering together" : "Who had what"}</h2>
        {open && <p className="mt-1">{group.people.length > 1 ? <>Genie now only picks food that suits {allOfYou(group.people.length)}: <strong className="font-semibold">{eatsLabel(group.needs)}</strong>.</> : "Nobody has joined yet. Send the link."}</p>}
      </div>
      {open && <ShareLink code={group.code} />}
      <Unsafe group={group} />
      <People group={group} you="host" />
      {open
        ? <button onClick={close} className="text-sm font-semibold underline underline-offset-2">Stop the group order</button>
        : <button onClick={onStart} className="text-sm font-semibold underline underline-offset-2">Start a new group order</button>}
      {error && <p role="alert" className="text-sm font-semibold text-chilli">{error}</p>}
    </section>
  );
}

/** Somebody joined later and can't eat what is already in the cart. The server refuses to order it. */
export function Unsafe({ group }: { group: GroupView }) {
  if (!group.unsafe.length) return null;
  return (
    <p role="alert" className="rounded-xl bg-tint px-4 py-2.5 text-sm font-semibold text-chilli">
      Not safe for everyone, so it can’t be ordered: {group.unsafe.join("; ")}.
    </p>
  );
}

/** Asks for a name, then shows the link in the same place. Opened again later, it shows the link at once. */
export function GroupDialog({ user, group, onStarted, onClose }: { user: PublicUser; group: GroupView | null; onStarted: (g: GroupView) => void; onClose: () => void }) {
  const [error, setError] = useState("");
  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      onStarted((await api<{ group: GroupView }>("/api/groups", "POST", { name: new FormData(e.currentTarget).get("name") })).group);
    } catch (err) {
      setError(errorText(err));
    }
  }
  if (group?.status === "open") {
    return (
      <Dialog title="Send this link to your friends" onClose={onClose}>
        <div className="space-y-5">
          <ShareLink code={group.code} />
          <p>{group.people.length > 1 ? `${group.people.length - 1} joined so far.` : "Nobody has joined yet."} Their dishes appear in your order by themselves. When everybody has picked, review the bill and say yes.</p>
          <button onClick={onClose} className="btn btn-quiet w-full">Done</button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Order together" onClose={onClose}>
      <form onSubmit={start} className="space-y-4">
        <ul className="space-y-2">
          <li>Friends open your link. They need no account.</li>
          <li>From then on, only dishes that everybody can eat are shown and ordered.</li>
          <li>You check the bill and say yes. Everybody sees their own share.</li>
        </ul>
        <label className="block space-y-1 text-sm font-medium">Your name, as friends see it
          <input name="name" data-focus required maxLength={24} autoComplete="given-name" defaultValue={user.name === "Guest" ? "" : user.name.split(" ")[0].slice(0, 24)} className="field" />
        </label>
        <p className="text-sm text-muted">Everybody with the link sees the group’s names, diets and allergies. Your address stays private.</p>
        {error && <p role="alert" className="text-sm font-medium text-chilli">{error}</p>}
        <button className="btn btn-main w-full">Get the link</button>
      </form>
    </Dialog>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorText, type PublicUser } from "./api";
import { ProfileFields, readProfile } from "./profile-fields";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <dialog ref={(el) => { if (el && !el.open) { el.showModal(); el.querySelector<HTMLElement>("[data-focus]")?.focus(); } }} onClose={onClose}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl bg-paper p-6 text-ink backdrop:bg-ink/50">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="font-display text-2xl font-bold">{title}</h2>
        <button onClick={onClose} className="rounded px-2 py-1 text-sm font-semibold text-muted hover:text-ink">Close</button>
      </div>
      {children}
    </dialog>
  );
}

export function ProfileDialog({ user, onSaved, onClose }: { user: PublicUser; onSaved: (u: PublicUser) => void; onClose: () => void }) {
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false); // deleting takes a second click

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const address = String(form.get("address")).trim();
    try {
      // Send the address only if it was edited: a new city then gets its own default address.
      const { user: saved } = await api<{ user: PublicUser }>("/api/me", "PATCH", {
        name: form.get("name"), ...readProfile(form), ...(address !== user.address && { address }),
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function logout() {
    await api("/api/auth/logout", "POST").catch(() => {});
    window.location.reload();
  }

  async function deleteAccount() {
    if (!asking) return setAsking(true);
    try {
      await api("/api/me", "DELETE");
      window.location.reload();
    } catch (err) {
      setError(errorText(err));
      setAsking(false);
    }
  }

  return (
    <Dialog title="Your profile" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <label className="block space-y-1 text-sm font-medium">Name<input name="name" required maxLength={100} defaultValue={user.name} className="field" /></label>
        <ProfileFields values={user} />
        <label className="block space-y-1 text-sm font-medium">Delivery address<input name="address" maxLength={300} defaultValue={user.address} className="field" /></label>
        {error && <p role="alert" className="text-sm font-medium text-chilli">{error}</p>}
        <div className="flex justify-between gap-3">
          <button type="button" onClick={logout} className="btn btn-quiet">Log out</button>
          <button className="btn btn-main">Save profile</button>
        </div>
        <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-4 text-sm">
          <button type="button" onClick={deleteAccount} className="font-semibold text-chilli underline underline-offset-2">
            {asking ? "Yes, delete my account, orders and chats for good" : "Delete my account"}
          </button>
          <Link href="/privacy" className="underline underline-offset-2">Privacy and terms</Link>
        </div>
      </form>
    </Dialog>
  );
}

export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [access, setAccess] = useState<{ token: string; mcp_url: string } | null>(null);
  const [status, setStatus] = useState("");
  const config = access && JSON.stringify({ mcpServers: { twiggy: { url: access.mcp_url, headers: { Authorization: `Bearer ${access.token}` } } } }, null, 2);

  async function create() {
    try {
      setAccess(await api("/api/auth/token", "POST"));
    } catch (err) {
      setStatus(errorText(err));
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(config!);
      setStatus("Copied");
    } catch {
      setStatus("Couldn't copy. Select the text instead.");
    }
  }

  return (
    <Dialog title="Use your own AI" onClose={onClose}>
      <div className="space-y-4">
        <p>Connect Claude, Cursor, or any other MCP client that can send an access token. It uses your account, so your diet and allergies apply there too.</p>
        {config ? (
          <>
            <p className="text-sm"><strong>Claude:</strong> open Plugins, click Add, then Add custom connector. Paste the <code className="font-mono">url</code> below. For the API key, paste only the part that starts with <code className="font-mono">tg_</code>.</p>
            <p className="text-sm"><strong>Cursor:</strong> paste all of this into <code className="font-mono">~/.cursor/mcp.json</code>.</p>
            <pre className="overflow-x-auto rounded-lg bg-ink p-4 font-mono text-xs leading-relaxed text-white">{config}</pre>
            <p className="text-sm text-muted">The token acts as you for 30 days, so keep it private. You won&apos;t see it again.</p>
            <button onClick={copy} className="btn btn-main">Copy config</button>
          </>
        ) : <button onClick={create} className="btn btn-main">Create access token</button>}
        <p role="status" className="text-sm font-medium">{status}</p>
      </div>
    </Dialog>
  );
}

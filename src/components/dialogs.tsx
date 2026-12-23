"use client";

import { useState } from "react";
import { api, errorText, type PublicUser } from "./api";
import { ProfileFields, readProfile } from "./profile-fields";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <dialog ref={(el) => { if (el && !el.open) el.showModal(); }} onClose={onClose}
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
            <p className="text-sm"><strong>Claude:</strong> in Settings, Connectors, add a custom connector with the <code className="font-mono">url</code> below. Under Request headers, add <code className="font-mono">Authorization</code> with the value that starts with Bearer.</p>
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

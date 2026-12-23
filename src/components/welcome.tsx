"use client";

import { useState } from "react";
import { api, errorText } from "./api";
import { ProfileFields, readProfile } from "./profile-fields";

const GUESTS = [
  { label: "Vegetarian, no peanuts", city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 },
  { label: "Jain", city: "Mumbai", diet: "jain", allergens: [], budget: 400 },
  { label: "Non-veg, no shellfish", city: "Chennai", diet: "nonveg", allergens: ["shellfish"], budget: 800 },
];

export function Welcome() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enter(path: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, "POST", body);
      window.location.reload(); // the session cookie is set; the server now renders the chat
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const login = { email: form.get("email"), password: form.get("password") };
    if (mode === "login") void enter("/api/auth/login", login);
    else void enter("/api/auth/signup", { ...login, name: form.get("name"), ...readProfile(form) });
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between gap-12 bg-leaf px-6 py-8 text-white sm:px-12 lg:py-12">
        <p className="font-display text-xl font-bold">Twiggy</p>
        <div className="max-w-xl space-y-6">
          <h1 className="font-display text-5xl leading-[1.02] font-bold tracking-tight text-balance sm:text-6xl">Say what you feel like eating.</h1>
          <p className="max-w-md text-lg text-white/85">
            Genie finds it, fills the cart and shows you the bill. Nothing is ordered until you say yes.
          </p>
        </div>
        <div className="space-y-3">
          <h2 className="font-semibold">Try it without an account</h2>
          <div className="grid gap-2 sm:grid-cols-3">
            {GUESTS.map(({ label, ...profile }) => (
              <button key={label} disabled={busy} onClick={() => enter("/api/auth/demo", profile)}
                className="flex flex-col rounded-lg border border-white/30 px-4 py-3 text-left transition-colors hover:border-marigold hover:bg-white/10 focus-visible:outline-marigold">
                <span className="font-semibold">{label}</span>
                <span className="text-sm text-white/75">{profile.city}, ₹{profile.budget} budget</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="flex items-center px-6 py-10 sm:px-12">
        <form onSubmit={submit} className="mx-auto w-full max-w-md space-y-4">
          <h2 className="font-display text-3xl font-bold">{mode === "login" ? "Log in" : "Create your account"}</h2>
          {mode === "signup" && (
            <label className="block space-y-1 text-sm font-medium">
              Name
              <input name="name" required maxLength={100} autoComplete="name" className="field" />
            </label>
          )}
          <label className="block space-y-1 text-sm font-medium">
            Email
            <input name="email" type="email" required autoComplete="email" className="field" />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            Password
            <input name="password" type="password" required minLength={mode === "signup" ? 8 : 1}
              autoComplete={mode === "login" ? "current-password" : "new-password"} className="field" />
          </label>
          {mode === "signup" && <ProfileFields />}
          {error && <p role="alert" className="text-sm font-medium text-chilli">{error}</p>}
          <button disabled={busy} className="btn btn-main w-full">{busy ? "One moment…" : mode === "login" ? "Log in" : "Create account"}</button>
          <p className="text-sm text-muted">
            {mode === "login" ? "New here? " : "Already have an account? "}
            <button type="button" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }} className="font-semibold text-leaf underline underline-offset-2">
              {mode === "login" ? "Create an account" : "Log in"}
            </button>
          </p>
        </form>
      </section>
    </main>
  );
}

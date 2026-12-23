"use client";

import { useState } from "react";
import { api, errorText } from "./api";
import { Dialog } from "./dialogs";
import { DishArt, Thali } from "./dish-art";
import { ProfileFields, readProfile } from "./profile-fields";

const GUESTS = [
  { label: "Vegetarian", detail: "No peanuts, Bengaluru", dish: "Paneer Butter Masala", profile: { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 } },
  { label: "Jain", detail: "Mumbai", dish: "Idli Sambar", profile: { city: "Mumbai", diet: "jain", allergens: [], budget: 400 } },
  { label: "Non-veg", detail: "No shellfish, Chennai", dish: "Hyderabadi Chicken Biryani", profile: { city: "Chennai", diet: "nonveg", allergens: ["shellfish"], budget: 800 } },
];
const HERO = ["Paneer Butter Masala", "Hyderabadi Chicken Biryani", "Masala Dosa", "Gulab Jamun", "Medu Vada", "Veg Hakka Noodles"];

export function Welcome() {
  const [form, setForm] = useState<"login" | "signup" | null>(null);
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
    const data = new FormData(e.currentTarget);
    const login = { email: data.get("email"), password: data.get("password") };
    if (form === "login") void enter("/api/auth/login", login);
    else void enter("/api/auth/signup", { ...login, name: data.get("name"), ...readProfile(data) });
  }

  const open = (which: "login" | "signup") => { setError(""); setForm(which); };
  return (
    <main className="flex min-h-dvh flex-col overflow-hidden bg-leaf text-white">
      <header className="flex items-center justify-between px-5 py-5 sm:px-10">
        <p className="font-display text-2xl font-bold">Twiggy</p>
        <nav className="flex gap-2 text-base font-semibold">
          <button onClick={() => open("login")} className="rounded-lg px-4 py-2 hover:bg-white/10 focus-visible:outline-marigold">Log in</button>
          <button onClick={() => open("signup")} className="hidden rounded-lg border border-white/40 px-4 py-2 hover:border-white focus-visible:outline-marigold sm:block">Create account</button>
        </nav>
      </header>

      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] items-center gap-x-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="space-y-8 px-5 pt-4 pb-10 sm:px-10">
          <h1 className="font-display text-[clamp(3rem,7.2vw,6.25rem)] leading-[0.94] font-extrabold tracking-[-0.03em] text-balance">Say it.<br />Eat it.</h1>
          <p className="max-w-md text-xl leading-relaxed text-white/85">
            Tell Genie what you feel like eating. It finds the dish, sets your thali and shows the bill. Nothing is ordered until you say yes.
          </p>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Start as a guest. How do you eat?</h2>
            <div className="grid max-w-2xl gap-2.5 sm:grid-cols-3">
              {GUESTS.map((g) => (
                <button key={g.label} disabled={busy} onClick={() => enter("/api/auth/demo", g.profile)}
                  className="group flex items-center gap-3 rounded-xl bg-paper p-2.5 text-left text-ink transition-colors hover:bg-marigold focus-visible:outline-marigold sm:flex-col sm:items-start">
                  <DishArt name={g.dish} className="size-16 transition-transform duration-300 group-hover:rotate-12 sm:size-20" />
                  <span className="sm:px-1 sm:pb-1">
                    <span className="block text-lg leading-tight font-bold">{g.label}</span>
                    <span className="text-sm">{g.detail}</span>
                  </span>
                </button>
              ))}
            </div>
            {error && !form && <p role="alert" className="font-semibold text-marigold">{error}</p>}
          </div>
        </div>
        <Thali dishes={HERO.map((name) => ({ key: name, name }))}
          className="-mb-[38%] w-[min(120vw,40rem)] justify-self-center self-end lg:mr-[-12%] lg:mb-0 lg:w-[118%] lg:max-w-[52rem] lg:self-center" />
      </div>

      {form && (
        <Dialog title={form === "login" ? "Log in" : "Create your account"} onClose={() => setForm(null)}>
          <form key={form} onSubmit={submit} className="space-y-4">
            {form === "signup" && <label className="block space-y-1 text-sm font-medium">Name<input name="name" required maxLength={100} autoComplete="name" className="field" /></label>}
            <label className="block space-y-1 text-sm font-medium">Email<input name="email" type="email" required autoComplete="email" className="field" /></label>
            <label className="block space-y-1 text-sm font-medium">
              Password
              <input name="password" type="password" required minLength={form === "signup" ? 8 : 1}
                autoComplete={form === "login" ? "current-password" : "new-password"} className="field" />
            </label>
            {form === "signup" && <ProfileFields />}
            {error && <p role="alert" className="text-sm font-medium text-chilli">{error}</p>}
            <button disabled={busy} className="btn btn-main w-full">{busy ? "One moment…" : form === "login" ? "Log in" : "Create account"}</button>
            <p className="text-sm text-muted">
              {form === "login" ? "New here? " : "Already have an account? "}
              <button type="button" onClick={() => open(form === "login" ? "signup" : "login")} className="font-semibold text-leaf underline underline-offset-2">
                {form === "login" ? "Create an account" : "Log in"}
              </button>
            </p>
          </form>
        </Dialog>
      )}
    </main>
  );
}

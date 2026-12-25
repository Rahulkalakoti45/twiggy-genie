"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MenuSample } from "@/lib/commerce/search";
import { REPO_URL } from "@/lib/site";
import { rupees } from "@/lib/money";
import { api, errorText } from "./api";
import { Dialog } from "./dialogs";
import { DishCard, DishPhoto } from "./dish-photo";
import { MicIcon, VegMark } from "./icons";
import { Bill } from "./message";
import { ProfileFields, readProfile } from "./profile-fields";
import { useVoice } from "./voice";

const GUESTS = [
  { label: "Vegetarian", detail: "No peanuts, Bengaluru", mark: "veg", profile: { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 } },
  { label: "Jain", detail: "Mumbai", mark: "veg", profile: { city: "Mumbai", diet: "jain", allergens: [], budget: 400 } },
  { label: "Non-veg", detail: "No shellfish, Chennai", mark: "nonveg", profile: { city: "Chennai", diet: "nonveg", allergens: ["shellfish"], budget: 800 } },
] as const;

// The photos answer what is typed. First match wins. This is only a picture: the real search happens in the chat.
const PHOTOS: [RegExp, [string, string, string]][] = [
  [/meeth|sweet|dessert|mithai|gulab|cake|brownie|మీఠా|स्वीट|मीठा/i, ["Gulab Jamun", "Chocolate Brownie", "Fruit Custard"]],
  [/biryani|biriyani|rice|pulao|బిర్యానీ|बिरयानी/i, ["Hyderabadi Chicken Biryani", "Veg Dum Biryani", "Lemon Rice"]],
  [/chinese|noodle|manchurian|schezwan/i, ["Veg Hakka Noodles", "Veg Manchurian", "Chilli Paneer"]],
  [/chaat|street|pani|snack|bhel|pav/i, ["Pani Puri", "Pav Bhaji", "Vada Pav"]],
  [/light|healthy|salad|halka/i, ["Quinoa Salad", "Sprouts Chaat", "Idli Sambar"]],
  [/chicken|fish|prawn|crab|non.?veg|egg/i, ["Butter Chicken", "Fish Fry", "Chettinad Chicken"]],
  [/spic|teekh|hot|mirch|paneer|north/i, ["Kadai Paneer", "Chilli Paneer", "Dal Makhani"]],
];
const START: [string, string, string] = ["Masala Dosa", "Paneer Butter Masala", "Idli Sambar"];

const EXAMPLES = ["Dinner for two, under ₹500", "Kuch meetha khana hai", "నాకు మసాలా దోశ కావాలి", "Something spicy in 30 minutes", "Masala dosa, no peanuts"];

/** Types the examples once, then rests. Stops for good as soon as the visitor uses the box. */
function useExamples(stopped: boolean) {
  const [step, setStep] = useState({ example: 0, letters: EXAMPLES[0].length });
  useEffect(() => {
    const { example, letters } = step;
    const typed = letters >= EXAMPLES[example].length;
    if (stopped || (typed && example === EXAMPLES.length - 1) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setStep(typed ? { example: example + 1, letters: 1 } : { example, letters: letters + 1 }), typed ? 2400 : 45);
    return () => clearTimeout(timer);
  }, [step, stopped]);
  return EXAMPLES[step.example].slice(0, step.letters);
}

export function Welcome({ menu }: { menu: MenuSample[] }) {
  const [form, setForm] = useState<"login" | "signup" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [craving, setCraving] = useState("");
  const [touched, setTouched] = useState(false);
  const example = useExamples(touched);
  const firstGuest = useRef<HTMLButtonElement>(null);
  const photos = PHOTOS.find(([re]) => re.test(craving))?.[1] ?? START;
  const chooseGuest = () => firstGuest.current?.focus();
  const voice = useVoice(setCraving, chooseGuest);

  async function enter(path: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, "POST", body);
      if (craving.trim()) sessionStorage.setItem("craving", craving.trim()); // the chat sends it as the first message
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

  function want(text: string) {
    setTouched(true);
    setCraving(text);
    window.scrollTo({ top: 0, behavior: "smooth" });
    firstGuest.current?.focus({ preventScroll: true });
  }

  const open = (which: "login" | "signup") => { setError(""); setForm(which); };
  return (
    <main>
      <div className="mx-auto max-w-7xl px-5 sm:px-10">
        <header className="flex items-center justify-between py-5">
          <p className="title text-3xl leading-none text-accent">twiggy</p>
          <nav className="flex items-center gap-1 font-bold sm:gap-3">
            <button onClick={() => open("login")} className="btn px-4 py-2.5 hover:bg-soft">Log in</button>
            <button onClick={() => open("signup")} className="btn btn-main py-2 max-sm:hidden">Create account</button>
          </nav>
        </header>

        <div className="grid items-center gap-8 pt-2 pb-12 lg:grid-cols-[1.1fr_1fr] lg:gap-12 lg:pt-6">
          <div className="flex flex-col gap-6">
            <h1 className="title text-5xl leading-[1.03] sm:text-6xl xl:text-7xl">Say what you’re craving. It’s on the way.</h1>
            <form onSubmit={(e) => { e.preventDefault(); chooseGuest(); }}>
              <label htmlFor="craving" className="sr-only">What do you feel like eating?</label>
              <div className="flex items-center gap-2 rounded-[1.4rem] bg-paper p-2.5 shadow-lift ring-1 ring-line focus-within:ring-2 focus-within:ring-accent">
                <input id="craving" value={craving} maxLength={300} autoComplete="off" placeholder={voice.listening ? "Listening…" : example}
                  onFocus={() => setTouched(true)} onChange={(e) => setCraving(e.target.value)}
                  className="min-w-0 flex-1 px-4 py-3 text-lg outline-none placeholder:text-muted sm:text-xl" />
                {voice.supported && (
                  <button type="button" onClick={() => { setTouched(true); if (voice.listening) voice.stop(); else voice.listen("en-IN"); }} aria-pressed={voice.listening}
                    aria-label={voice.listening ? "Stop listening" : "Say what you want"} className={`btn btn-main size-14 shrink-0 p-0 ${voice.listening ? "listening" : ""}`}><MicIcon /></button>
                )}
              </div>
              {voice.problem && <p role="alert" className="mt-2 font-semibold text-chilli">{voice.problem}</p>}
            </form>
            <div>
              <h2 className="mb-3 text-lg font-bold">How do you eat? Tap to start.</h2>
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {GUESTS.map((g, i) => (
                  <button key={g.label} ref={i ? undefined : firstGuest} disabled={busy} onClick={() => enter("/api/auth/demo", g.profile)}
                    className="flex flex-col rounded-2xl bg-soft p-3 text-left leading-tight transition-colors hover:bg-tint focus-visible:bg-tint sm:p-4">
                    <span className="flex gap-2 text-[0.95rem] font-bold sm:text-lg"><span className="max-sm:hidden"><VegMark type={g.mark} /></span>{g.label}</span>
                    <span className="mt-1 block text-sm text-muted">{g.detail}</span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-sm text-muted">No account, no real payment. English, हिंदी or తెలుగు.</p>
              {error && !form && <p role="alert" className="mt-2 font-semibold text-chilli">{error}</p>}
            </div>
          </div>

          <div aria-hidden className="grid h-52 grid-cols-[1.25fr_1fr] grid-rows-2 gap-3 max-lg:order-first sm:h-96 sm:gap-4 lg:h-[30rem]">
            {photos.map((name, i) => (
              <div key={name} className={`min-h-0 overflow-hidden rounded-3xl ${i ? "" : "row-span-2"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photos === START && !i ? <img src="/dishes/hero-dosa.webp" alt="" className="size-full scale-120 object-cover" /> : <DishPhoto name={name} large eager className="size-full" />}
              </div>
            ))}
          </div>
        </div>

        <section aria-label="On the menu" className="pb-20">
          <h2 className="title mb-5 text-2xl sm:text-3xl">On the menu in Bengaluru today</h2>
          <ul className="-mx-5 flex snap-x scroll-px-5 gap-4 overflow-x-auto px-5 pb-3 sm:-mx-10 sm:scroll-px-10 sm:gap-5 sm:px-10">
            {menu.map((d) => (
              <li key={d.name} className="w-44 shrink-0 snap-start sm:w-56">
                <button onClick={() => want(d.name)} className="pick w-full">
                  <DishCard name={d.name}><span className="block text-sm font-semibold text-muted tabular-nums">from {rupees(d.price)}, {d.eta_minutes} min</span></DishCard>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="bg-soft">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-10 lg:grid-cols-2 lg:py-24">
          <div className="space-y-5">
            <h2 className="title text-4xl leading-[1.05] sm:text-6xl">Order together. Safe for everyone.</h2>
            <p className="max-w-lg text-xl leading-relaxed">Send your friends a link. They say what they can’t eat and pick their dish, without an account. From then on, only food that is safe for all of you can be ordered.</p>
            <p className="max-w-lg text-xl leading-relaxed">You say yes to the bill. Everybody sees their own share.</p>
          </div>
          <SampleGroup />
        </div>
      </section>

      <section>
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-10 lg:grid-cols-2 lg:py-24">
          <SampleOrder />
          <div className="space-y-5 max-lg:order-first">
            <h2 className="title text-4xl leading-[1.05] sm:text-6xl">Or order from your own AI</h2>
            <p className="max-w-lg text-xl leading-relaxed">
              Twiggy is also an MCP server, the open standard that lets AI assistants use other services. Connect Claude or Cursor, and it can search, fill your cart and show the bill with the same account, diet and allergies.
            </p>
            <p className="max-w-lg text-xl leading-relaxed">Start as a guest, then choose “Use your own AI” to get your key.</p>
          </div>
        </div>
      </section>

      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-10 lg:py-24">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <h2 className="title max-w-3xl text-4xl leading-[1.05] sm:text-6xl">The AI suggests. The rules are code.</h2>
            <Link href="/break-it" className="btn btn-main px-6 py-4 hover:bg-white hover:text-ink">Try to break it</Link>
          </div>
          <ul className="mt-12 grid gap-x-6 gap-y-10 md:grid-cols-3">
            {[
              ["Paneer Butter Masala", "Nothing is ordered without your yes", "Genie’s AI has no tool for placing orders. Code does it, after you say yes to the final bill."],
              ["Peanut Chikki", "Your allergies are checked every time", "In the search, in the cart, and again before the order. Say a new one in the chat and it counts at once."],
              ["Veg Thali", "Big orders are asked twice", "Above ₹2,000 you confirm the bill, then the amount. If the cart changes, the old yes no longer works."],
            ].map(([dish, title, text]) => (
              <li key={title}>
                <DishPhoto name={dish} large className="mb-5 h-56 w-full rounded-3xl" />
                <h3 className="title text-2xl leading-tight">{title}</h3>
                <p className="mt-2 text-lg leading-relaxed text-white/80">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-5 py-14 sm:px-10">
        <p className="title text-4xl">Hungry?</p>
        <div className="flex flex-wrap items-center gap-6 font-semibold">
          <Link href="/privacy" className="underline underline-offset-4">Privacy and terms</Link>
          <a href={REPO_URL} className="underline underline-offset-4">Read the code</a>
          <button onClick={() => { window.scrollTo({ top: 0 }); document.getElementById("craving")?.focus({ preventScroll: true }); }} className="btn btn-main px-6 py-3.5">Start ordering</button>
        </div>
      </footer>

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
            {form === "signup" && <p className="text-sm text-muted">This is a demo. See <Link href="/privacy" className="underline underline-offset-2">what we save</Link>.</p>}
            <p className="text-sm text-muted">
              {form === "login" ? "New here? " : "Already have an account? "}
              <button type="button" onClick={() => open(form === "login" ? "signup" : "login")} className="font-bold text-ink underline underline-offset-2">
                {form === "login" ? "Create an account" : "Log in"}
              </button>
            </p>
          </form>
        </Dialog>
      )}
    </main>
  );
}

const FRIENDS = [
  { name: "Asha", eats: "Vegetarian", dish: "Masala Dosa", share: 272 },
  { name: "Bala", eats: "No peanut", dish: "Medu Vada", share: 286 },
  { name: "Chitra", eats: "Jain", dish: "Idli Sambar", share: 343 },
];

/** A group order: what each friend can't eat, their dish, and their share. */
function SampleGroup() {
  return (
    <figure className="mx-auto w-full max-w-xl">
      <ul className="grid grid-cols-3 gap-3 sm:gap-4">
        {FRIENDS.map((f) => (
          <li key={f.name} className="overflow-hidden rounded-3xl bg-paper shadow-lift">
            <DishPhoto name={f.dish} large className="h-36 w-full sm:h-48" />
            <div className="p-3.5 sm:p-5">
              <p className="text-lg leading-none font-bold sm:text-xl">{f.name}</p>
              <p className="mt-1.5 text-sm text-muted">{f.eats}</p>
              <p className="title mt-3 text-xl tabular-nums sm:text-2xl">₹{f.share}</p>
            </div>
          </li>
        ))}
      </ul>
      <figcaption className="mt-5 text-center text-sm text-muted">An example group with its shares of one bill</figcaption>
    </figure>
  );
}

/** What an order looks like from another assistant: the question, the tools it uses, the bill, and the wait for a yes. */
function SampleOrder() {
  return (
    <figure className="mx-auto w-full max-w-xl">
      <div className="space-y-4 rounded-3xl bg-soft p-5 sm:p-7">
        <p className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-ink px-5 py-3 font-semibold text-white">Order me a dosa on Twiggy</p>
        <ul className="flex flex-wrap gap-2 font-mono text-xs">
          {["search_restaurants", "add_to_cart", "preview_order"].map((t) => <li key={t} className="rounded-lg bg-paper px-2.5 py-1.5">{t}</li>)}
        </ul>
        <Bill bill={{ restaurant: { name: "Sweet Corner 85" }, eta_minutes: 23, address: "MG Road, Bengaluru", total: 272, items: [{ dish_id: "sample", name: "Masala Dosa", quantity: 1, line_total: 272 }] }} />
        <p className="text-lg font-semibold">Shall I place this order?</p>
      </div>
      <figcaption className="mt-4 text-center text-sm text-muted">An example conversation in an assistant connected to Twiggy</figcaption>
    </figure>
  );
}

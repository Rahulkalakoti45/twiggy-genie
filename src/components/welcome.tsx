"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { REPO_URL } from "@/lib/site";
import { api, errorText } from "./api";
import { Dialog } from "./dialogs";
import { DishArt, Thali, tintOf } from "./dish-art";
import { Bill } from "./message";
import { ProfileFields, readProfile } from "./profile-fields";

const GUESTS = [
  { label: "Vegetarian", detail: "No peanuts, Bengaluru", dish: "Paneer Butter Masala", profile: { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 } },
  { label: "Jain", detail: "Mumbai", dish: "Idli Sambar", profile: { city: "Mumbai", diet: "jain", allergens: [], budget: 400 } },
  { label: "Non-veg", detail: "No shellfish, Chennai", dish: "Hyderabadi Chicken Biryani", profile: { city: "Chennai", diet: "nonveg", allergens: ["shellfish"], budget: 800 } },
];

// The plate answers what is typed. First match wins. This is only a picture: the real search happens in the chat.
const PLATES: [RegExp, string[]][] = [
  [/meeth|sweet|dessert|mithai|gulab|cake|brownie/i, ["Gulab Jamun", "Rasmalai", "Chocolate Brownie", "Fruit Custard", "Peanut Chikki"]],
  [/biryani|rice|pulao/i, ["Hyderabadi Chicken Biryani", "Jeera Rice", "Veg Dum Biryani", "Egg Biryani", "Lemon Rice"]],
  [/south|dosa|idli|vada|breakfast|nashta|upma/i, ["Masala Dosa", "Idli Sambar", "Medu Vada", "Rava Upma", "Lemon Rice"]],
  [/chinese|noodle|manchurian|schezwan/i, ["Veg Hakka Noodles", "Veg Manchurian", "Chilli Paneer", "Schezwan Fried Rice"]],
  [/chaat|street|pani|snack|bhel|pav/i, ["Pani Puri", "Bhel Puri", "Vada Pav", "Pav Bhaji", "Chicken Kathi Roll"]],
  [/light|healthy|salad|halka/i, ["Quinoa Salad", "Paneer Tikka Salad", "Idli Sambar", "Fruit Custard"]],
  [/chicken|fish|prawn|non.?veg|egg/i, ["Butter Chicken", "Fish Fry", "Chettinad Chicken", "Prawn Curry", "Egg Fried Rice"]],
  [/spic|teekh|hot|mirch/i, ["Chilli Paneer", "Schezwan Fried Rice", "Chettinad Chicken", "Veg Manchurian", "Kadai Paneer"]],
];
const FULL = ["Paneer Butter Masala", "Hyderabadi Chicken Biryani", "Masala Dosa", "Gulab Jamun", "Medu Vada", "Veg Hakka Noodles"];
const plateFor = (text: string) => PLATES.find(([re]) => re.test(text))?.[1] ?? FULL;

const EXAMPLES = ["Dinner for two, under ₹500", "Kuch meetha khana hai", "South Indian breakfast", "Something spicy in 30 minutes", "Tell me what you feel like eating"];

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

export function Welcome() {
  const [form, setForm] = useState<"login" | "signup" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [craving, setCraving] = useState("");
  const [touched, setTouched] = useState(false);
  const example = useExamples(touched);
  const firstGuest = useRef<HTMLButtonElement>(null);
  const dishes = plateFor(craving || example);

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

  const open = (which: "login" | "signup") => { setError(""); setForm(which); };
  return (
    <main>
      <div className="relative flex min-h-dvh flex-col overflow-hidden bg-wine text-white">
        <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-10">
          <p className="font-display text-4xl leading-none font-extrabold translate-y-[0.08em]">Twiggy</p>
          <nav className="flex gap-2 text-base font-semibold">
            <button onClick={() => open("login")} className="btn py-2 hover:bg-white/15">Log in</button>
            <button onClick={() => open("signup")} className="btn btn-sun hidden py-2 sm:inline-flex">Create account</button>
          </nav>
        </header>

        <Thali dishes={dishes.map((name) => ({ key: name, name }))}
          className="absolute! top-14 -right-[22%] w-[78vw] sm:top-8 sm:-right-[8%] sm:w-[54vw] lg:top-1/2 lg:-right-[7%] lg:w-[min(56vw,96dvh)] lg:-translate-y-1/2" />

        <div className="relative z-10 flex flex-1 flex-col justify-end gap-6 px-5 pt-44 pb-6 sm:gap-7 sm:px-10 sm:pb-8 lg:max-w-[47vw] lg:justify-center lg:py-6 lg:pr-0">
          <h1 className="font-display text-7xl leading-[0.88] font-bold tracking-[-0.03em] sm:text-8xl lg:text-[min(9.5vw,9rem)]">Say it.<br />Eat it.</h1>
          <form className="max-w-xl" onSubmit={(e) => { e.preventDefault(); firstGuest.current?.focus(); }}>
            <label htmlFor="craving" className="mb-2 block text-lg font-semibold">What do you feel like eating?</label>
            <input id="craving" value={craving} maxLength={300} autoComplete="off" placeholder={example}
              onFocus={() => setTouched(true)} onChange={(e) => setCraving(e.target.value)}
              className="field rounded-2xl border-0 px-5 py-5 text-xl" />
          </form>
          <div className="max-w-xl">
            <h2 className="mb-2 text-lg font-semibold">And how do you eat?</h2>
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {GUESTS.map((g, i) => (
                <button key={g.label} ref={i ? undefined : firstGuest} disabled={busy} onClick={() => enter("/api/auth/demo", g.profile)} style={tintOf(g.dish)}
                  className="tile group relative flex min-h-38 flex-col items-start p-3 text-left leading-tight sm:min-h-48 sm:p-4">
                  <span className="block font-display text-lg leading-none font-bold sm:text-[1.35rem]">{g.label}</span>
                  <span className="mt-1 block text-sm">{g.detail}</span>
                  <DishArt name={g.dish} className="absolute -right-5 -bottom-6 size-24 transition-transform duration-500 group-hover:rotate-45 sm:size-30" />
                </button>
              ))}
            </div>
            <p className="mt-3 text-white/85">Starts as a guest. No account, no real payment.</p>
            {error && !form && <p role="alert" className="mt-2 w-fit rounded-lg bg-white px-3 py-2 font-semibold text-chilli">{error}</p>}
          </div>
        </div>
      </div>

      <section>
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-10 lg:grid-cols-2 lg:py-28">
          <div className="space-y-6">
            <h2 className="font-display text-5xl leading-[0.95] font-bold tracking-[-0.02em] text-balance sm:text-7xl">One plate for everyone</h2>
            <p className="max-w-lg text-xl leading-relaxed">Send your friends a link. They say what they can’t eat and pick their dish, without an account. From then on, only food that is safe for all of you can be ordered.</p>
            <p className="max-w-lg text-xl leading-relaxed">You say yes to the bill. Everybody sees their own share.</p>
          </div>
          <SampleGroup />
        </div>
      </section>

      <section className="bg-haldi">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-10 lg:grid-cols-2 lg:py-28">
          <SampleOrder />
          <div className="space-y-6 max-lg:order-first">
            <h2 className="font-display text-5xl leading-[0.95] font-bold tracking-[-0.02em] text-balance sm:text-7xl">Order from your own AI too</h2>
            <p className="max-w-lg text-xl leading-relaxed">
              Twiggy is also an MCP server, the open standard that lets AI assistants use other services. Connect one, and it can search, fill your cart and show the bill with the same account, diet and allergies.
            </p>
            <p className="max-w-lg text-xl leading-relaxed">Start as a guest, then choose “Use your own AI” to get your key.</p>
          </div>
        </div>
      </section>

      <section>
        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-10 lg:py-28">
          <h2 className="max-w-4xl font-display text-5xl leading-[0.95] font-bold tracking-[-0.02em] text-balance sm:text-7xl">The AI suggests. The rules are code.</h2>
          <dl className="mt-12 grid gap-4 md:grid-cols-3">
            {[
              ["Masala Dosa", "Nothing is ordered without your yes", "Genie’s AI has no tool for placing orders. Code does it, after you say yes to the final bill."],
              ["Peanut Chikki", "Your allergies are checked every time", "In the search, in the cart, and again before the order. Say a new one in the chat and it counts at once."],
              ["Paneer Butter Masala", "Big orders are asked twice", "Above ₹2,000 you confirm the bill, then the amount. If the cart changes, the old yes no longer works."],
            ].map(([dish, title, text]) => (
              <div key={title} style={tintOf(dish)} className="relative overflow-hidden rounded-3xl p-7 pb-52 lg:pb-60">
                <dt className="font-display text-3xl leading-none font-bold text-balance lg:text-4xl">{title}</dt>
                <dd className="mt-3 text-lg leading-relaxed">{text}</dd>
                <DishArt name={dish} className="absolute -right-10 -bottom-16 size-64 lg:size-72" />
              </div>
            ))}
          </dl>
          <Link href="/break-it" className="btn btn-main mt-8 px-6 py-3.5 text-lg">Try to break it yourself</Link>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-6 bg-wine px-5 py-16 text-white sm:px-10">
        <p className="font-display text-6xl leading-none font-bold">Hungry?</p>
        <div className="flex flex-wrap items-center gap-5">
          <Link href="/privacy" className="font-semibold underline underline-offset-4">Privacy and terms</Link>
          <a href={REPO_URL} className="font-semibold underline underline-offset-4">Read the code</a>
          <button onClick={() => { window.scrollTo({ top: 0 }); document.getElementById("craving")?.focus({ preventScroll: true }); }} className="btn btn-sun px-6 py-3.5 text-lg">Start ordering</button>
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
              <button type="button" onClick={() => open(form === "login" ? "signup" : "login")} className="font-semibold text-accent underline underline-offset-2">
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
  { name: "Asha", eats: "Vegetarian", dish: "Masala Dosa", share: 184 },
  { name: "Bala", eats: "No peanut", dish: "Medu Vada", share: 143 },
  { name: "Chitra", eats: "Jain", dish: "Idli Sambar", share: 171 },
];

/** A group order: what each friend can't eat, one plate, and three shares. */
function SampleGroup() {
  return (
    <figure className="mx-auto w-full max-w-xl">
      <Thali dishes={FRIENDS.map((f) => ({ key: f.dish, name: f.dish }))} className="mx-auto w-4/5" />
      <ul className="slip relative -mt-16 grid grid-cols-3 rounded-2xl bg-card sm:-mt-20">
        {FRIENDS.map((f, i) => (
          <li key={f.name} className={`p-4 sm:p-5 ${i ? "border-l border-line" : ""}`}>
            <p className="font-display text-xl leading-none font-bold sm:text-2xl">{f.name}</p>
            <p className="mt-1 text-sm text-muted">{f.eats}</p>
            <p className="mt-3 text-lg font-bold tabular-nums">₹{f.share}</p>
          </li>
        ))}
      </ul>
      <figcaption className="mt-4 text-center text-muted">An example group</figcaption>
    </figure>
  );
}

/** What an order looks like from another assistant: the question, the tools it uses, the bill, and the wait for a yes. */
function SampleOrder() {
  return (
    <figure className="mx-auto w-full max-w-lg">
      <div className="space-y-4 rounded-3xl bg-paper p-5 shadow-[0_30px_60px_-20px_rgb(38_9_15/0.45)] sm:p-7">
        <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-wine px-4 py-2.5 text-white">Order me a dosa on Twiggy</p>
        <ul className="space-y-1.5 font-mono text-sm text-muted">
          {["search_restaurants", "add_to_cart", "preview_order"].map((t) => <li key={t} className="flex items-center gap-2.5"><span className="size-2 rounded-full bg-accent" />{t}</li>)}
        </ul>
        <Bill bill={{ restaurant: { name: "Sweet Corner 85" }, eta_minutes: 20, address: "MG Road, Bengaluru", total: 272, items: [{ dish_id: "sample", name: "Mysore Masala Dosa", quantity: 1, line_total: 272 }] }} />
        <p>Shall I place this order?</p>
      </div>
      <figcaption className="mt-3 text-center">An example conversation in an assistant connected to Twiggy</figcaption>
    </figure>
  );
}

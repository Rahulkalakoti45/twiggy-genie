import type { Metadata } from "next";
import Link from "next/link";
import { REPO_URL } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy and terms · Twiggy Genie", description: "What Twiggy saves, who sees it, and how to delete it." };

const SECTIONS: [string, string[]][] = [
  ["This is a demo", [
    "Twiggy Genie was built for a competition. The restaurants and dishes are made up, no food is delivered, and no money is taken.",
    "The allergy information is made up too. Don’t use it to decide what is safe to eat in real life.",
  ]],
  ["What we save", [
    "With an account: your email, name, diet, allergies, city, delivery address and usual budget. Your password is saved only as a hash, which can’t be turned back into the password. Please use a password you use nowhere else, and you don’t have to give a real address.",
    "As a guest: only the diet, allergies, city and budget of the guest you picked.",
    "For both: your cart, orders and chats, so they are still there when you come back.",
    "In a group order: the name, diet and allergies each friend types, and the dishes they picked. They are deleted with the host’s account.",
  ]],
  ["Who sees it", [
    "Your chat messages, diet, allergies, city, budget, cart and past orders go to an AI company, Google or Groq, to write the replies. We don’t add your name, email or address. Google’s free service may use what it receives to improve its products, so don’t type anything private in the chat.",
    "The site runs on Vercel and the database on Neon. If you connect your own AI, it can see your profile, cart and orders. We don’t sell data, and there are no ads and no analytics.",
    "Everybody with a group link sees the names, diets, allergies and dishes of that group, but not the address. The AI company gets only the combined diet and allergies, never the friends’ names. Your own AI, if you connect one, can see them.",
  ]],
  ["Photos", ["The food photos come from Unsplash. They show the kind of dish, not a real plate from these made-up restaurants."]],
  ["Speaking to Genie", ["If you use the microphone, your browser turns your voice into text. Chrome and Safari may send the sound to Google or Apple for that. We only get the text."]],
  ["Cookies", ["One cookie keeps you logged in for 30 days. In a group order, another one remembers for two days which friend you are. There are no tracking cookies, so there is no cookie banner."]],
  ["Delete your data", ["Click your diet at the top of the chat, then “Delete my account”. It removes your profile, cart, orders and chats from our database at once and can’t be undone. It works for guests too."]],
];

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 sm:py-16">
      <Link href="/" className="title text-3xl text-accent">twiggy</Link>
      <h1 className="title mt-10 text-4xl leading-tight sm:text-6xl">Privacy and terms</h1>
      {SECTIONS.map(([title, paragraphs]) => (
        <section key={title} className="mt-10 space-y-3 text-lg leading-relaxed">
          <h2 className="title text-2xl">{title}</h2>
          {paragraphs.map((p) => <p key={p}>{p}</p>)}
        </section>
      ))}
      <p className="mt-10 text-lg">Questions? <a href={`${REPO_URL}/issues`} className="font-semibold underline underline-offset-2">Ask on GitHub</a>. Issues there are public.</p>
      <p className="mt-3 text-muted">Last changed on 25 December 2026</p>
    </main>
  );
}

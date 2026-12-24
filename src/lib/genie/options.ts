// The model is told to ask with ask_user, which shows buttons, but small models often just write
// the question. Then code finds the choices the sentence itself names and adds the buttons.
import type { ToolOutput } from "./tools";

const MAX_OPTIONS = 4;
const amountsIn = (text: string) => [...text.matchAll(/₹\s?(\d[\d,]*)/g)].map((m) => Number(m[1].replace(/,/g, "")));

/** Does this reply talk about a price above what the user said they'd pay? */
export const mentionsMoreThan = (text: string, limit: number) => amountsIn(text).some((n) => n > limit);

/** "I've added the dosa": small models sometimes say this without doing it, so agent.ts checks the cart. */
export const claimsAdded = (text: string) => /\bI(['’]ve| have)? (just )?added\b/i.test(text);

/**
 * Buttons for a question written as plain text, or null if it isn't a question.
 * `known` = names that are real: cuisines on offer, plus dishes and restaurants the tools returned.
 */
export function optionsFor(text: string, known: string[], limit: number | null): string[] | null {
  if (!/\?\s*$/.test(text)) return null;
  if (limit !== null && mentionsMoreThan(text, limit)) return ["Yes, go ahead", `No, stay under ₹${limit}`];
  return namedIn(text, known);
}

/** The model's own buttons, unless they are about something else than its question ("Schezwan Fried Rice?" [South Indian]). */
export function matchingOptions(question: string, options: string[], known: string[]): string[] {
  const q = question.toLowerCase();
  if (options.some((o) => q.includes(withoutSize(o).toLowerCase()))) return options;
  const named = namedIn(question, known);
  return named.length ? named : options;
}

const withoutSize = (name: string) => name.replace(/ \([^)]*\)$/, "");

/** Which of these real names the text mentions, in the order it mentions them. */
export function namedIn(text: string, known: string[]): string[] {
  const t = text.toLowerCase();
  const named = [...new Set(known)].filter((n) => t.includes(n.toLowerCase()));
  return named
    .filter((n) => !named.some((other) => other !== n && other.includes(n))) // "Masala Dosa" inside "Mysore Masala Dosa"
    .sort((a, b) => t.indexOf(a.toLowerCase()) - t.indexOf(b.toLowerCase()))
    .slice(0, MAX_OPTIONS);
}

/** Restaurant and dish names in tool results, without sizes: "Masala Dosa (Large)" → "Masala Dosa". */
export function namesIn(outputs: ToolOutput[]): string[] {
  type Named = { name: string };
  return outputs.flatMap((o) => {
    const shops = (Array.isArray(o.restaurants) ? o.restaurants : []) as (Named & { top_dishes?: Named[] })[];
    const menu = (Array.isArray(o.dishes) ? o.dishes : []) as (Named & { allowed_for_you?: boolean })[];
    // Search hints name dishes and similar restaurants with their ids: "Spice Kitchen 79 (R079)".
    const hinted = typeof o.hint === "string" ? [...o.hint.matchAll(/(?:^|[,:] )([^,:]+?) \((?:D\d{4}|R\d{3})\b(?!, closed)/g)].map((m) => m[1]) : [];
    return [...shops.flatMap((r) => [r.name, ...(r.top_dishes ?? []).map((d) => d.name)]), ...menu.filter((d) => d.allowed_for_you).map((d) => d.name), ...hinted].map(withoutSize);
  });
}

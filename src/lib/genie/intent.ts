// Small, deterministic readings of what the user typed. These decide the moments that
// matter (placing an order, asking a question, price limits), so they are plain code
// with unit tests, not something we hope the LLM gets right. English + Hinglish.

const words = (text: string) =>
  text.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

const has = (text: string, re: RegExp) => re.test(words(text).join(" "));

// ---------- "yes" ----------

const STRONG_YES = new Set(
  "yes y yeah yep yup sure ok okay confirm confirmed proceed haan han haa ha bilkul pakka".split(" "),
);
const YES_FILLER = new Set(
  "please pls go ahead place it the this my order karo kar do de dijiye ji theek thik hai that thats looks good fine correct right now book thanks thank you".split(" "),
);

/**
 * True only when the WHOLE message is an approval. "yes" and "haan ji, order karo" pass;
 * "yes but make it two" doesn't, because "but make two" are not approval words. When in
 * doubt this returns false, and the cost is one more question rather than a wrong order.
 */
export function isYes(text: string): boolean {
  if (/^\s*(👍|✅|👌)+\s*$/u.test(text)) return true;
  const w = words(text);
  if (!w.length || w.length > 8) return false;
  if (!w.every((x) => STRONG_YES.has(x) || YES_FILLER.has(x))) return false;
  return w.some((x) => STRONG_YES.has(x)) || /^(go ahead|(please |pls )?(place|book) (it|the order|this order|my order)|(order )?kar do)/.test(w.join(" "));
}

// ---------- ask or act ----------

const GENERIC = new Set(
  ("i im me my we us a an the some something anything whatever food meal eat eating order get want need would like to for please pls can could you " +
    "nice good great tasty yummy delicious best hungry starving feeling am is there suggest recommend surprise hi hello hey genie and today now " +
    "kuch khana khane ko mangwao manga mangao do de chahiye accha acha achha sa bhook lagi hai mujhe bhai yaar order karo kar").split(" "),
);

/** Nothing concrete to search on: no dish, cuisine, restaurant, price, time or taste. */
export function isVague(text: string): boolean {
  return words(text).every((w) => GENERIC.has(w));
}

/** "make it two", "same again": only means something if there is something to refer to. */
export function isBareReference(text: string): boolean {
  return has(text, /^(please )?(make (it|that|this)|double (it|that)|one more( of (it|that|those))?|same( again)?|do kar do|ek aur|add (one|two|another) more)\b/);
}

// ---------- limits the user stated ----------

const AMOUNT = String.raw`(?:rs\.?|₹|inr)?\s*(\d[\d,]*)(?!\d)`;
const NOT_MONEY = String.raw`(?!\s*(?:min|mins|minute|minutes|km|kms|hour|hours|hr|hrs|cal|kcal|calories|star|stars|people|persons)\b)`;
const PER_ITEM = /^\s*(?:rs|rupees|₹)?\s*(?:each|per\b|a (?:person|head|plate|piece)|apiece)/;
const CAP_BEFORE = new RegExp(String.raw`(?:under|below|within|less than|max(?:imum)?|up ?to|not more than|no more than|budget(?: is| of)?)\s*${AMOUNT}${NOT_MONEY}`, "i");
const CAP_AFTER = new RegExp(String.raw`${AMOUNT}\s*(?:rs|rupees|₹)?\s*(?:ke andar|se kam|ke neeche|tak|max|or less)`, "i");
const LIFTED = /\b(no budget|no limit|budget (is )?no(t an)? (issue|problem)|go over|over (the )?budget is (fine|ok|okay)|bit (more|over) is (fine|ok|okay))\b/i;

/**
 * The total the user said not to exceed ("under 300", "300 ke andar"), or null.
 * undefined = this message says nothing about a limit.
 */
export function statedLimit(text: string): number | null | undefined {
  if (LIFTED.test(text)) return null;
  const m = text.match(CAP_BEFORE) ?? text.match(CAP_AFTER);
  if (!m) return undefined;
  if (PER_ITEM.test(text.slice(m.index! + m[0].length).toLowerCase())) return undefined; // "under 200 each" isn't a total
  const n = Number(m[1].replace(/,/g, ""));
  return n > 0 ? n : undefined;
}

/** Only a message that talks about cancelling unlocks the cancel_order tool. */
export const wantsCancel = (text: string) => has(text, /\b(cancel\w*|radd|call off|dont want (the|my) order)\b/);

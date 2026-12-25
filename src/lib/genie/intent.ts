// Small, deterministic readings of what the user typed. These decide the moments that
// matter (placing an order, asking a question, price limits), so they are plain code
// with unit tests, not something we hope the LLM gets right. English, Hindi and Telugu, in their own script or in English letters.

import { ALLERGEN_ALIASES, ALLERGENS, type Diet } from "../validation";

/** Hindi and Telugu script → the word in English letters that the rules below know. Only words that decide something. */
const IN_LATIN: Record<string, string> = Object.fromEntries(String.raw`
  हाँ haan|हां haan|हा haan|जी ji|ठीक theek|है hai|हैं hain|बिल्कुल bilkul|बिलकुल bilkul|पक्का pakka|ओके ok|यस yes|कर kar|करो karo|दो do|दे de|दीजिए dijiye|ऑर्डर order|आर्डर order
  मूंगफली peanut|मूँगफली peanut|पीनट peanut|मेवे nuts|मेवा nuts|नट्स nuts|काजू nuts|बादाम nuts|दूध milk|डेयरी dairy|अंडा egg|अंडे egg|अण्डा egg|सोया soy|ग्लूटेन gluten|गेहूं wheat|गेहूँ wheat|झींगा prawn|झींगे prawn|केकड़ा crab
  एलर्जी allergy|एलर्जिक allergic|से se|नहीं nahi|मत mat|बिना bina|और and|या or|जैन jain|शाकाहारी vegetarian|वेजिटेरियन vegetarian|मैं main|हम hum|हूँ hoon|हूं hoon
  के ke|अंदर andar|नीचे neeche|कम kam|तक tak|रुपये rupees|रुपए rupees|रद्द radd|कैंसिल cancel|रहने rehne|मेरा mera|यूज़ुअल usual|यूजुअल usual|वही wahi|फिर phir|दोबारा dobara
  कुछ kuch|खाना khana|खाने khane|चाहिए chahiye|मुझे mujhe|भूख bhook|लगी lagi|अच्छा accha|मंगाओ mangao|भाई bhai|बिल bill|दिखाओ show
  అవును avunu|సరే sare|ఓకే ok|పెట్టండి pettandi|పెట్టు pettu|చేయండి cheyandi|చెయ్యండి cheyandi|ఆర్డర్ order|కావాలి kavali|వద్దు vaddu|లేకుండా lekunda|పడదు padadu|నాకు naaku|మాకు maaku|నేను nenu
  వేరుశెనగ peanut|వేరుశనగ peanut|పల్లీ peanut|పల్లీలు peanut|జీడిపప్పు nuts|బాదం nuts|పాలు milk|గుడ్డు egg|గుడ్లు egg|కోడిగుడ్డు egg|రొయ్యలు prawn|రొయ్య prawn|పీత crab|గోధుమ wheat|సోయా soy|గ్లూటెన్ gluten
  అలర్జీ allergy|ఎలర్జీ allergy|శాకాహారి vegetarian|శాఖాహారి vegetarian|వెజిటేరియన్ vegetarian|జైన్ jain|లోపు lopu|తక్కువ takkuva|క్యాన్సిల్ cancel|బిల్లు bill|ఏదైనా edaina|తినడానికి tinadaniki|ఆకలి aakali`.normalize("NFC")
  .split(/[|\n]/).map((pair) => pair.trim().split(" ")).filter((pair) => pair.length === 2));

/** "मुझे मूंगफली से एलर्जी है" → "mujhe peanut se allergy hai", so every rule works in both scripts. */
const latin = (text: string) =>
  text.normalize("NFC").replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/[\p{Script=Devanagari}\p{Script=Telugu}\p{M}]+/gu, (w) => IN_LATIN[w] ?? w);

const words = (text: string) =>
  latin(text).toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

const has = (text: string, re: RegExp) => re.test(words(text).join(" "));

// ---------- "yes" ----------

const STRONG_YES = new Set(
  "yes yess y s es yeah yep yup sure ok okay done confirm confirmed proceed haan han haa ha bilkul pakka avunu avnu sare sarey".split(" "), // speech recognition writes a short "yes" as "S",
);
const YES_FILLER = new Set(
  "please pls go ahead place it the this my order karo kar do de dijiye ji theek thik hai that thats looks good fine correct right now book thanks thank you pettandi pettu cheyandi cheyyandi chey andi".split(" "),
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
  return w.some((x) => STRONG_YES.has(x)) || /^(go ahead|(please |pls )?(place|book|order) (it|this|the order|this order|my order)|order now$|(theek hai )?(order )?kar do|(order )?(pettandi|pettu|cheyandi|cheyyandi))/.test(w.join(" "));
}

const NO = new Set("no nope nah not now cancel it that this the order my please pls stop dont leave nahi nahin mat rehne do vaddu vaddhu ledu radd karo kar".split(" "));
/** "No", "cancel it", "nahi", "vaddu": the WHOLE message turns down what was just proposed. */
export function isNo(text: string): boolean {
  const w = words(text);
  return w.length > 0 && w.length <= 6 && w.every((x) => NO.has(x)) && has(text, /\b(no|nope|nah|cancel|stop|dont|leave|nahi|nahin|mat|rehne|vaddu|vaddhu|radd|not)\b/);
}

/** "Order it", "place the order", "order pettandi": an approval that names the order, unlike a bare "yes". */
export const saysOrder = (text: string) => isYes(text) && has(text, /\b(order|place|book|pettandi|cheyandi|kar do)\b/);

// ---------- ask or act ----------

const GENERIC = new Set(
  ("i im me my we us a an the some something anything whatever food meal eat eating order get want need would like to for please pls can could you " +
    "nice good great tasty yummy delicious best hungry starving feeling am is there suggest recommend surprise hi hello hey genie and today now " +
    "kuch khana khane ko mangwao manga mangao do de chahiye accha acha achha sa bhook lagi hai mujhe bhai yaar order karo kar " +
    "naaku maaku nenu kavali edaina tinadaniki aakali pettandi cheyandi andi").split(" "),
);

/** Nothing concrete to search on: no dish, cuisine, restaurant, price, time or taste. */
export function isVague(text: string): boolean {
  return words(text).every((w) => GENERIC.has(w));
}

/** "make it two", "same again": only means something if there is something to refer to. */
export function isBareReference(text: string): boolean {
  return has(text, /^(please )?(make (it|that|this)|double (it|that)|one more( of (it|that|those))?|same( again)?|do kar do|ek aur|add (one|two|another) more)\b/);
}

const POLITE = String.raw`(?:(?:please|pls|hi|hey|genie|can i (?:get|have)|(?:i )?want|ill have|order|reorder|get(?: me)?|give me|mera|mere liye|the|my) )*`;
const AFTER = String.raw`(?: (?:order|one|thing|food|please|pls|again|today|wala|karo|kar do|de do|dedo|mangwao|manga do))*`;
// Not "regular" alone: that is also a size.
const USUAL = new RegExp(`^${POLITE}(?:usual|(?<=\\bmy |mera )regular|regular order)${AFTER}$`);
const LAST = new RegExp(`^(?:${POLITE}(?:same|wahi|vahi)(?: (?:thing|order|food))?(?: as)?(?: (?:again|before|last time|yesterday|phir se|dobara|pichli baar))*${AFTER}|(?:please )?(?:repeat|reorder|order) (?:my |the )?(?:last|previous) (?:order|one)(?: again| please)*)$`);

/** "My usual please", "same as last time". The WHOLE message must say it: "my usual but make it two" goes to the LLM. */
export function wantsUsual(text: string): "most_often" | "last" | null {
  return has(text, USUAL) ? "most_often" : has(text, LAST) ? "last" : null;
}

// ---------- limits the user stated ----------

const AMOUNT = String.raw`(?:rs\.?|₹|inr)?\s*(\d[\d,]*)(?!\d)`;
const NOT_MONEY = String.raw`(?!\s*(?:min|mins|minute|minutes|km|kms|hour|hours|hr|hrs|cal|kcal|calories|star|stars|people|persons)\b)`;
const PER_ITEM = /^\s*(?:rs|rupees|₹)?\s*(?:each|per\b|a (?:person|head|plate|piece)|apiece)/;
const CAP_BEFORE = new RegExp(String.raw`(?:under|below|within|less than|max(?:imum)?|up ?to|not more than|no more than|budget(?: is| of)?)\s*${AMOUNT}${NOT_MONEY}`, "i");
const CAP_AFTER = new RegExp(String.raw`${AMOUNT}\s*(?:rs|rupees|₹)?\s*(?:ke andar|se kam|ke neeche|tak|lopu|max|or less)`, "i");
const LIFTED = /\b(no budget|no limit|budget (is )?no(t an)? (issue|problem)|go over|over (the )?budget is (fine|ok|okay)|bit (more|over) is (fine|ok|okay))\b/i;

/**
 * The total the user said not to exceed ("under 300", "300 ke andar"), or null.
 * undefined = this message says nothing about a limit.
 */
export function statedLimit(said: string): number | null | undefined {
  const text = latin(said);
  if (LIFTED.test(text)) return null;
  const m = text.match(CAP_BEFORE) ?? text.match(CAP_AFTER);
  if (!m) return undefined;
  if (PER_ITEM.test(text.slice(m.index! + m[0].length).toLowerCase())) return undefined; // "under 200 each" isn't a total
  const n = Number(m[1].replace(/,/g, ""));
  return n > 0 ? n : undefined;
}

// ---------- how many ----------

const NUMBERS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const COUNT = String.raw`(\d{1,2}|${NUMBERS.join("|")})`;
const NOT_A_COUNT = String.raw`(?!\s*(?:rs|rupees|min|mins|minute|minutes|km|kms|hour|hours|hr|hrs|am|pm|star|stars|cal|kcal|ke|se|tak|or less|max)\b)`;
const PORTIONS = new RegExp(String.raw`(?:^|\bfor |\border |\bget (?:me |us )?|\bmake it |\bwant |, ?|\band )${COUNT}\b(?!,?\d)${NOT_A_COUNT}`, "gi");

/** "10 paneer biryanis", "biryani for two" → how many. Null if not said, or if several counts are ("2 dosas and 3 idlis"). */
export function statedPortions(text: string): number | null {
  const found = [...latin(text).matchAll(PORTIONS)].map((m) => (/\d/.test(m[1]) ? Number(m[1]) : NUMBERS.indexOf(m[1].toLowerCase()) + 2));
  return found.length === 1 && found[0] > 0 ? found[0] : null;
}

/** A plain agreement to what was just proposed. Wider than isYes, and never enough to place an order. */
export const agrees = (text: string) =>
  isYes(text) || (has(text, /^(yes|yeah|yep|ok|okay|sure|fine|haan|go (ahead|with|for)|thats fine|theek hai)\b/) && !has(text, /\b(no|not|nahi|dont|but|under|below)\b/));

/** "show me the final bill", "checkout": code can answer this without the LLM. */
export const wantsBill = (text: string) =>
  has(text, /^(please )?(show (me )?)?(the |my )?(final )?(bill|checkout|check out|review (my |the )?order)( please)?$/);

/** Only a message that talks about cancelling unlocks the cancel_order tool. */
export const wantsCancel = (text: string) => has(text, /\b(cancel\w*|radd|call off|dont want (the|my) order)\b/);

// ---------- allergies and diet mentioned in chat ----------

const allergenNames = new Map<string, string[]>([
  ...ALLERGENS.map((a) => [a.replace("_", " "), [a]] as [string, string[]]),
  ...Object.entries(ALLERGEN_ALIASES),
]);
const NAME = [...allergenNames.keys()].sort((a, b) => b.length - a.length).join("|"); // longest first: "tree nuts" before "nuts"
const AVOID_BEFORE = new RegExp(
  String.raw`(?:(?<!not )allergic to|allerg(?:y|ies)(?: to| is| are|:)?|intolerant to|\bno|without|avoid|bina|(?:dont|do not|cant|cannot) (?:eat|have|want))\s+(?:any\s+)?(?:(?:${NAME})(?:\s*(?:,|&|/|\band\b|\bor\b)\s*)+)*$`,
);
const AVOID_AFTER = /^(?:[\s-]*free\b|\s+(?:(?:se|ki|ku|ante)\s+)?allerg|\s+intoleran|\s+(?:nahi|mat|vaddu|lekunda|padadu)\b)/;

/** Allergens the message says to avoid: "allergic to soy", "no peanuts or eggs", "gluten free". */
export function statedAllergens(text: string): string[] {
  const t = latin(text).toLowerCase().replace(/[’']/g, "");
  const found = new Set<string>();
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:${NAME})\b`, "g"))) {
    const before = t.slice(0, m.index);
    const after = t.slice(m.index + m[0].length);
    if (/\b(?:no|not)\s+$/.test(before) && /^\s+allerg/.test(after)) continue; // "no nut allergy here"
    if (AVOID_BEFORE.test(before) || AVOID_AFTER.test(after)) allergenNames.get(m[0])!.forEach((a) => found.add(a));
  }
  return [...found];
}

/** "I'm vegetarian", "jain food". Other mentions ("veg biryani") are only a search word. */
export function statedDiet(text: string): Diet | null {
  const t = words(text).join(" ");
  if (/\bjain\b/.test(t) && !/\bnot (a )?jain\b/.test(t)) return "jain";
  const m = t.match(/\b(?:i am|im|we are|were) (?:a |an |pure |strictly )*(veg|vegetarian|eggetarian)\b/)
    ?? t.match(/\b(?:main|mai|hum) (?:pure |shudh )*(veg|vegetarian|eggetarian) (?:hoon|hun|hu|hain|hai)\b/);
  return m ? (m[1] === "eggetarian" ? "eggetarian" : "veg") : null;
}

// ---------- reply language ----------

const TELUGU = /\b(naaku|naku|maaku|kavali|kaavali|pettandi|cheyandi|cheyyandi|undi|unda|vaddu|lekunda|emaina|edaina|peru|sare|avunu|lopu)\b/;
const HINGLISH = /\b(kuch|khana|khane|hai|hain|mujhe|chahiye|karo|kardo|kar do|dedo|do na|mangwao|manga|bhook|lagi|accha|acha|nahi|haan|ke andar|wala|wali|aur|bhai|yaar|kya|kaha|kahan|mera|jaldi|teekha)\b/;

/**
 * Small models drift into Hinglish for Indian food orders, so code picks the language.
 * `texts` = the user's messages, newest last. A short one ("North Indian") keeps the previous language.
 */
export function replyLanguage(texts: string[]): string {
  for (const text of [...texts].reverse()) {
    if (/\p{Script=Devanagari}/u.test(text)) return "Hindi";
    if (/\p{Script=Telugu}/u.test(text)) return "Telugu";
    if (TELUGU.test(words(text).join(" "))) return "Telugu written in English letters";
    if (HINGLISH.test(words(text).join(" "))) return "Hinglish";
    if (/[^\p{Script=Latin}\P{L}]/u.test(text)) return "the language the user writes in";
    if (words(text).length > 3) return "English";
  }
  return "English";
}

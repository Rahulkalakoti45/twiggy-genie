"use client";

// Talking to Genie. The browser itself turns speech into text and text into speech, so this needs no extra
// AI quota. A spoken "yes" goes through exactly the same rules as a typed one.

import type { GenieMessage } from "@/lib/genie/gate";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** The part of the browser's speech recognition that we use. TypeScript has no types for it. */
type Recognition = {
  lang: string; interimResults: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start: () => void; stop: () => void; abort: () => void;
};
const recognizer = () => {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const never = () => () => {};

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in the browser's address bar, then try again.",
  "service-not-allowed": "This browser doesn't allow voice here. Chrome and Safari do.",
  "audio-capture": "No microphone found.",
  "no-speech": "I didn't hear anything. Tap the microphone and speak.",
  network: "The browser's speech service can't be reached. Please type instead.",
};

export type VoiceLanguage = "en-IN" | "hi-IN" | "te-IN";

/** `onText` gets the words while the user speaks; `onDone` gets the final sentence. */
export function useVoice(onText: (text: string) => void, onDone: (text: string) => void) {
  const supported = useSyncExternalStore(never, () => !!recognizer(), () => false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const current = useRef<Recognition | null>(null);

  useEffect(() => () => { current.current?.abort(); window.speechSynthesis?.cancel(); }, []);

  function listen(lang: VoiceLanguage) {
    const Recognizer = recognizer();
    if (!Recognizer) return;
    window.speechSynthesis?.cancel(); // don't let the microphone hear Genie
    setProblem("");
    const r = new Recognizer();
    let heard = "";
    Object.assign(r, { lang, interimResults: true });
    r.onresult = (e) => { heard = Array.from(e.results, (one) => one[0].transcript).join(" ").trim(); onText(heard); };
    r.onerror = (e) => { if (e.error !== "aborted") setProblem(PROBLEMS[e.error] ?? "Voice didn't work. Please type instead."); };
    r.onend = () => { current.current = null; setListening(false); if (heard) onDone(heard); };
    current.current = r;
    setListening(true);
    r.start();
  }
  const stop = () => current.current?.stop(); // what was heard so far is still sent

  /** Reads a reply aloud in the script it is written in. */
  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : /\p{Script=Telugu}/u.test(text) ? "te-IN" : "en-IN";
    u.voice = window.speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-") === u.lang) ?? null;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }, []);
  return { supported, listening, problem, listen, stop, speak };
}

/** The sentences that code, not the model, writes: the bill and the end of an order. */
const PHRASES: Record<VoiceLanguage, { rupees: string; bill: (total: number) => string; bigBill: (total: number) => string; placed: (minutes: number) => string; next: (dish: string, price: number) => string; unchecked: (food: string) => string }> = {
  "en-IN": {
    rupees: "rupees",
    bill: (t) => `The total is ${t} rupees. Shall I order it? Say yes.`,
    bigBill: (t) => `This is a big order. The total is ${t} rupees. Say yes once more to place it.`,
    placed: (m) => `Order placed. It arrives in about ${m} minutes.`,
    next: (d, p) => `Next, your ${d}, ${p} rupees, as its own order. Shall I add it?`,
    unchecked: (f) => `Please note, I can't check this food for ${f}. Ask the restaurant before you eat.`,
  },
  "hi-IN": {
    rupees: "रुपये",
    bill: (t) => `कुल ${t} रुपये। ऑर्डर कर दूँ? हाँ बोलिए।`,
    bigBill: (t) => `यह बड़ा ऑर्डर है। कुल ${t} रुपये। पक्का करने के लिए फिर से हाँ बोलिए।`,
    placed: (m) => `ऑर्डर हो गया। करीब ${m} मिनट में पहुँचेगा।`,
    next: (d, p) => `अब ${d}, ${p} रुपये, अलग ऑर्डर में। जोड़ दूँ?`,
    unchecked: (f) => `ध्यान दें, इस खाने में ${f} है या नहीं, मैं नहीं बता सकता। खाने से पहले रेस्टोरेंट से पूछ लें।`,
  },
  "te-IN": {
    rupees: "రూపాయలు",
    bill: (t) => `మొత్తం ${t} రూపాయలు. ఆర్డర్ చేయమంటారా? అవును అని చెప్పండి.`,
    bigBill: (t) => `ఇది పెద్ద ఆర్డర్. మొత్తం ${t} రూపాయలు. ఖాయం చేయడానికి మళ్ళీ అవును అని చెప్పండి.`,
    placed: (m) => `ఆర్డర్ అయింది. సుమారు ${m} నిమిషాల్లో వస్తుంది.`,
    next: (d, p) => `ఇప్పుడు ${d}, ${p} రూపాయలు, వేరే ఆర్డర్‌గా. చేర్చమంటారా?`,
    unchecked: (f) => `గమనించండి, ఈ ఆహారంలో ${f} ఉందో లేదో నేను చెప్పలేను. తినే ముందు రెస్టారెంట్‌ను అడగండి.`,
  },
};

/** What to say for a reply. The bill is on the screen, so only its total and the question are read, in the language the user spoke. */
export function forEars(message: GenieMessage, lang: VoiceLanguage): string {
  const say = PHRASES[lang];
  const placed = message.parts.find((p) => p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available");
  const order = placed && "output" in placed ? (placed.output as { eta_minutes?: number }) : null;
  const next = message.parts.findLast((p) => p.type === "data-asked")?.data.next;
  if (order?.eta_minutes) return [say.placed(order.eta_minutes), ...(next ? [say.next(next.name, next.price)] : [])].join(" ");

  const plain = (text: string) =>
    text.replace(/₹\s?([\d,]+)/g, (_, n: string) => `${n.replace(/,/g, "")} ${say.rupees}`).replace(/ × /g, " ").replace(/\*\*/g, "").trim();
  return message.parts.flatMap((part, i) => {
    if (part.type === "text") return message.parts[i + 1]?.type === "data-confirm" ? [] : [plain(part.text)];
    if (part.type !== "data-confirm") return [];
    return [part.data.stage === "high_value" ? say.bigBill(part.data.total) : say.bill(part.data.total)].flatMap((question) => (part.data.unchecked ? [say.unchecked(part.data.unchecked.join(", ")), question] : [question]));
  }).join(" ");
}

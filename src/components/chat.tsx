"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useRef, useState } from "react";
import { textOf, type GenieMessage } from "@/lib/genie/gate";
import { rupees } from "@/lib/money";
import { readableError } from "./api";
import { DishPhoto } from "./dish-photo";
import { MicIcon, SendIcon } from "./icons";
import { Thinking } from "./moments";
import { Message, type MessageActions } from "./message";
import { forEars, useVoice, type VoiceLanguage } from "./voice";

/** Best first. The first four whose cuisine this user can really order are shown. */
const IDEAS: { text: string; dish: string; cuisine?: string }[] = [
  { text: "Something spicy under ₹300 in 30 minutes", dish: "Schezwan Fried Rice" },
  { text: "Biryani for two", dish: "Veg Dum Biryani", cuisine: "Biryani" },
  { text: "Kuch meetha, 200 ke andar", dish: "Gulab Jamun", cuisine: "Desserts" },
  { text: "A light South Indian lunch", dish: "Idli Sambar", cuisine: "South Indian" },
  { text: "North Indian dinner for two", dish: "Paneer Butter Masala", cuisine: "North Indian" },
  { text: "Something healthy", dish: "Quinoa Salad", cuisine: "Healthy" },
  { text: "A filling meal under ₹300", dish: "Jeera Rice" },
];

/** Sends only the new text. The server keeps the history and tells us the conversation id. */
function transportFor(conversationId: string | null) {
  let id = conversationId;
  return new DefaultChatTransport<GenieMessage>({
    api: "/api/chat",
    prepareSendMessagesRequest: ({ messages }) => ({ body: { conversation_id: id, message: textOf(messages.at(-1)!) } }),
    fetch: async (url, init) => {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error(readableError(await res.json().catch(() => null)));
      id = res.headers.get("x-conversation-id") ?? id;
      return res;
    },
  });
}

type Props = {
  cuisines: string[];
  usual: { dish: string; total: number; times: number } | null;
  conversation: { id: string; messages: GenieMessage[] } | null;
  /** The cart panel's "Review order" button also talks to Genie. */
  outboxRef: React.RefObject<((text: string) => void) | null>;
  onBusy: (busy: boolean) => void;
  onData: (part: { type: string; data: unknown }) => void;
  actions: Pick<MessageActions, "saveNoted" | "isSaved" | "choose" | "canSwap">;
};

export function Chat({ cuisines, usual, conversation, outboxRef, onBusy, onData, actions }: Props) {
  const [transport] = useState(() => transportFor(conversation?.id ?? null));
  const { messages, sendMessage, status, error } = useChat<GenieMessage>({ messages: conversation?.messages, transport, onData, throttle: 50 });
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true); // false while the user reads something further up
  const busy = status === "submitted" || status === "streaming";

  function send(text: string) {
    if (!text.trim() || busy) return;
    setDraft("");
    follow.current = true;
    void sendMessage({ text: text.trim() });
  }

  // Spoken question → spoken answer. Typed question → silence.
  const spoken = useRef(false);
  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const voice = useVoice(setDraft, (text) => { spoken.current = true; send(text); });
  const { speak } = voice;
  useEffect(() => {
    const last = messages.at(-1);
    if (busy || !spoken.current || last?.role !== "assistant") return;
    spoken.current = false;
    speak(forEars(last, language));
  }, [busy, messages, speak, language]);

  // Something typed on the opening page becomes the first message. The timer matters: useChat cancels
  // its request when unmounted, and React's development mode mounts everything twice.
  useEffect(() => {
    const timer = setTimeout(() => {
      const craving = sessionStorage.getItem("craving");
      if (!craving) return;
      sessionStorage.removeItem("craving");
      void sendMessage({ text: craving });
    });
    return () => clearTimeout(timer);
  }, [sendMessage]);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => { outboxRef.current = send; });
  // Only going UP means "let me read this". The list also moves away from its end when it grows, and that isn't the user.
  const lastTop = useRef(0);
  function noteScroll(box: HTMLElement) {
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) follow.current = true;
    else if (box.scrollTop < lastTop.current) follow.current = false;
    lastTop.current = box.scrollTop;
  }

  // Stay at the newest message whenever the list grows: also for a bill or dish cards that appear after the text.
  const started = messages.length > 0;
  useEffect(() => {
    const box = list.current;
    if (!box || !started) return;
    const toEnd = () => { if (follow.current) box.scrollTop = box.scrollHeight; };
    const watch = new ResizeObserver(toEnd);
    watch.observe(box);
    watch.observe(box.firstElementChild!);
    return () => watch.disconnect();
  }, [started]);

  const ideas = IDEAS.filter((idea) => !idea.cuisine || cuisines.includes(idea.cuisine)).map(({ text, dish }) => ({ text, dish, label: text }));
  if (usual) ideas.unshift({ text: "My usual, please", dish: usual.dish, label: `${usual.times > 1 ? "Your usual" : "Order again"}: ${usual.dish}, ${rupees(usual.total)}` });
  const waiting = status === "submitted" || (busy && !messages.at(-1)?.parts.some((p) => p.type === "text"));
  return (
    <section aria-label="Chat with Genie" className="flex min-h-0 flex-1 flex-col">
      {messages.length > 0 && <h1 className="sr-only">Chat with Genie</h1>}
      <div ref={list} onScroll={(e) => noteScroll(e.currentTarget)}
        className="min-h-0 flex-1 overflow-y-auto px-4 [scrollbar-gutter:stable] sm:px-8">
        <div className={`mx-auto flex min-h-full max-w-3xl flex-col gap-7 py-6 ${messages.length ? "justify-end" : "justify-center"}`} role="log">
          {!messages.length && (
            <div className="space-y-8">
              <h1 className="title text-4xl leading-[1.05] sm:text-6xl">What do you feel like eating?</h1>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
                {ideas.slice(0, 4).map(({ text, dish, label }, i) => (
                  <button key={text} onClick={() => send(text)} style={{ animationDelay: `${i * 60}ms` }} className="pick rise">
                    <span className="block aspect-[4/3] overflow-hidden rounded-3xl sm:aspect-square"><DishPhoto name={dish} large eager className="size-full" /></span>
                    <span className="mt-3 block text-lg leading-snug font-bold">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <Message key={m.id} message={m} live={!busy && i === messages.length - 1}
              actions={{ ...actions, send, edit: () => input.current?.focus() }} />
          ))}
          {waiting && <Thinking />}
          {error && <p role="alert" className="w-fit rounded-xl bg-tint px-4 py-2.5 font-semibold text-chilli">{error.message}</p>}
        </div>
      </div>
      {/* The same gutter as the messages above, so both line up when the scrollbar takes space. */}
      <div className="overflow-y-hidden px-4 pt-2 pb-4 [scrollbar-gutter:stable] sm:px-8">
        <form onSubmit={(e) => { e.preventDefault(); send(draft); }} className="mx-auto flex max-w-3xl items-end gap-2 rounded-[1.4rem] bg-paper p-2 shadow-lift ring-1 ring-line focus-within:ring-2 focus-within:ring-accent">
          <textarea ref={input} value={draft} rows={1} maxLength={1000} aria-label="Message Genie" placeholder={voice.listening ? "Listening…" : voice.supported ? "Type or speak" : "English, हिंदी, తెలుగు"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }}
            className="field-sizing-content max-h-40 min-h-13 min-w-0 flex-1 resize-none px-4 py-3 text-lg outline-none placeholder:text-muted" />
          {/* One button: it listens while the box is empty, and sends once there is text. */}
          {voice.supported && (voice.listening || !draft.trim()) ? (
            <button type="button" onClick={() => (voice.listening ? voice.stop() : voice.listen(language))} disabled={busy} aria-pressed={voice.listening}
              aria-label={voice.listening ? "Stop listening" : "Speak your order"} className={`btn btn-main size-13 shrink-0 p-0 ${voice.listening ? "listening" : ""}`}><MicIcon /></button>
          ) : <button aria-label="Send" disabled={busy || !draft.trim()} className="btn btn-main size-13 shrink-0 p-0"><SendIcon /></button>}
        </form>
        {voice.supported && (
          <div className="mx-auto mt-2.5 flex max-w-3xl flex-wrap px-4 items-center gap-x-4 gap-y-1 text-sm">
            <span role="group" aria-label="Voice language" className="flex gap-4 whitespace-nowrap">
              {([["en-IN", "English, Hinglish"], ["hi-IN", "हिंदी"], ["te-IN", "తెలుగు"]] as const).map(([code, label]) => (
                <button key={code} type="button" aria-pressed={language === code} onClick={() => setLanguage(code)} className={language === code ? "font-bold underline decoration-accent decoration-2 underline-offset-4" : "text-muted hover:text-ink"}>{label}</button>
              ))}
            </span>
            {voice.problem && <span role="alert" className="font-semibold text-chilli">{voice.problem}</span>}
          </div>
        )}
      </div>
    </section>
  );
}

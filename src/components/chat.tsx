"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useEffect, useRef, useState } from "react";
import { textOf, type GenieMessage } from "@/lib/genie/gate";
import { readableError } from "./api";
import { Message, type MessageActions } from "./message";

const IDEAS = ["Something spicy under ₹300 in 30 minutes", "Biryani for two", "A dessert under ₹150", "Kuch accha khana hai"];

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
  conversation: { id: string; messages: GenieMessage[] } | null;
  /** The cart panel's "Review order" button also talks to Genie. */
  outboxRef: React.RefObject<((text: string) => void) | null>;
  onBusy: (busy: boolean) => void;
  onData: (part: { type: string; data: unknown }) => void;
  actions: Pick<MessageActions, "saveNoted" | "isSaved">;
};

export function Chat({ conversation, outboxRef, onBusy, onData, actions }: Props) {
  const [transport] = useState(() => transportFor(conversation?.id ?? null));
  const { messages, sendMessage, status, error } = useChat<GenieMessage>({ messages: conversation?.messages, transport, onData, throttle: 50 });
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  function send(text: string) {
    if (!text.trim() || busy) return;
    setDraft("");
    void sendMessage({ text: text.trim() });
  }

  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => { outboxRef.current = send; });
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages, status]);

  const waiting = status === "submitted" || (busy && !messages.at(-1)?.parts.some((p) => p.type === "text"));
  return (
    <section aria-label="Chat with Genie" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-8">
        <div className="mx-auto max-w-2xl space-y-6 py-6" role="log">
          {!messages.length && (
            <div className="space-y-5 pt-[8vh]">
              <h1 className="font-display text-4xl font-bold tracking-tight text-balance sm:text-5xl">What do you feel like eating?</h1>
              <div className="flex flex-wrap gap-2">
                {IDEAS.map((t) => <button key={t} onClick={() => send(t)} className="btn btn-quiet py-2 text-left">{t}</button>)}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <Message key={m.id} message={m} live={!busy && i === messages.length - 1}
              actions={{ ...actions, send, edit: () => input.current?.focus() }} />
          ))}
          {waiting && <p className="thinking text-2xl leading-none text-leaf" aria-label="Genie is thinking"><span>•</span><span>•</span><span>•</span></p>}
          {error && <p role="alert" className="font-medium text-chilli">{error.message}</p>}
          <div ref={end} className="scroll-mb-6" />
        </div>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(draft); }} className="mx-auto flex w-full max-w-2xl items-end gap-2 px-4 pt-2 pb-4 sm:px-0">
        <textarea ref={input} value={draft} rows={1} maxLength={1000} aria-label="Message Genie" placeholder="Ask in English, Hindi or Hinglish"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }}
          className="field field-sizing-content max-h-40 min-h-12 resize-none py-3" />
        <button disabled={busy || !draft.trim()} className="btn btn-main h-12">Send</button>
      </form>
    </section>
  );
}

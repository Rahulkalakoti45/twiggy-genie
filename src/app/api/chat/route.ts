// POST /api/chat {conversation_id?, message} → streamed reply (AI SDK UI message stream).
// GET  /api/chat?id=…                        → saved messages, to reload a conversation.
import { createUIMessageStreamResponse } from "ai";
import { after } from "next/server";
import { z } from "zod";
import { tokenFromRequest } from "@/lib/auth";
import { CommerceError } from "@/lib/commerce/errors";
import { runTurn } from "@/lib/genie/agent";
import { configuredModels, NoModelError, withFallback } from "@/lib/genie/models";
import { createConversation, loadConversation, saveConversation } from "@/lib/genie/store";
import { bodyOf, withUser } from "@/lib/http";
import { chatMessages } from "@/lib/rate-limit";

export const maxDuration = 120; // a turn may wait for a free LLM quota to refill

const chatSchema = z.object({
  conversation_id: z.uuid().nullish(),
  // Without characters that the database can't save: losing a whole conversation over one would be worse.
  message: z.string().transform((s) => s.replace(/\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").trim()).pipe(z.string().min(1).max(1000)),
});

const notFound = () => new CommerceError("CONVERSATION_NOT_FOUND", "No such conversation", 404);

export const POST = withUser(async (user, req) => {
  const { conversation_id, message } = await bodyOf(req, chatSchema);
  chatMessages.hit(user.id);

  let usedModel: string | undefined;
  let model;
  try {
    model = withFallback(configuredModels(), (id) => { usedModel = id; });
  } catch (err) {
    if (err instanceof NoModelError) throw new CommerceError("LLM_NOT_CONFIGURED", err.message, 503);
    throw err;
  }

  const history = conversation_id ? await loadConversation(user, conversation_id) : [];
  if (!history) throw notFound();
  const id = conversation_id ?? (await createConversation(user));

  const stream = runTurn({
    user,
    token: tokenFromRequest(req)!,
    mcpUrl: process.env.MCP_URL ?? new URL("/mcp", req.url).href,
    model: () => model,
    usedModel: () => usedModel,
    history,
    text: message,
    onSave: (messages) => saveConversation(user, id, messages),
  });

  // Read one copy to the end ourselves, so the turn is saved even if the browser closes mid-reply.
  const [toClient, toServer] = stream.tee();
  after(async () => {
    const reader = toServer.getReader();
    while (!(await reader.read()).done);
  });
  return createUIMessageStreamResponse({ stream: toClient, headers: { "x-conversation-id": id } });
});

export const GET = withUser(async (user, req) => {
  const id = z.uuid().safeParse(new URL(req.url).searchParams.get("id"));
  const messages = id.success ? await loadConversation(user, id.data) : null;
  if (!messages) throw notFound();
  return { conversation_id: id.data, messages };
});

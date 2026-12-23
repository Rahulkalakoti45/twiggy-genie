// Talk to Genie from the terminal, with every tool call printed. Uses real LLM quota.
// Usage:  npm run chat -- '{"diet":"veg","allergens":[],"city":"Pune","budget":400}' "paneer biryani" "make it two" "yes"
// (BASE_URL=https://… to talk to the live site)
import { DefaultChatTransport, readUIMessageStream, type UIMessageChunk } from "ai";
import type { GenieMessage } from "../src/lib/genie/gate";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

class Transport extends DefaultChatTransport<GenieMessage> {
  parse(body: ReadableStream<Uint8Array<ArrayBuffer>>): ReadableStream<UIMessageChunk> {
    return this.processResponseStream(body);
  }
}

async function main() {
  const [profile, ...turns] = process.argv.slice(2);
  const { token } = await (await fetch(`${BASE}/api/eval/token`, {
    method: "POST", headers: { "content-type": "application/json" }, body: profile,
  })).json();

  let conversation_id: string | null = null;
  for (const message of turns) {
    console.log(`\n🧑 ${message}`);
    const res: Response = await fetch(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ conversation_id, message }),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    conversation_id = res.headers.get("x-conversation-id");

    let reply: GenieMessage | undefined;
    for await (const m of readUIMessageStream<GenieMessage>({ stream: new Transport().parse(res.body!) as never })) reply = m;
    for (const p of reply?.parts ?? []) {
      if (p.type === "dynamic-tool") {
        const out = JSON.stringify("output" in p ? p.output : p.state) ?? "";
        console.log(`  🔧 ${p.toolName}(${JSON.stringify(p.input)}) → ${out.includes('"error"') ? out.slice(0, 220) : "ok"}`);
      } else if (p.type === "text") console.log(`🧞 ${p.text}`);
      else if (p.type === "data-asked") p.data.options?.forEach((o) => console.log(`   • ${o}`));
      else if (p.type === "data-noted") console.log(`  📝 noted: ${[...p.data.allergens, p.data.diet].filter(Boolean).join(", ")}`);
      else if (p.type === "data-confirm") console.log(`  ⏸  waiting for yes (${p.data.stage}, ₹${p.data.total})`);
    }
    const s = reply?.metadata;
    console.log(`  ⏱  ${s?.latency_ms}ms · ${s?.steps} steps · ${s?.tool_calls} tools · ${s?.input_tokens}+${s?.output_tokens} tokens · ${s?.model ?? "no LLM"}`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });

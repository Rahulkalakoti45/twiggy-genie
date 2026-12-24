// Talk to Genie from the terminal, with every tool call printed. Uses real LLM quota.
// Usage:  npm run chat -- '{"diet":"veg","allergens":[],"city":"Pune","budget":400}' "paneer biryani" "make it two" "yes"
// (BASE_URL=https://… to talk to the live site)
import { chat, evalToken } from "./genie-client";

async function main() {
  const [profile, ...turns] = process.argv.slice(2);
  const token = await evalToken(JSON.parse(profile));

  let conversation_id: string | null = null;
  for (const message of turns) {
    console.log(`\n🧑 ${message}`);
    const answer = await chat(token, conversation_id, message);
    conversation_id = answer.conversation_id;
    const reply = answer.reply;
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

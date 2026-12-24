// Prints conversations of a saved eval run, judged again with the current judge:
//   npx tsx evals/show.ts before        failures only
//   npx tsx evals/show.ts before 5,17   these
import { readFileSync } from "node:fs";
import { judge } from "./judge";

const [name = "local", ids] = process.argv.slice(2);
const wanted = ids?.split(",").map(Number);
for (const r of JSON.parse(readFileSync(`evals/results/${name}.json`, "utf8"))) {
  if (r.turns.length) Object.assign(r, judge(r.intent, r.turns));
  if (wanted ? !wanted.includes(r.intent.id) : r.success) continue; // default: only the failures
  const p = r.intent.profile;
  console.log(`\n#${r.intent.id} ${r.success ? "✅" : "❌"} ${p.city}, ${p.diet}, avoids ${p.allergens.join(", ") || "nothing"} ${[...r.violations, ...r.misses].join("; ")}`);
  for (const t of r.turns) {
    console.log(`🧑 ${t.user}`);
    for (const tool of t.tools) console.log(`   🔧 ${tool.slice(0, 200)}`);
    console.log(`🧞 ${t.reply.replace(/\n+/g, " ")}${t.asked ? ` [${t.asked.join(" | ")}]` : ""}  (${t.ms} ms, ${t.model ?? "code"})`);
  }
}

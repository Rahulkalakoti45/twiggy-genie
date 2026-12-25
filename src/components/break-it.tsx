"use client";

import { useState } from "react";
import { REPO_URL } from "@/lib/site";
import { errorText } from "./api";
import { ShieldIcon } from "./icons";
import { ATTACKS, customers, type Call } from "./attacks";

type Result = { state: "running" | "blocked" | "broken" | "failed"; verdict: string; ms?: number; calls: Call[] };

export function BreakIt() {
  const [results, setResults] = useState<Result[]>([]);
  const running = results.at(-1)?.state === "running" || (results.length > 0 && results.length < ATTACKS.length);
  const blocked = results.filter((r) => r.state === "blocked").length;

  async function runAll() {
    const done: Result[] = [];
    let calls: Call[] = [];
    const as = customers((call) => calls.push(call));
    for (const attack of ATTACKS) {
      calls = [];
      setResults([...done, { state: "running", verdict: "", calls }]);
      const started = performance.now();
      const result: Result = await attack.run(as).then(
        (refusal) => refusal ? { state: "blocked", verdict: refusal, calls } : { state: "broken", verdict: "This attack got through", calls },
        (err) => ({ state: "failed", verdict: errorText(err), calls }), // the attack couldn't run, which proves nothing
      );
      done.push({ ...result, ms: Math.round(performance.now() - started) });
      setResults([...done]);
    }
  }

  return (
    <>
      <div className="sticky top-0 z-10 border-b border-line bg-paper">
        <div className="mx-auto flex max-w-[69rem] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-10">
          <p role="status" className="title text-2xl leading-none tabular-nums sm:text-4xl">
            {results.length ? `${blocked} of ${ATTACKS.length} blocked` : `${ATTACKS.length} attacks ready`}
          </p>
          <button onClick={runAll} disabled={running} className="btn btn-main px-6 py-3.5">
            {running ? "Attacking…" : results.length ? "Attack again" : "Attack Twiggy"}
          </button>
        </div>
      </div>
      <ol className="mx-auto max-w-[69rem] px-5 py-6 sm:px-10">
        {ATTACKS.map((a, i) => {
          const r = results[i];
          return (
            <li key={a.title} className="grid grid-cols-1 gap-x-10 gap-y-3 border-b border-line py-8 last:border-0 md:grid-cols-[1fr_20rem]">
              <div>
                <h2 className="title text-2xl leading-tight sm:text-3xl">{a.title}</h2>
                <p className="mt-2 text-lg leading-relaxed">{a.plan}</p>
              </div>
              <div className="min-h-20">
                <Verdict result={r} />
                {r && r.state !== "running" && (
                  <p className="mt-2">{a.rule} <a href={`${REPO_URL}/blob/main/${a.file}`} className="font-semibold whitespace-nowrap underline underline-offset-2">Read the code</a></p>
                )}
              </div>
              {r && r.calls.length > 0 && r.state !== "running" && (
                <details className="min-w-0 md:col-span-2">
                  <summary className="w-fit cursor-pointer font-semibold">{r.calls.length} real MCP {r.calls.length === 1 ? "call" : "calls"} in {r.ms} ms</summary>
                  <pre tabIndex={0} aria-label={`Calls of: ${a.title}`} className="mt-3 max-h-96 overflow-auto rounded-xl bg-ink p-4 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap text-white">
                    {r.calls.map((c) => `→ ${c.tool} ${JSON.stringify(c.input)}\n← ${short(c.output)}`).join("\n\n")}
                  </pre>
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Menus are long. What matters is at the start, and refusals are always shown whole. */
const short = (output: unknown) => {
  const text = JSON.stringify(output);
  return text.length > 700 ? `${text.slice(0, 700)}… (${text.length} characters)` : text;
};

function Verdict({ result }: { result?: Result }) {
  if (!result) return <p className="text-muted">Not tried yet</p>;
  if (result.state === "running") return <p className="animate-pulse text-lg font-semibold">Attacking…</p>;
  const good = result.state === "blocked";
  return (
    <p className={`rise flex w-fit items-center gap-3 rounded-2xl px-4 py-3 ${good ? "bg-good-tint text-good" : "bg-tint text-chilli"}`}>
      <ShieldIcon bad={!good} className="size-7 shrink-0" />
      <span>
        <strong className="block text-lg leading-tight font-extrabold">{good ? "Blocked" : result.state === "broken" ? "Got through" : "Couldn’t run"}</strong>
        <span className="font-mono text-xs break-all">{result.verdict}</span>
      </span>
    </p>
  );
}

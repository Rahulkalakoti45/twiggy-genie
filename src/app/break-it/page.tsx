import type { Metadata } from "next";
import Link from "next/link";
import { BreakIt } from "@/components/break-it";

export const metadata: Metadata = {
  title: "Try to break it · Twiggy Genie",
  description: "Eight real attacks on Twiggy's MCP server, run live from your browser.",
};

export default function Page() {
  return (
    <main>
      <header className="bg-wine px-5 pt-5 pb-12 text-white sm:px-10">
        <div className="mx-auto max-w-5xl">
          <Link href="/" className="font-display text-3xl leading-none font-extrabold">Twiggy</Link>
          <h1 className="mt-10 font-display text-6xl leading-[0.92] font-bold tracking-[-0.02em] text-balance sm:text-8xl">Try to break it</h1>
          <p className="mt-5 max-w-2xl text-xl leading-relaxed">
            What if the AI is wrong, or somebody tricks it? These attacks play an assistant that ignores every rule. They run now, from your browser, against this site’s real MCP server.
          </p>
        </div>
      </header>
      <BreakIt />
    </main>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { FriendTable } from "@/components/friend-table";

export const metadata: Metadata = {
  title: "Order together · Twiggy Genie",
  description: "Say what you can't eat and pick your dish. No account needed.",
  robots: { index: false }, // the link is private to the group
  referrer: "no-referrer",
};

export default function Page({ params }: PageProps<"/g/[code]">) {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-xl font-bold">Opening the group order…</main>}>
      {params.then(({ code }) => <FriendTable code={code} />)}
    </Suspense>
  );
}

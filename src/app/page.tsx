import { cookies } from "next/headers";
import { Suspense } from "react";
import { GenieApp } from "@/components/genie-app";
import { Welcome } from "@/components/welcome";
import { SESSION_COOKIE, userFromToken } from "@/lib/auth";
import { viewCart } from "@/lib/commerce/cart";
import { cuisinesFor } from "@/lib/commerce/search";
import { currentGroup } from "@/lib/commerce/groups";
import { getUsual } from "@/lib/commerce/usual";
import { listOrders } from "@/lib/commerce/orders";
import { latestConversation } from "@/lib/genie/store";
import { publicUser } from "@/lib/users";

export default function Page() {
  return (
    <Suspense fallback={<p className="grid min-h-dvh place-items-center bg-wine text-xl text-white">Opening Twiggy…</p>}>
      <Home />
    </Suspense>
  );
}

/** Logged in → the chat, already filled with the user's cart, order and last conversation. */
async function Home() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await userFromToken(token) : null;
  if (!user) return <Welcome />;
  const [cart, { orders }, conversation, { offers }, group, usual] = await Promise.all([
    viewCart(user), listOrders(user, 1), latestConversation(user), cuisinesFor(user), currentGroup(user), getUsual(user),
  ]);
  return (
    <GenieApp user={publicUser(user)} cart={cart} order={orders[0] ?? null} conversation={conversation} cuisines={offers.map((o) => o.cuisine)}
      group={group} usual={usual.found && usual.total ? { dish: usual.items!.find((i) => i.available)!.name, total: usual.total, times: usual.times! } : null} />
  );
}

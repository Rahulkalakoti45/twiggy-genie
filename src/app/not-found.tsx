import Link from "next/link";
import { DishArt } from "@/components/dish-art";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-5 px-5 text-center">
      <DishArt name="Medu Vada" className="size-48" />
      <h1 className="font-display text-5xl leading-none font-bold sm:text-6xl">This page isn’t on the menu</h1>
      <p className="text-lg text-muted">The link may be old or mistyped.</p>
      <Link href="/" className="btn btn-main px-6 py-3.5 text-lg">Back to Twiggy</Link>
    </main>
  );
}

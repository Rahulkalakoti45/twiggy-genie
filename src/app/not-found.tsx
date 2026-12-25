import Link from "next/link";
import { DishPhoto } from "@/components/dish-photo";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-5 px-5 text-center">
      <DishPhoto name="Medu Vada" large className="h-56 w-80 rounded-3xl" />
      <h1 className="title text-4xl leading-tight sm:text-6xl">This page isn’t on the menu</h1>
      <p className="text-lg text-muted">The link may be old or mistyped.</p>
      <Link href="/" className="btn btn-main px-6 py-3.5">Back to Twiggy</Link>
    </main>
  );
}

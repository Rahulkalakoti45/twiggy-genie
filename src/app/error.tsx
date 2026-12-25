"use client";

/** Shown when a page can't load, e.g. because the database is down. The details stay in the server log. */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-5 px-5 text-center">
      <h1 className="title text-4xl leading-tight sm:text-6xl">The kitchen has a problem</h1>
      <p className="text-lg text-muted">Twiggy couldn’t load. Your cart and orders are saved.</p>
      <button onClick={retry} className="btn btn-main px-6 py-3.5">Try again</button>
    </main>
  );
}

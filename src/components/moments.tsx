// Small moving pictures: the pot while Genie works, and marigold petals when an order is placed or delivered.

/** Always the same 36 petals, so the server and the browser agree. */
const PETALS = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100, size: 14 + ((i * 7) % 14), wait: ((i * 13) % 36) / 24, fall: 2.6 + ((i * 11) % 10) / 6,
  drift: ((i * 29) % 160) - 80, color: ["#f7ad19", "#ef7f1a", "#ffd35c"][i % 3],
}));

export function Petals() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {PETALS.map((p, i) => (
        <svg key={i} viewBox="0 0 20 24" className="petal" width={p.size}
          style={{ left: `${p.left}%`, animationDelay: `${p.wait}s`, animationDuration: `${p.fall}s`, "--drift": `${p.drift}px` } as React.CSSProperties}>
          <path d="M10 24C1 17-1 7 4 2Q7 4 10 0Q13 4 16 2C21 7 19 17 10 24Z" fill={p.color} />
          <path d="M10 21V7M7 17L5 8M13 17L15 8" stroke="#a84a06" strokeOpacity=".35" fill="none" />
        </svg>
      ))}
    </div>
  );
}

export function Cooking() {
  return (
    <div role="status" aria-label="Genie is working on it">
      <svg viewBox="0 0 88 72" className="cooking w-22" aria-hidden>
        <g stroke="#705a5f" strokeOpacity=".7" strokeWidth="3" strokeLinecap="round" fill="none">
          <path className="steam" d="M32 18Q27 12 32 6" /><path className="steam" d="M44 16Q39 9 44 2" /><path className="steam" d="M56 18Q51 12 56 6" />
        </g>
        <g className="lid"><circle cx="44" cy="25" r="4" fill="#7c0f24" /><path d="M18 38Q22 27 44 27T70 38Z" fill="#f3cf74" /><path d="M26 35Q31 30 42 30" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" fill="none" /></g>
        <path d="M6 44H18M70 44H82" stroke="#8a5312" strokeWidth="5" strokeLinecap="round" />
        <path d="M16 39H72V50Q72 66 56 66H32Q16 66 16 50Z" fill="#dca845" /><path d="M58 39H72V50Q72 66 56 66H48Q58 60 58 39Z" fill="#8a5312" />
      </svg>
    </div>
  );
}

/** Sends a copy of a dish drawing across the screen to the plate (or, on a phone, to the cart button). */
export function flyToPlate(art: SVGElement | null) {
  const target = [...document.querySelectorAll("[data-plate]")].find((el) => el.getBoundingClientRect().width > 0);
  if (!art || !target || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = art.getBoundingClientRect(), to = target.getBoundingClientRect();
  const copy = art.cloneNode(true) as SVGElement;
  Object.assign(copy.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, zIndex: "60", pointerEvents: "none" });
  document.body.append(copy);
  const x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2;
  copy.animate([
    { transform: "none" },
    { transform: `translate(${x / 2}px, ${Math.min(y, 0) / 2 - 90}px) scale(1.25) rotate(120deg)`, offset: 0.5 },
    { transform: `translate(${x}px, ${y}px) scale(${to.width < 150 ? 0.2 : 1.1}) rotate(360deg)`, opacity: 0.9 },
  ], { duration: 650, easing: "ease-in-out" }).finished.finally(() => copy.remove());
}

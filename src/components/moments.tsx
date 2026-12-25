// Small moving moments: dots while Genie works, a dish flying to the order, and marigold petals when an order is placed or delivered.

/** Always the same 36 petals, so the server and the browser agree. */
const PETALS = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100, size: 14 + ((i * 7) % 14), wait: ((i * 13) % 36) / 24, fall: 2.6 + ((i * 11) % 10) / 6,
  drift: ((i * 29) % 160) - 80, color: ["#ffb020", "#ff7a2f", "#ffd35c"][i % 3],
}));

export function Petals() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {PETALS.map((p, i) => (
        <svg key={i} viewBox="0 0 20 24" className="petal" width={p.size}
          style={{ left: `${p.left}%`, animationDelay: `${p.wait}s`, animationDuration: `${p.fall}s`, "--drift": `${p.drift}px` } as React.CSSProperties}>
          <path d="M10 24C1 17-1 7 4 2Q7 4 10 0Q13 4 16 2C21 7 19 17 10 24Z" fill={p.color} />
        </svg>
      ))}
    </div>
  );
}

export function Thinking() {
  return (
    <div role="status" aria-label="Genie is working on it" className="flex w-fit gap-1.5 rounded-2xl rounded-bl-md bg-soft px-5 py-4">
      {[0, 1, 2].map((i) => <span key={i} className="dot size-2.5 rounded-full bg-accent" />)}
    </div>
  );
}

/** Sends a copy of a dish photo across the screen to the order (or, on a phone, to the order button). */
export function flyToPlate(photo: HTMLImageElement | null) {
  const target = [...document.querySelectorAll("[data-plate]")].find((el) => el.getBoundingClientRect().width > 0);
  if (!photo || !target || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = photo.getBoundingClientRect(), to = target.getBoundingClientRect();
  const copy = photo.cloneNode() as HTMLImageElement;
  Object.assign(copy.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, borderRadius: "16px", zIndex: "60", pointerEvents: "none" });
  document.body.append(copy);
  const x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2;
  copy.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${x}px, ${y}px) scale(${to.width < 150 ? 0.15 : 0.6})`, opacity: 0.4 }],
    { duration: 480, easing: "cubic-bezier(.3,0,.2,1)" }).finished.finally(() => copy.remove());
}

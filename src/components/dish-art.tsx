// Every dish on the menu, drawn from above. The dataset has no photos, so each dish name
// maps to a small recipe (a shape and some colours) and the drawing is generated from it.
import { useId } from "react";

type Recipe =
  | { kind: "curry"; base: string; bits: string; shape?: "cube" | "chunk" | "prawn" | "bean" }
  | { kind: "rice"; base: string; bits: string[]; egg?: boolean }
  | { kind: "noodles" }
  | { kind: "dosa"; base: string }
  | { kind: "rounds"; base: string; edge: string; n: number; hole?: boolean; syrup?: string; tint?: string }
  | { kind: "bread"; base: string; side: string }
  | { kind: "roll" }
  | { kind: "bun"; filling: string }
  | { kind: "salad"; bits: string[] }
  | { kind: "squares"; base: string; dots: string }
  | { kind: "fish" }
  | { kind: "thali" };

// First match wins, so specific names come before general ones.
const RECIPES: [RegExp, Recipe][] = [
  [/thali/i, { kind: "thali" }],
  [/dosa/i, { kind: "dosa", base: "#d98f34" }],
  [/idli/i, { kind: "rounds", base: "#fbf7ea", edge: "#e2d9bf", n: 3, syrup: "#cf6a26", tint: "#cf6a26" }],
  [/medu vada/i, { kind: "rounds", base: "#c67a2b", edge: "#8f4f17", n: 3, hole: true }],
  [/pani puri/i, { kind: "rounds", base: "#dfa04a", edge: "#a96a20", n: 5, syrup: "#5f8f3a" }],
  [/gulab/i, { kind: "rounds", base: "#7a3414", edge: "#4c1d09", n: 4, syrup: "#e0a03c", tint: "#e0a03c" }],
  [/rasmalai/i, { kind: "rounds", base: "#fff3c9", edge: "#e8cf86", n: 3, syrup: "#fbe6a0" }],
  [/manchurian/i, { kind: "rounds", base: "#8a3b1c", edge: "#5a210c", n: 5, syrup: "#5e2410" }],
  [/vada pav|dabeli/i, { kind: "bun", filling: "#e0a637" }],
  [/pav bhaji/i, { kind: "bread", base: "#e2a24b", side: "#c4431c" }],
  [/bhature|paratha/i, { kind: "bread", base: "#e3b063", side: "#8d4a1e" }],
  [/roll/i, { kind: "roll" }],
  [/noodle/i, { kind: "noodles" }],
  [/egg (fried rice|biryani)/i, { kind: "rice", base: "#f0c65a", bits: ["#5f8f3a", "#d9602b"], egg: true }],
  [/schezwan/i, { kind: "rice", base: "#e2753a", bits: ["#5f8f3a", "#a81f12"] }],
  [/paneer biryani/i, { kind: "rice", base: "#f0be4c", bits: ["#fff3d6", "#5f8f3a", "#c4431c"] }],
  [/veg.*biryani/i, { kind: "rice", base: "#efc04e", bits: ["#5f8f3a", "#e2753a", "#7fae4a"] }],
  [/biryani/i, { kind: "rice", base: "#eeb63f", bits: ["#7d3514", "#5f8f3a", "#5b2410"] }],
  [/lemon rice/i, { kind: "rice", base: "#f7dc55", bits: ["#c98a2b", "#5f8f3a"] }],
  [/jeera rice/i, { kind: "rice", base: "#fbf3dc", bits: ["#80552a", "#80552a"] }],
  [/upma|khichdi/i, { kind: "rice", base: "#f0d9a0", bits: ["#5f8f3a", "#e2753a"] }],
  [/bhel/i, { kind: "salad", bits: ["#e8c477", "#c4431c", "#5f8f3a", "#f3dfae"] }],
  [/paneer tikka salad/i, { kind: "salad", bits: ["#e58a2e", "#5f8f3a", "#8fbf52", "#b72f1f"] }],
  [/chaat|salad|bowl/i, { kind: "salad", bits: ["#8fbf52", "#5f8f3a", "#b72f1f", "#f0d9a0"] }],
  [/custard/i, { kind: "salad", bits: ["#e8566b", "#f7dc55", "#8fbf52", "#fff3c9"] }],
  [/chikki/i, { kind: "squares", base: "#c27a2c", dots: "#f2d49a" }],
  [/brownie/i, { kind: "squares", base: "#4b2413", dots: "#7d4526" }],
  [/fish/i, { kind: "fish" }],
  [/prawn|crab/i, { kind: "curry", base: "#d2551f", bits: "#f59a72", shape: "prawn" }],
  [/dal/i, { kind: "curry", base: "#6b2c14", bits: "#8f4524", shape: "bean" }],
  [/butter chicken/i, { kind: "curry", base: "#e2662a", bits: "#a94316", shape: "chunk" }],
  [/butter masala/i, { kind: "curry", base: "#e8742c", bits: "#fff0d2", shape: "cube" }],
  [/paneer/i, { kind: "curry", base: "#b23a18", bits: "#fbe7c0", shape: "cube" }],
  [/chicken|mutton|josh/i, { kind: "curry", base: "#8d2d12", bits: "#5c1c0a", shape: "chunk" }],
  [/.*/, { kind: "curry", base: "#8d2d12", bits: "#5c1c0a", shape: "chunk" }],
];

/** False for words that aren't a dish we know, where only the catch-all recipe fits. */
export const canDraw = (name: string) => RECIPES.slice(0, -1).some(([re]) => re.test(name));

/** A light background in the colour of the food, for the card a dish sits on. */
export function tintOf(name: string) {
  const recipe = RECIPES.find(([re]) => re.test(name))![1];
  const color = "tint" in recipe && recipe.tint ? recipe.tint : "base" in recipe ? recipe.base : "bits" in recipe ? recipe.bits[0] : recipe.kind === "bun" ? recipe.filling : "#e0a637";
  return { backgroundColor: `color-mix(in oklab, ${color} 26%, white)` };
}

/** Same name → same picture, on the server and in the browser. */
function randomFrom(name: string) {
  let s = 7;
  for (const c of name) s = (s * 31 + c.charCodeAt(0)) % 2147483647;
  return (min: number, max: number) => {
    s = (s * 48271) % 2147483647;
    return Math.round((min + (s / 2147483647) * (max - min)) * 10) / 10;
  };
}

/** Evenly spread points inside the bowl (sunflower pattern, slightly shaken). */
function spread(n: number, radius: number, r: ReturnType<typeof randomFrom>) {
  return Array.from({ length: n }, (_, i) => {
    const d = radius * Math.sqrt((i + 0.5) / n), a = i * 2.4 + 0.4;
    const x = Math.round(50 + d * Math.cos(a) + r(-2, 2)), y = Math.round(50 + d * Math.sin(a) + r(-2, 2));
    return { x, y, turn: r(0, 180) };
  });
}

const Leaf = ({ x, y, turn }: { x: number; y: number; turn: number }) => (
  <path d="M0-5Q4-1 0 5Q-4-1 0-5Z" fill="#3f8a3a" transform={`translate(${x} ${y}) rotate(${turn})`} />
);

function Food({ recipe: f, name }: { recipe: Recipe; name: string }) {
  const r = randomFrom(name); // made here, so every render starts from the same numbers
  switch (f.kind) {
    case "curry":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill={f.base} />
          <path d="M24 42Q38 24 58 28" stroke="#fff" strokeOpacity=".22" strokeWidth="4" strokeLinecap="round" fill="none" />
          {spread(f.shape === "bean" ? 16 : 7, 27, r).map((p, i) => (
            <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.turn})`} stroke="#000" strokeOpacity=".14" fill={f.bits}>
              {f.shape === "cube" ? <rect x="-6" y="-6" width="12" height="12" rx="2.5" />
                : f.shape === "bean" ? <ellipse rx="3.4" ry="2.2" />
                : f.shape === "prawn" ? <path d="M-7 3A7.5 7.5 0 1 1 6 5L2 2A3.5 3.5 0 1 0-3 1Z" />
                : <path d="M-8-3Q-3-9 5-6T7 4Q1 9-6 5Z" />}
            </g>
          ))}
          <path d="M36 58Q46 46 54 56T68 48" stroke="#fff6e0" strokeWidth="2.6" strokeLinecap="round" fill="none" opacity=".85" />
          {spread(3, 16, r).map((p, i) => <Leaf key={i} {...p} />)}
        </>
      );
    case "rice":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill={f.base} />
          {spread(70, 34, r).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx="3.1" ry="1.1" transform={`rotate(${p.turn} ${p.x} ${p.y})`} fill={i % 3 ? "#fff" : "#a8641a"} opacity={i % 3 ? 0.55 : 0.28} />)}
          {spread(12, 28, r).map((p, i) => <rect key={i} x={p.x - 3} y={p.y - 3} width="6.5" height="6" rx="2" fill={f.bits[i % f.bits.length]} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
          {f.egg && [[40, 42], [60, 58]].map(([x, y]) => <g key={x}><ellipse cx={x} cy={y} rx="10" ry="8" fill="#fffdf5" /><circle cx={x} cy={y} r="4.4" fill="#f2a51e" /></g>)}
          {spread(4, 20, r).map((p, i) => <Leaf key={i} {...p} />)}
        </>
      );
    case "noodles":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#c98432" />
          {spread(15, 23, r).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx={r(9, 15)} ry={r(5, 9)} transform={`rotate(${p.turn} ${p.x} ${p.y})`} fill="none" stroke={i % 2 ? "#f3cd7c" : "#e5b050"} strokeWidth="2.6" />)}
          {spread(9, 27, r).map((p, i) => <rect key={i} x={p.x - 5} y={p.y - 1.3} width="10" height="2.8" rx="1.4" fill={["#d9502b", "#5f8f3a", "#8fbf52"][i % 3]} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        </>
      );
    case "dosa":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#4f8f45" />
          <path d="M50 14V86M50 34L24 26M50 50L18 48M50 66L26 74M50 34L76 26M50 50L82 48M50 66L74 74" stroke="#77b065" strokeWidth="1.2" fill="none" />
          <circle cx="29" cy="65" r="9" fill="#f6f3e6" /><circle cx="29" cy="65" r="5" fill="#dfe8c8" />
          <circle cx="71" cy="69" r="9" fill="#c4431c" />
          <g transform="rotate(-18 50 45)">
            <rect x="14" y="34" width="72" height="21" rx="10.5" fill={f.base} />
            <rect x="14" y="36" width="72" height="6" rx="3" fill="#f0b861" />
            {[24, 35, 47, 58, 70].map((x, i) => <ellipse key={x} cx={x} cy={i % 2 ? 48 : 46} rx="4.5" ry="2.4" fill="#a45f1a" opacity=".6" />)}
          </g>
        </>
      );
    case "rounds": {
      const at = f.n <= 3 ? [[50, 34], [35, 60], [65, 60]] : f.n === 4 ? [[37, 38], [63, 38], [37, 63], [63, 63]] : [[50, 28], [29, 44], [71, 44], [37, 68], [63, 68]];
      const size = f.n <= 3 ? 15 : f.n === 4 ? 12.5 : 11;
      return (
        <>
          <circle cx="50" cy="50" r="36" fill={f.syrup ?? "#4f8f45"} />
          {at.map(([x, y]) => (
            <g key={`${x}-${y}`}>
              <circle cx={x} cy={y + 1.5} r={size} fill="#000" opacity=".16" />
              <circle cx={x} cy={y} r={size} fill={f.base} stroke={f.edge} strokeWidth="1.6" />
              <path d={`M${x - size * 0.55} ${y - size * 0.3}Q${x - size * 0.2} ${y - size * 0.75} ${x + size * 0.35} ${y - size * 0.6}`} stroke="#fff" strokeOpacity=".5" strokeWidth="2.2" strokeLinecap="round" fill="none" />
              {f.hole && <circle cx={x} cy={y} r={size * 0.32} fill="#4f8f45" stroke={f.edge} strokeWidth="1.6" />}
            </g>
          ))}
          <Leaf x={50} y={51} turn={40} />
        </>
      );
    }
    case "bread":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#f4ede0" />
          <circle cx="42" cy="44" r="24" fill={f.base} stroke="#b57a30" strokeWidth="1.4" />
          {spread(8, 15, r).map((p, i) => <ellipse key={i} cx={p.x - 8} cy={p.y - 6} rx="3.6" ry="2.4" fill="#9a5a1c" opacity=".55" />)}
          <circle cx="66" cy="66" r="15" fill="#fff" /><circle cx="66" cy="66" r="12.5" fill={f.side} />
          <Leaf x={66} y={65} turn={r(0, 180)} />
        </>
      );
    case "roll":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#f4ede0" />
          {[-13, 13].map((dy) => (
            <g key={dy} transform={`rotate(-28 50 50) translate(0 ${dy})`}>
              <rect x="20" y="40" width="60" height="20" rx="9" fill="#e3b063" stroke="#b57a30" />
              <rect x="20" y="40" width="28" height="20" rx="6" fill="#fff" stroke="#ddd3c0" />
              <ellipse cx="78" cy="50" rx="5" ry="9" fill="#8d3a17" /><circle cx="78" cy="46" r="2.4" fill="#5f8f3a" /><circle cx="79" cy="53" r="2.2" fill="#e0573a" />
            </g>
          ))}
        </>
      );
    case "bun":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#f4ede0" />
          {[[38, 42], [62, 60]].map(([x, y]) => (
            <g key={x}>
              <rect x={x - 17} y={y - 13} width="34" height="29" rx="11" fill={f.filling} />
              <rect x={x - 16} y={y - 15} width="32" height="25" rx="11" fill="#d58a35" /><path d={`M${x - 8} ${y - 9}Q${x} ${y - 13} ${x + 8} ${y - 9}`} stroke="#f6cd8c" strokeWidth="3" strokeLinecap="round" fill="none" />
            </g>
          ))}
          <path d="M24 66Q32 62 36 74" stroke="#3f8a3a" strokeWidth="5" strokeLinecap="round" fill="none" />
        </>
      );
    case "salad":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill={f.bits[3]} />
          {spread(26, 32, r).map((p, i) => (
            <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.turn})`} fill={f.bits[i % f.bits.length]} stroke="#000" strokeOpacity=".1">
              {i % 3 === 0 ? <path d="M0-8Q7-2 0 8Q-7-2 0-8Z" /> : i % 3 === 1 ? <circle r="4.6" /> : <rect x="-4.5" y="-4.5" width="9" height="9" rx="2" />}
            </g>
          ))}
        </>
      );
    case "squares":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#f4ede0" />
          {[[39, 37, -12], [62, 48, 9], [42, 65, 5]].map(([x, y, a]) => (
            <g key={x} transform={`translate(${x} ${y}) rotate(${a})`}>
              <rect x="-12" y="-10" width="25" height="23" rx="3" fill="#000" opacity=".18" /><rect x="-13" y="-12" width="25" height="23" rx="3" fill={f.base} />
              {[[-7, -6], [1, -7], [7, -2], [-6, 3], [2, 2], [7, 6]].map(([a2, b2]) => <ellipse key={`${a2}${b2}`} cx={a2} cy={b2} rx="2.8" ry="2" fill={f.dots} />)}
            </g>
          ))}
        </>
      );
    case "fish":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#4f8f45" />
          <g transform="rotate(-24 50 50)">
            <path d="M18 50Q38 28 66 47L82 36V64L66 53Q38 72 18 50Z" fill="#c4622a" stroke="#8a3c12" strokeWidth="1.4" />
            <path d="M36 40Q40 50 36 60M46 38Q50 50 46 62M56 41Q59 50 56 58" stroke="#7c330d" strokeWidth="2.4" strokeLinecap="round" fill="none" /><circle cx="27" cy="48" r="2" fill="#2a1206" />
          </g>
          <g transform="translate(66 72)"><circle r="8" fill="#f7dc55" /><path d="M-6 0H6M0-6V6M-4-4L4 4M-4 4L4-4" stroke="#fff8d8" strokeWidth="1.3" /></g>
        </>
      );
    case "thali":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#dfe5e2" /><circle cx="50" cy="57" r="14" fill="#fffaf0" />
          {([[32, 36, "#e0a637"], [50, 27, "#5f8f3a"], [68, 36, "#c4431c"], [27, 58, "#8d4a1e"], [73, 58, "#fff3c9"]] as const).map(([x, y, c]) => <g key={x}><circle cx={x} cy={y} r="9" fill="#fff" /><circle cx={x} cy={y} r="7" fill={c} /></g>)}
        </>
      );
  }
}

/** A steel bowl seen from above. Decorative: the dish name is always next to it as text. */
export function DishArt({ name, className = "" }: { name: string; className?: string }) {
  const id = useId();
  const recipe = RECIPES.find(([re]) => re.test(name))![1];
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={className}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset=".5" stopColor="#bcbfc6" /><stop offset="1" stopColor="#f0f1f4" /></linearGradient></defs>
      <circle cx="50" cy="52.5" r="45" fill="#17181c" opacity=".12" />
      <circle cx="50" cy="50" r="45" fill={`url(#${id})`} />
      <circle cx="50" cy="50" r="39" fill="#858993" />
      <Food recipe={recipe} name={name.replace(/ \((Regular|Large|Special|Combo)\)/, "")} />
    </svg>
  );
}

// Where bowls sit on the plate, as % of its size: [x, y, width].
const PLACES: [number, number, number][][] = [
  [[50, 50, 52]],
  [[32, 50, 38], [68, 50, 38]],
  [[50, 30, 34], [31, 63, 34], [69, 63, 34]],
  [[33, 33, 31], [67, 33, 31], [33, 67, 31], [67, 67, 31]],
  [[50, 25, 28], [25, 44, 28], [75, 44, 28], [34, 73, 28], [66, 73, 28]],
  [[50, 50, 30], [50, 19, 25], [80, 41, 25], [69, 76, 25], [31, 76, 25], [20, 41, 25]],
];

/** The cart, as a steel plate. Each new dish drops onto it. */
export function Thali({ dishes, className = "" }: { dishes: { key: string; name: string; quantity?: number }[]; className?: string }) {
  const id = useId();
  const shown = dishes.slice(0, 6);
  const places = PLACES[Math.max(shown.length, 1) - 1];
  return (
    <div aria-hidden data-plate className={`relative aspect-square ${className}`}>
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full">
        <defs>
          <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset=".45" stopColor="#b1b5bd" /><stop offset="1" stopColor="#f4f5f7" /></linearGradient>
          <radialGradient id={`${id}p`} cx=".36" cy=".3" r=".85"><stop offset="0" stopColor="#f9fafb" /><stop offset=".6" stopColor="#d3d6dc" /><stop offset="1" stopColor="#a8acb5" /></radialGradient>
        </defs>
        <ellipse cx="100" cy="106" rx="95" ry="93" fill="#17181c" opacity=".14" />
        <circle cx="100" cy="100" r="97" fill={`url(#${id}r)`} />
        <circle cx="100" cy="100" r="88" fill={`url(#${id}p)`} />
        <circle cx="100" cy="100" r="88" fill="none" stroke="#858993" strokeOpacity=".5" />
        {[80, 78.5].map((r, i) => <circle key={r} cx="100" cy="100" r={r} fill="none" stroke={i % 2 ? "#fff" : "#858993"} strokeOpacity={i % 2 ? 0.8 : 0.35} />)}
        {!shown.length && PLACES[4].map(([x, y, w]) => <circle key={`${x}${y}`} cx={x * 2} cy={y * 2} r={w * 0.86} fill="none" stroke="#858993" strokeOpacity=".55" strokeDasharray="3 5" />)}
      </svg>
      {shown.map((d, i) => {
        const [x, y, w] = places[i];
        return (
          <div key={d.key} className="absolute -translate-x-1/2 -translate-y-1/2 transition-[left,top,width] duration-500" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%` }}>
            <div className="land" style={{ animationDelay: `${i * 70}ms` }}>
              <DishArt name={d.name} className="w-full" />
              {(d.quantity ?? 1) > 1 && <span className="absolute -top-1 -right-1 grid h-7 min-w-7 place-items-center rounded-full bg-accent px-1.5 text-sm font-bold text-white tabular-nums">×{d.quantity}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

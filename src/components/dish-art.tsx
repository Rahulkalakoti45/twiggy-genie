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

/** The colour of the food, for the card a dish sits on. Light enough for dark text. */
export function tintOf(name: string) {
  const recipe = RECIPES.find(([re]) => re.test(name))![1];
  const color = "tint" in recipe && recipe.tint ? recipe.tint : "base" in recipe ? recipe.base : "bits" in recipe ? recipe.bits[0] : recipe.kind === "bun" ? recipe.filling : "#e0a637";
  return { backgroundColor: `color-mix(in oklab, ${color} 40%, white)` };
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
          {/* Oil shining on the gravy. */}
          {spread(17, 34, r).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={r(0.8, 2.6)} fill="#ffb54a" opacity=".5" />)}
          <path d="M27 60C30 40 46 66 52 48S72 40 73 56" stroke="#fff1d6" strokeWidth="3.4" strokeLinecap="round" fill="none" opacity=".8" />
          {spread(f.shape === "bean" ? 22 : 8, 27, r).map((p, i) => {
            const shape = f.shape === "cube" ? "M-5-7H5Q7-7 7-5V5Q7 7 5 7H-5Q-7 7-7 5V-5Q-7-7-5-7Z"
              : f.shape === "bean" ? "M-3.6 0A3.6 2.4 0 1 0 3.6 0A3.6 2.4 0 1 0-3.6 0Z"
              : f.shape === "prawn" ? "M-8 3.5A8.6 8.6 0 1 1 7 6L2.5 2.4A4 4 0 1 0-3.4 1.2Z"
              : "M-9-3Q-3-10 6-7T8 4Q1 10-7 6Z";
            return (
              <g key={i}>
                <path d={shape} fill="#2a0a02" opacity=".32" transform={`translate(${p.x + 1.2} ${p.y + 2.4}) rotate(${p.turn})`} />
                <path d={shape} fill={f.bits} transform={`translate(${p.x} ${p.y}) rotate(${p.turn})`} />
                <path d={shape} fill="#fff" opacity=".28" transform={`translate(${p.x - 1} ${p.y - 1.4}) rotate(${p.turn}) scale(.58)`} />
              </g>
            );
          })}
          {spread(5, 22, r).map((p, i) => <Leaf key={i} {...p} />)}
        </>
      );
    case "rice":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill={f.base} />
          {spread(105, 35, r).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx="3.8" ry="1.2" transform={`rotate(${p.turn} ${p.x} ${p.y})`} fill={["#fff", "#8a4a10", "#fff6d8"][i % 3]} opacity={[0.72, 0.3, 0.6][i % 3]} />)}
          {spread(14, 29, r).map((p, i) => (
            <g key={i} transform={`rotate(${p.turn} ${p.x} ${p.y})`}>
              <rect x={p.x - 2.6} y={p.y - 2} width="7.4" height="6.6" rx="2.4" fill="#2a0a02" opacity=".28" />
              <rect x={p.x - 3.4} y={p.y - 3.2} width="7.4" height="6.6" rx="2.4" fill={f.bits[i % f.bits.length]} />
              <rect x={p.x - 2.4} y={p.y - 2.4} width="3.4" height="1.6" rx=".8" fill="#fff" opacity=".35" />
            </g>
          ))}
          {f.egg && [[40, 42], [60, 58]].map(([x, y]) => <g key={x}><ellipse cx={x} cy={y} rx="10" ry="8" fill="#fffdf5" /><circle cx={x} cy={y} r="4.4" fill="#f2a51e" /></g>)}
          {spread(4, 20, r).map((p, i) => <Leaf key={i} {...p} />)}
        </>
      );
    case "noodles":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#c98432" />
          {spread(26, 24, r).map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx={r(9, 15)} ry={r(5, 9)} transform={`rotate(${p.turn} ${p.x} ${p.y})`} fill="none" stroke={["#8f5316", "#ffdd8f", "#eab04a"][i % 3]} strokeWidth={i % 3 ? 2.5 : 3} />)}
          {spread(9, 27, r).map((p, i) => <rect key={i} x={p.x - 5} y={p.y - 1.3} width="10" height="2.8" rx="1.4" fill={["#d9502b", "#5f8f3a", "#8fbf52"][i % 3]} transform={`rotate(${p.turn} ${p.x} ${p.y})`} />)}
        </>
      );
    case "dosa":
      return (
        <>
          <circle cx="50" cy="50" r="36" fill="#4f8f45" />
          <path d="M50 14V86M50 34L24 26M50 50L18 48M50 66L26 74M50 34L76 26M50 50L82 48M50 66L74 74" stroke="#77b065" strokeWidth="1.2" fill="none" />
          <circle cx="33" cy="70" r="10" fill="#1f2f12" opacity=".35" /><circle cx="32" cy="68" r="10" fill="#fffdf3" /><circle cx="32" cy="68" r="6.5" fill="#e3ecc9" /><Leaf x={32} y={68} turn={50} />
          <circle cx="67" cy="72" r="10" fill="#1f2f12" opacity=".35" /><circle cx="66" cy="70" r="10" fill="#c4431c" /><path d="M60 67Q65 62 71 66" stroke="#ff9d6b" strokeWidth="2" strokeLinecap="round" fill="none" />
          <g transform="rotate(-18 50 45)">
            {/* A crisp roll: dark underside, golden top, brown lace, and the open end showing the filling. */}
            <rect x="13" y="37" width="76" height="25" rx="12" fill="#1f2f12" opacity=".4" />
            <rect x="12" y="31" width="76" height="26" rx="12.5" fill="#a85f1c" />
            <rect x="12" y="31" width="76" height="21" rx="10.5" fill={f.base} />
            <rect x="15" y="33" width="68" height="8" rx="4" fill="#ffd58a" opacity=".85" />
            {Array.from({ length: 26 }, (_, i) => <ellipse key={i} cx={r(18, 78)} cy={r(36, 53)} rx={r(1.6, 4.2)} ry={r(0.8, 1.7)} fill="#8a4510" opacity=".5" />)}
            <ellipse cx="84" cy="44" rx="5" ry="11" fill="#7a3d10" /><ellipse cx="84.5" cy="44" rx="3.4" ry="8" fill="#f2c64e" /><circle cx="84" cy="41" r="1.4" fill="#3f8a3a" /><circle cx="85" cy="47" r="1.3" fill="#b3321f" />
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
            <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.turn})`} fill={f.bits[i % f.bits.length]} stroke="#2a0a02" strokeOpacity=".22" strokeWidth=".8">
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

const BRASS = ["#fff3c4", "#d9a23c", "#8a5312", "#f3cf74"];
/** Polished brass, lit from the top left. */
const Metal = ({ id }: { id: string }) => (
  <linearGradient id={id} x1=".1" y1="0" x2=".9" y2="1">{BRASS.map((c, i) => <stop key={c} offset={[0, 0.34, 0.72, 1][i]} stopColor={c} />)}</linearGradient>
);

/** A brass bowl seen from above. Decorative: the dish name is always next to it as text. */
export function DishArt({ name, className = "" }: { name: string; className?: string }) {
  const id = useId();
  const recipe = RECIPES.find(([re]) => re.test(name))![1];
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={className}>
      <defs>
        <Metal id={`${id}m`} />
        {/* The side of the bowl puts the edge of the food in shadow, most at the top left. */}
        <radialGradient id={`${id}d`} cx=".55" cy=".56" r=".56"><stop offset=".62" stopColor="#2a0a02" stopOpacity="0" /><stop offset="1" stopColor="#2a0a02" stopOpacity=".62" /></radialGradient>
        <linearGradient id={`${id}g`} x1=".2" y1="0" x2=".6" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".5" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <ellipse cx="52.5" cy="55" rx="46" ry="44.5" fill="#2a0a02" opacity=".36" />
      <circle cx="50" cy="50" r="46" fill={`url(#${id}m)`} />
      <circle cx="50" cy="50" r="41.5" fill="#6b3c0c" />
      <g transform="translate(-6.9 -6.9) scale(1.138)"><Food recipe={recipe} name={name.replace(/ \((Regular|Large|Special|Combo)\)/, "")} /></g>
      <circle cx="50" cy="50" r="41" fill={`url(#${id}d)`} />
      <path d="M17 42A34 34 0 0 1 58 17Q36 24 17 42Z" fill={`url(#${id}g)`} />
      <circle cx="50" cy="50" r="45" fill="none" stroke="#fff6d6" strokeOpacity=".7" strokeWidth=".8" />
    </svg>
  );
}

// Where bowls sit on the plate, as % of its size: [x, y, width].
const PLACES: [number, number, number][][] = [
  [[50, 50, 60]],
  [[31, 50, 41], [69, 50, 41]],
  [[50, 29, 38], [30, 64, 38], [70, 64, 38]],
  [[32, 32, 35], [68, 32, 35], [32, 68, 35], [68, 68, 35]],
  [[50, 23, 31], [23.5, 43, 31], [76.5, 43, 31], [33, 74, 31], [67, 74, 31]],
  [[50, 50, 32], [50, 18, 28], [80.5, 40, 28], [69, 76, 28], [31, 76, 28], [19.5, 40, 28]],
];
/** The engraving on the rim. */
const RIM = Array.from({ length: 48 }, (_, i) => i * 7.5);

/** The cart, as a brass plate. Each new dish drops onto it. */
export function Thali({ dishes, className = "" }: { dishes: { key: string; name: string; quantity?: number }[]; className?: string }) {
  const id = useId();
  const shown = dishes.slice(0, 6);
  const places = PLACES[Math.max(shown.length, 1) - 1];
  return (
    <div aria-hidden data-plate className={`relative aspect-square ${className}`}>
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full">
        <defs>
          <Metal id={`${id}m`} />
          <radialGradient id={`${id}p`} cx=".34" cy=".26" r=".95"><stop offset="0" stopColor="#ffe9a8" /><stop offset=".45" stopColor="#dfa943" /><stop offset="1" stopColor="#9a5d17" /></radialGradient>
        </defs>
        <ellipse cx="104" cy="109" rx="95" ry="91" fill="#1d0208" opacity=".34" />
        <circle cx="100" cy="100" r="97" fill={`url(#${id}m)`} />
        <g fill="none" stroke="#7a4810" strokeOpacity=".55" strokeWidth=".9">{RIM.map((a) => <path key={a} d="M95.5 13.5Q100 4.5 104.5 13.5" transform={`rotate(${a} 100 100)`} />)}</g>
        <circle cx="100" cy="100" r="84.5" fill="#7a4810" />
        <circle cx="100" cy="101" r="83.5" fill={`url(#${id}p)`} />
        <path d="M30 78A74 74 0 0 1 92 27" fill="none" stroke="#fff8dc" strokeOpacity=".65" strokeWidth="3" strokeLinecap="round" />
        {!shown.length && (
          // An empty plate shows its engraved flower.
          <g fill="none" stroke="#7a4810" strokeOpacity=".5" strokeWidth="1.1">
            {RIM.filter((_, i) => i % 6 === 0).map((a) => <path key={a} d="M100 100Q78 66 100 42Q122 66 100 100Z" transform={`rotate(${a} 100 100)`} />)}
            {RIM.filter((_, i) => i % 6 === 3).map((a) => <path key={a} d="M100 48Q92 38 100 28Q108 38 100 48Z" transform={`rotate(${a} 100 100)`} />)}
            <circle cx="100" cy="100" r="9" fill="#c98d2e" /><circle cx="100" cy="100" r="73" />
          </g>
        )}
      </svg>
      {shown.map((d, i) => {
        const [x, y, w] = places[i];
        return (
          <div key={d.key} className="absolute -translate-x-1/2 -translate-y-1/2 transition-[left,top,width] duration-500" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%` }}>
            <div className="land" style={{ animationDelay: `${i * 70}ms` }}>
              <DishArt name={d.name} className="w-full" />
              {(d.quantity ?? 1) > 1 && <span className="absolute -top-1 -right-1 grid h-8 min-w-8 place-items-center rounded-full bg-wine px-1.5 text-base font-bold text-white tabular-nums">×{d.quantity}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

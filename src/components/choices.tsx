// Answers to Genie's question, as pictures where there is something to draw.
import { canDraw, DishArt, tintOf } from "./dish-art";
import { Shop } from "./side-panel";

/** A typical dish for answers that aren't a dish. All vegetarian, so they suit every profile. */
const TYPICAL: Record<string, string> = {
  "South Indian": "Masala Dosa", "North Indian": "Paneer Butter Masala", Biryani: "Veg Dum Biryani", Chinese: "Veg Hakka Noodles",
  "Street Food": "Pav Bhaji", Seafood: "Veg Thali (Coastal)", Healthy: "Quinoa Salad", Desserts: "Gulab Jamun",
  "Something spicy": "Schezwan Fried Rice", "Something light": "Idli Sambar",
};
const isRestaurant = (option: string) => / \d+$/.test(option); // every restaurant's name ends in its number
const isDecision = (option: string) => /^(yes|no)\b/i.test(option);

const dishFor = (option: string) => (isRestaurant(option) ? null : TYPICAL[option] ?? (canDraw(option) ? option : null));

function Picture({ option }: { option: string }) {
  const art = "mx-auto w-full max-w-28 transition-transform duration-300";
  if (isRestaurant(option)) return <Shop className={`${art} p-3`} />;
  const dish = dishFor(option);
  if (dish) return <DishArt name={dish} className={`${art} group-hover:rotate-12`} />;
  const amount = option.match(/₹\s?\d+|\d+(?= min)/)?.[0];
  if (!amount) return null;
  return <span aria-hidden className="grid flex-1 place-items-center font-display text-4xl font-extrabold tabular-nums">{amount}{!amount.startsWith("₹") && " min"}</span>;
}

/** True if there is a choice between answers that can be drawn. "Yes" and "No" stay plain buttons. */
export const hasPictures = (options: string[] = []) =>
  options.length > 1 && !options.some(isDecision) && options.some((o) => isRestaurant(o) || o in TYPICAL || canDraw(o));

export function Choices({ options, onChoose }: { options: string[]; onChoose: (option: string) => void }) {
  if (!hasPictures(options)) {
    return (
      <div className="flex flex-wrap gap-2.5">
        {options.map((o, i) => <button key={o} onClick={() => onChoose(o)} className={`btn px-5 py-3 text-lg ${isDecision(o) && i === 0 ? "btn-main" : "btn-quiet"}`}>{o}</button>)}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {options.map((o, i) => (
        <button key={o} onClick={() => onChoose(o)} style={{ ...tintOf(dishFor(o) ?? "Pav Bhaji"), animationDelay: `${i * 60}ms` }}
          className="tile rise group flex min-h-40 flex-col justify-end gap-2 p-3 text-center text-lg leading-tight font-semibold">
          <Picture option={o} />
          {o}
        </button>
      ))}
    </div>
  );
}

// Answers to Genie's question, as photos where there is one.
import { DishPhoto, hasPhoto } from "./dish-photo";
import { Shop } from "./side-panel";

/** A typical dish for answers that aren't a dish. All vegetarian, so they suit every profile. */
const TYPICAL: Record<string, string> = {
  "South Indian": "Masala Dosa", "North Indian": "Paneer Butter Masala", Biryani: "Veg Dum Biryani", Chinese: "Veg Hakka Noodles",
  "Street Food": "Pav Bhaji", Seafood: "Veg Thali (Coastal)", Healthy: "Quinoa Salad", Desserts: "Gulab Jamun",
  "Something spicy": "Schezwan Fried Rice", "Something light": "Idli Sambar",
};
const isRestaurant = (option: string) => / \d+$/.test(option); // every restaurant's name ends in its number
const isDecision = (option: string) => /^(yes|no)\b/i.test(option);

const dishFor = (option: string) => (isRestaurant(option) ? null : TYPICAL[option] ?? (hasPhoto(option) ? option : null));

function Picture({ option }: { option: string }) {
  const dish = dishFor(option);
  if (dish) return <DishPhoto name={dish} large className="size-full" />;
  if (isRestaurant(option)) return <span className="grid size-full place-items-center bg-tint"><Shop className="w-20" /></span>;
  const amount = option.match(/₹\s?\d+|\d+(?= min)/)?.[0];
  return <span aria-hidden className="title grid size-full place-items-center bg-tint text-3xl tabular-nums">{amount ?? "…"}{amount && !amount.startsWith("₹") && " min"}</span>;
}

/** True if there is a choice between answers that have a picture. "Yes" and "No" stay plain buttons. */
export const hasPictures = (options: string[] = []) =>
  options.length > 1 && !options.some(isDecision) && options.some((o) => isRestaurant(o) || o in TYPICAL || hasPhoto(o));

export function Choices({ options, onChoose }: { options: string[]; onChoose: (option: string) => void }) {
  if (!hasPictures(options)) {
    return (
      <div className="flex flex-wrap gap-2.5">
        {options.map((o, i) => <button key={o} onClick={() => onChoose(o)} className={`btn px-6 py-3.5 text-lg ${isDecision(o) && i === 0 ? "btn-main" : "btn-quiet"}`}>{o}</button>)}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {options.map((o, i) => (
        <button key={o} onClick={() => onChoose(o)} style={{ animationDelay: `${i * 60}ms` }} className="pick rise">
          <span className="block aspect-[4/3] overflow-hidden rounded-2xl"><Picture option={o} /></span>
          <span className="mt-2 block text-lg leading-tight font-bold">{o}</span>
        </button>
      ))}
    </div>
  );
}

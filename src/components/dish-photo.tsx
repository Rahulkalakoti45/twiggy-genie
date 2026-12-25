// A real photo for each of the 46 dishes on the menu (public/dishes, sources in data/PHOTOS.md).
// They show the kind of dish, not one restaurant's plate: the dataset has no photos.

/** Every dish with a photo. tests/photos.test.ts checks that the whole menu is covered. */
const DISHES = new Set(`crab-masala fish-fry prawn-curry veg-thali grilled-chicken-bowl millet-khichdi sprouts-chaat paneer-tikka-salad
hyderabadi-chicken-biryani quinoa-salad veg-dum-biryani gulab-jamun egg-biryani paneer-biryani mutton-biryani rasmalai mysore-masala-dosa rava-upma
masala-dosa veg-manchurian pav-bhaji bhel-puri medu-vada lemon-rice chilli-paneer veg-hakka-noodles fruit-custard chocolate-brownie chettinad-chicken
idli-sambar schezwan-fried-rice vada-pav dabeli chicken-kathi-roll kung-pao-chicken egg-fried-rice pani-puri peanut-chikki jeera-rice dal-makhani
paneer-butter-masala kadai-paneer chole-bhature aloo-paratha butter-chicken rogan-josh`.split(/\s+/));

/** "Masala Dosa (Large)" → "masala-dosa" */
const slug = (name: string) => name.replace(/\s*\(.*\)$/, "").trim().toLowerCase().replace(/[^a-z]+/g, "-");

export const hasPhoto = (name: string) => DISHES.has(slug(name));

/** Decorative: the dish name is always next to it as text. `large` for photos wider than about 160 px, `eager` for the first thing on a page. */
export function DishPhoto({ name, large = false, eager = false, className = "" }: { name: string; large?: boolean; eager?: boolean; className?: string }) {
  const file = hasPhoto(name) ? slug(name) : "veg-thali";
  // Files are already the right size, so Next's image service (which has a monthly limit) isn't needed.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/dishes/${file}${large ? "" : "-small"}.webp`} alt="" loading={eager ? "eager" : "lazy"} className={`bg-soft object-cover ${className}`} />;
}

/** One photo, or up to four of them side by side in the same frame. */
export function DishPhotos({ names, className = "" }: { names: string[]; className?: string }) {
  const shown = [...new Set(names)].slice(0, 4);
  return (
    <div data-plate className={`grid gap-1 overflow-hidden ${shown.length > 1 ? "grid-cols-2" : ""} ${shown.length > 2 ? "grid-rows-2" : ""} ${className}`}>
      {shown.map((name, i) => <DishPhoto key={name} name={name} large className={`rise size-full min-h-0 ${shown.length === 3 && i === 0 ? "row-span-2" : ""}`} />)}
    </div>
  );
}

/** A dish as a card: photo, name, and whatever the caller puts under it. */
export function DishCard({ name, children }: { name: string; children?: React.ReactNode }) {
  return (
    <>
      <span className="block aspect-[4/3] w-full overflow-hidden rounded-2xl"><DishPhoto name={name} large className="size-full" /></span>
      <span className="mt-2.5 block leading-snug font-bold">{name}</span>
      {children}
    </>
  );
}

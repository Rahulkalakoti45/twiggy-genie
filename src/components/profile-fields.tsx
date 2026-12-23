import { CITY_NAMES } from "@/lib/cities";
import { ALLERGENS, DIETS, type Diet } from "@/lib/validation";

export const DIET_LABEL: Record<Diet, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };
export const allergenLabel = (a: string) => a.replace("_", " ");

type Values = { diet: Diet; allergens: string[]; city: string; default_budget: number };

/** Diet, allergies, city and budget. Used by sign-up and by the profile editor. */
export function ProfileFields({ values }: { values?: Values }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-sm font-medium">
          Diet
          <select name="diet" defaultValue={values?.diet ?? "veg"} className="field">
            {DIETS.map((d) => <option key={d} value={d}>{DIET_LABEL[d]}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          City
          <select name="city" defaultValue={values?.city ?? "Bengaluru"} className="field">
            {CITY_NAMES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Allergies (never shown, never ordered)</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label key={a} className="cursor-pointer rounded-full border border-line bg-card px-3 py-1.5 text-sm has-checked:border-chilli has-checked:bg-chilli has-checked:text-white has-focus-visible:outline-2">
              <input type="checkbox" name="allergens" value={a} defaultChecked={values?.allergens.includes(a)} className="sr-only" />
              {allergenLabel(a)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block space-y-1 text-sm font-medium">
        Usual budget per order (₹)
        <input name="default_budget" type="number" min={1} max={100000} required defaultValue={values?.default_budget ?? 500} className="field" />
      </label>
    </>
  );
}

export function readProfile(form: FormData) {
  return {
    diet: form.get("diet") as Diet,
    city: form.get("city") as string,
    allergens: form.getAll("allergens") as string[],
    default_budget: Number(form.get("default_budget")),
  };
}

import { z } from "zod";
import { normalizeCity } from "./cities";

// Allergen names exactly as they appear in the dataset.
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

type Allergen = (typeof ALLERGENS)[number];
/** Other words for the dataset's allergens. A word can mean more than one. */
export const ALLERGEN_ALIASES: Record<string, Allergen[]> = {
  nut: ["tree_nut", "peanut"], // people say "nuts" for both, so avoid both
  nuts: ["tree_nut", "peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"], groundnuts: ["peanut"], penut: ["peanut"], penuts: ["peanut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  treenut: ["tree_nut"],
  cashew: ["tree_nut"], cashews: ["tree_nut"], almond: ["tree_nut"], almonds: ["tree_nut"], walnut: ["tree_nut"], walnuts: ["tree_nut"], pistachio: ["tree_nut"], pistachios: ["tree_nut"],
  milk: ["dairy"],
  lactose: ["dairy"],
  wheat: ["gluten"],
  eggs: ["egg"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"], crabs: ["shellfish"], lobster: ["shellfish"], seafood: ["shellfish"],
  soya: ["soy"],
  // Hindi and Telugu words in English letters, as people type them and as speech recognition writes them.
  moongfali: ["peanut"], mungfali: ["peanut"], mumfali: ["peanut"], palli: ["peanut"], pallilu: ["peanut"], verusenaga: ["peanut"],
  kaju: ["tree_nut"], badam: ["tree_nut"], jeedipappu: ["tree_nut"],
  doodh: ["dairy"], dudh: ["dairy"], paalu: ["dairy"],
  anda: ["egg"], ande: ["egg"], guddu: ["egg"], gudlu: ["egg"],
  jhinga: ["shellfish"], royyalu: ["shellfish"], gehu: ["gluten"], godhuma: ["gluten"],
};

/** Turns a list like ["Peanuts", "milk"] into dataset names, without repeats. ["none"] means no allergies. Unknown ones are rejected. */
export const allergensSchema = z
  .array(z.string())
  .transform((list) => [...new Set(list.map((s) => s.trim().toLowerCase().replace(/[-\s]+/g, " ")).filter((s) => s && s !== "none").flatMap((s) => ALLERGEN_ALIASES[s] ?? [s]))])
  .pipe(z.array(z.enum(ALLERGENS)));

/** "Veg", "non-veg" and "NonVeg" all work. */
export const dietSchema = z.string().transform((s) => s.toLowerCase().replace(/[^a-z]/g, "")).pipe(z.enum(DIETS));

const citySchema = z
  .string()
  .transform((s, ctx) => {
    const city = normalizeCity(s);
    if (!city) {
      ctx.addIssue({ code: "custom", message: "We deliver only in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune" });
      return z.NEVER;
    }
    return city;
  });

// Body of POST /api/eval/token (shape fixed by the problem statement).
export const evalProfileSchema = z.object({
  diet: dietSchema,
  allergens: allergensSchema.nullish().transform((list) => list ?? []),
  city: citySchema,
  budget: z.coerce.number().transform(Math.floor).pipe(z.number().int().positive().max(100000)).default(500),
});

export const signupSchema = z.object({
  email: z.email().transform((s) => s.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().trim().min(1).max(100),
  diet: z.enum(DIETS).default("nonveg"),
  allergens: allergensSchema.default([]),
  city: citySchema,
  address: z.string().trim().max(300).default(""),
  default_budget: z.number().int().positive().max(100000).default(500),
});

export const loginSchema = z.object({
  email: z.email().transform((s) => s.toLowerCase()),
  password: z.string().min(1),
});

// No .default() here on purpose: in Zod 4, `.partial()` still applies defaults, so deriving
// this from signupSchema made "update my city" silently reset diet to nonveg and wipe allergens.
export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  diet: z.enum(DIETS).optional(),
  allergens: allergensSchema.optional(),
  city: citySchema.optional(),
  address: z.string().trim().max(300).optional(),
  default_budget: z.number().int().positive().max(100000).optional(),
});

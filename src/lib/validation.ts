import { z } from "zod";
import { normalizeCity } from "./cities";

// Allergen names exactly as they appear in the dataset.
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGEN_ALIASES: Record<string, (typeof ALLERGENS)[number]> = {
  peanuts: "peanut",
  groundnut: "peanut",
  nuts: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  milk: "dairy",
  lactose: "dairy",
  wheat: "gluten",
  eggs: "egg",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  soya: "soy",
};

/** Normalise free-text allergens ("Peanuts", "milk") to dataset names. Unknown ones are rejected. */
export const allergenSchema = z
  .string()
  .transform((s) => s.trim().toLowerCase())
  .transform((s) => ALLERGEN_ALIASES[s] ?? s)
  .pipe(z.enum(ALLERGENS));

export const citySchema = z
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
  diet: z.enum(DIETS),
  allergens: z.array(allergenSchema).default([]),
  city: citySchema,
  budget: z.number().int().positive().max(100000).default(500),
});

export const signupSchema = z.object({
  email: z.email().transform((s) => s.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().trim().min(1).max(100),
  diet: z.enum(DIETS).default("nonveg"),
  allergens: z.array(allergenSchema).default([]),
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
  allergens: z.array(allergenSchema).optional(),
  city: citySchema.optional(),
  address: z.string().trim().max(300).optional(),
  default_budget: z.number().int().positive().max(100000).optional(),
});

// The 6 cities in the dataset, with a default delivery point (city centre).
// Used when a user gives only a city (e.g. the eval token endpoint).
export const CITIES = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, address: "MG Road, Bengaluru" },
  Mumbai: { lat: 19.076, lng: 72.8777, address: "Bandra West, Mumbai" },
  Delhi: { lat: 28.6139, lng: 77.209, address: "Connaught Place, Delhi" },
  Hyderabad: { lat: 17.385, lng: 78.4867, address: "Banjara Hills, Hyderabad" },
  Chennai: { lat: 13.0827, lng: 80.2707, address: "T. Nagar, Chennai" },
  Pune: { lat: 18.5204, lng: 73.8567, address: "Koregaon Park, Pune" },
} as const;

export type City = keyof typeof CITIES;
export const CITY_NAMES = Object.keys(CITIES) as City[];

const ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  blr: "Bengaluru",
  bombay: "Mumbai",
  mumbai: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
};

/** "bangalore" -> "Bengaluru"; returns null for cities we don't serve. */
export function normalizeCity(input: string): City | null {
  return ALIASES[input.trim().toLowerCase()] ?? null;
}

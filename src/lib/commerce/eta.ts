// Delivery ETA = prep time + travel time (problem statement M2).
// Travel time comes from the straight-line (haversine) distance between the restaurant
// and the user's delivery point, at an average city riding speed.

export const AVG_SPEED_KMH = 20; // typical Indian city two-wheeler speed incl. traffic

type Point = { lat: number; lng: number };

/** Great-circle distance in km. */
export function distanceKm(a: Point, b: Point): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function travelMinutes(km: number): number {
  return Math.ceil((km / AVG_SPEED_KMH) * 60);
}

/** ETA for one dish, or for an order (pass the slowest dish's prep time: dishes cook in parallel). */
export function etaMinutes(prepMinutes: number, km: number): number {
  return prepMinutes + travelMinutes(km);
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

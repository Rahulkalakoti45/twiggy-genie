// Creates the test logins listed in the README through the public signup API.
// Usage: npm run demo:users   (BASE_URL=https://… for the live site). Safe to re-run.
const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = "twiggy-demo-2026"; // public on purpose: these accounts hold nothing real

const USERS = [
  { email: "veg@twiggy.example", name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", default_budget: 500 },
  { email: "jain@twiggy.example", name: "Mehul", diet: "jain", allergens: [], city: "Mumbai", default_budget: 400 },
  { email: "nonveg@twiggy.example", name: "Farah", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", default_budget: 800 },
];

async function main() {
  for (const u of USERS) {
    const res = await fetch(`${BASE}/api/auth/signup`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...u, password: PASSWORD }),
    });
    if (res.status !== 201 && res.status !== 409) throw new Error(`${u.email}: ${res.status} ${await res.text()}`);
    console.log(`${res.status === 201 ? "✓ created" : "· exists "} ${u.email}`);
  }
}
main().catch((err) => { console.error(err); process.exit(1); });

export {}; // makes this file a module, so its names don't clash with other scripts

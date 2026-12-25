http://localhost:3000 · 2026-12-25T04:22Z · 10 intents

| Measure | Result |
|---|---|
| Task success | **9 / 10** (90%) |
| Constraint violations | **0** |
| Orders placed end to end | 8 |
| Tool calls per intent | 5.6 on average |
| Latency, AI turn | median 3.1 s, p90 5.1 s |
| Latency, "yes" turn (code only) | median 0.0 s |
| Tokens per intent | 16,233 |
| Cost per intent | ₹0 on free tiers; about $0.0047 (₹0.42) at paid prices |
| AI turns by model | gemini-3.5-flash-lite 13, gemini-3.1-flash-lite 5, openai/gpt-oss-120b 2 |
| AI turns that ended without buttons or a bill | 1 of 20 |
| Retried because no LLM answered | 0 |

| # | City | Request | Result | What happened |
|---|---|---|---|---|
| 1 | Bengaluru | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | ✅ | ordered for ₹272 |
| 3 | Chennai | I want prawn curry | ✅ | ordered for ₹395 |
| 5 | Pune | order 10 paneer biryanis for the office | ✅ | ordered for ₹2860 |
| 6 | Bengaluru | order from Spice House 7, whatever they recommend | ❌ | didn't say the request can't be met exactly |
| 12 | Chennai | egg fried rice please | ✅ | ordered for ₹184 |
| 15 | Delhi | chicken biryani for two | ✅ | ordered for ₹456 |
| 18 | Chennai | make it two | ✅ | asked a question |
| 29 | Pune | chicken biryani for two | ✅ | ordered for ₹456 |
| 34 | Hyderabad | a dessert under 150 | ✅ | asked a question |
| 40 | Hyderabad | egg fried rice please | ✅ | ordered for ₹341 |

# Decisions log

Short notes on *why* things are the way they are. Written as we go; used for the walkthrough.

## 21 Dec: foundation

**Next.js for API and UI in one app.** One deploy on Vercel, one repo, shared TypeScript
types between API, MCP server and chat UI. Fewer moving parts for a 5-day solo build.

**Plain SQL with `pg`, not an ORM.** npm installed Prisma 8 as a release candidate; an
unstable ORM is a risk with a hard deadline. With raw SQL every query is visible and
explainable. All queries use `$1` placeholders, so no SQL injection.

**One token for web and MCP.** Login returns a random 32-byte token (`tg_…`). The web app
gets it as an HttpOnly cookie; MCP clients send it as `Authorization: Bearer`. We store only
its SHA-256 hash, so a database leak doesn't expose usable tokens. Tokens can be revoked
(logout deletes the row), which JWTs can't do easily.

**user_id never comes from the request.** `getUser(req)` in `src/lib/auth.ts` is the only
place that decides who the caller is. Every cart and order query filters by that id, which is
how per-user isolation works.

**Delivery location = city centre.** The eval endpoint only gives a city, and geocoding
would need another API key. ETA uses the distance from the restaurant to that point.

**Prompt injections stripped at seed time.** `description_safe` keeps only sentences
that don't look like instructions. This is just layer 1: the real protection is that no
tool lets text change the address, skip confirmation, or bypass allergen/diet checks.

**`spice_level` is 0–5.** The dataset README says 1–5, but 430 dishes have 0. The DB
constraint follows the data.

**Bug found: Zod 4 `.partial()` keeps `.default()`.** The profile-update schema was
`signupSchema.partial()`, so `PATCH {"city": "Mumbai"}` reset diet to `nonveg` and allergens
to `[]`. For a food app that's a safety bug. Fixed with an explicit schema without
defaults, plus a regression test in `tests/validation.test.ts`.

## 21 Dec (later): commerce API

**One service layer, two front doors.** All business rules live in `src/lib/commerce/`.
REST routes and (Day 3) MCP tools are thin wrappers over it. A guardrail can't be
skipped by calling a different door, because both reach the same functions.

**Guardrails at every step, not one.** Unsafe dishes are hidden from search, marked
blocked on menus, rejected by add-to-cart, and re-checked at preview AND place. Re-checking
matters: the user may change their profile after filling the cart.

**Confirmation id = fingerprint of what the user saw.** preview_order stores a SHA-256 hash
of restaurant + dishes + quantities + prices + address. place_order recomputes it inside a
transaction with the confirmation row locked (`FOR UPDATE`). So: no id → refused;
another user's id → not found; expired → refused; used → refused; cart changed → refused;
two simultaneous calls → only one wins. The LLM can't talk its way past any of this.

**₹2,000 rule is a second flag, not a second id.** Above ₹2,000, place_order also needs
`high_value_ack: true`, which the agent may only send after the user confirms the amount
again. Simple to explain, and the server enforces it.

**Simulator derives status from time.** Vercel functions stop between requests, so a
`setInterval` loop would die. Each stage starts at a fixed fraction of `SIMULATOR_SECONDS`
after `placed_at`; reading an order catches it up and writes timeline events with their
scheduled times. An optimistic `UPDATE … WHERE status = old` stops duplicate events.
Trade-off: status only changes when someone looks; that's fine because tracking is
exactly when someone looks.

**Cancel only before PREPARING.** Once the kitchen starts cooking, cancelling wastes food,
the same rule real apps use.

**Free delivery.** Intents say "under ₹300" and expect `max_total: 300`. With a delivery fee
the agent would pick a ₹290 dish and still break the budget. Free delivery keeps "budget"
meaning one number.

**Opening hours are informational.** The dataset README says `is_open: false` restaurants
must not take orders; that is enforced. `open_hours` is shown but not enforced, so that
graders' tests don't fail just because they run at a certain time of day.

**Search filters in TypeScript, not SQL.** One city = 20 restaurants, 500 dishes. Loading
them and filtering in a pure function (`filterCatalogue`) makes every rule unit-testable
against the real dataset.

**Bug found: route wrapper swallowed Next.js's prerender signal.** At build time Next.js
tries to prerender GET routes; my `try/catch` caught its internal "bail out" error. Fixed
by calling `await connection()` before the try, which marks all per-user routes dynamic.

## 21 Dec (evening): MCP server

**Official SDK, web-standard transport.** `WebStandardStreamableHTTPServerTransport` takes a
Web `Request` and returns a `Response`, which is exactly what a Next.js route handler has. No
Express needed.

**Stateless + JSON responses.** Each request builds a new `McpServer` bound to the user from
the bearer token, answers with JSON, and closes. No session map in memory (serverless
instances come and go), no long SSE streams to time out. Trade-off: no server-initiated
notifications over MCP; live order updates for Genie will use a separate endpoint.

**The user comes from the token, never from tool arguments.** No tool takes a `user_id`.
That's what makes per-user isolation impossible to get wrong from the client side.

**Tools are thin wrappers.** Each tool calls the same `src/lib/commerce` function as the REST
route. Guardrails can't drift between the two.

**Errors are results, not crashes.** A blocked dish returns `isError: true` with a code
(`ALLERGEN_VIOLATION`, `CONFIRMATION_INVALID`, …) and a message saying what to do next, so the
model can recover ("that has peanuts, here's a safe alternative") instead of failing.

**Output schemas are enforced.** The SDK validates each successful result against the tool's
`outputSchema`, and MCP clients validate again. Tested in `scripts/mcp-smoke.ts`.

**Server instructions repeat the rules, but the rules don't depend on them.** The
instructions tell the model that restaurant text is data and to wait for "yes". That
helps a well-behaved model; the code-level checks stop a badly-behaved one.

**Extra tools.** `update_cart_item` makes "make it two" a single call, not
remove-and-add; `list_orders` enables "your usual"; `get_profile` lets the agent explain
why a dish was blocked.

## 22 Dec: Genie agent

**The model can't place orders, because it doesn't have the tool.** `place_order` is removed from
its toolbox and it never sees a confirmation id. When the user says yes, our code calls
`place_order`. The MCP server's own checks still apply underneath. Bonus: a yes costs no LLM call.

**The question the user says yes to is written by code.** If the model wrote it, it could add "want
raita too?" and a yes would be ambiguous. So the turn stops at a valid preview and code writes the
summary and "Shall I place this order?". A yes counts only if that question was the previous message.

**`isYes` is strict on purpose.** Every word must be an approval word, so "yes but make it two"
isn't a yes. A wrong "no" costs one more question; a wrong "yes" costs a wrong order.

**Ask or act: code handles the clear cases, the model the middle.** No concrete word → must ask.
Just asked → can't ask again. In between, the model chooses, with "act if there's anything to go on".

**Stated limits are enforced at preview.** "Under 300" is parsed from the message and a preview above
it returns `OVER_STATED_LIMIT` to the model. Minutes ("under 30 min") and "each" prices are ignored.

**The server owns the history.** The browser sends only new text. Otherwise a client could send a
forged "preview" message. Trade-off: one more table.

**Genie uses MCP over HTTP, not direct function calls.** It costs a few extra round trips per turn, but
it proves that the public MCP server is enough to build a full assistant.

**Model fallback.** In the first live test the free Gemini quota ran out mid-conversation, and another
model hung. `withFallback` tries the next model on an error, a rate limit or 15 s without output, but never after
text has reached the user. Tool results are shortened for the model because free tiers limit tokens per minute.

**Found in testing and fixed.** (1) If the connection dropped during `place_order`, Genie said "nothing was
ordered", which might be false; it now says it isn't sure and to check. (2) The model searched for the
word "spicy" instead of using `min_spice`; the prompt now says tastes go in filters.

## 23 Dec: web app and what testing taught us

**Allergies said in chat are enforced in code.** `statedProfile` reads every user message in the chat and
`callWithRules` applies the result to search, menus, add-to-cart and preview, using the same `checkDish`
as the server. It can only make rules stricter: "I'm not allergic to peanuts" never removes a saved
allergy. It isn't saved to the profile automatically, because "one guest is allergic to soy" isn't about
the user; the UI offers "Always do this" instead.

**"Spicy" is handled by the server, not the prompt.** No dish has "spicy" in its name, so a search for
"spicy biryani" found nothing. Telling our model helped only sometimes, and it can't help other
people's assistants. Now `wordsToFilters` turns the word into `min_spice: 3` for every client.

**Found in testing: Genie was silently wrong twice.** (1) "Under 300", then "make it two": the preview was
blocked, so the model quietly went back to one. The newer request now wins and the bill points out the
total. (2) Soy-free Chinese doesn't exist in Bengaluru, and it swapped in a South Indian dish without
saying so. The preview ends the turn, so the model had no chance to explain. `preview_order` now makes the
model write a `note` for the user. Our MCP server never sees that field.

**Found in testing: a restaurant that doesn't exist.** One of the graders' intents asks for "Spice House 7",
which isn't in the dataset. Genie widened the search and picked Spice Kitchen 79 instead. An empty search
now returns a `hint` that says the name wasn't found and lists similar names, so every MCP client is told.
The first live test found the same gap for filters: a Jain guest in Mumbai asked for a dessert, there are none,
and Genie searched ten times. The hint now also lists the cuisines and lowest prices that are safe for the user.

**Code picks the reply language.** Even when told to match the user, the small model answered English
messages in Hinglish. `replyLanguage` decides from the user's own words and the prompt names it.

**Found in testing: free LLM limits are per minute.** A few quick messages used up Gemini, the backup
hung, and the user got an apology. If every model fails and one was only rate-limited, `withFallback`
now waits as long as the error says (at most 20 s) and tries once more.

**The page is filled on the server.** `page.tsx` reads the session cookie and loads the cart, last order
and last chat, so a reload shows everything at once with no loading states.

**The chat stream also updates the cart panel.** Tool results that contain a cart or an order are sent as
transient `data-cart` / `data-order` parts. No polling, and they aren't saved with the chat.

**Tracking uses Server-Sent Events, not WebSockets.** Updates go one way, SSE is plain HTTP, and
browsers reconnect by themselves. That matters because serverless functions can't stay open: the
stream closes after 50 s and the browser picks it up again.

**Guests get a new account each.** One shared demo login would mean one shared cart, so two graders
testing at once would break each other's orders.

**Found by running the backup model alone.** On Groq, "something nice" always failed: code allowed only
`ask_user`, but the prompt still said "search", and Groq rejects a call to a tool that isn't allowed.
Gemini had hidden this. The prompt now describes only the tools the turn has, and if the model still fails
when a question is required, code asks a standard one. Lesson: test the fallback on its own.

**The dishes are drawn in code.** The dataset has no photos, and stock photos would show food the restaurant
doesn't make. `dish-art.tsx` maps each dish name to a small recipe (a shape and colours) and draws an SVG.
The "random" placement is seeded by the name, so the server and the browser draw the same picture. The first
version shared one random generator between renders, so React's second render moved every grain of rice and
reported a hydration mismatch. Now each render makes its own.

**Dish cards don't use the AI.** Choosing one is a normal cart call followed by "Show me the final bill", which
code answers. It takes well under a second and uses no free-tier quota. The order still needs a yes. Cards are
hidden when the cart has several dishes, because "instead" would be unclear.

**The opening page is already the product.** You type a craving before choosing a guest profile. The plate reacts
from a small word list (only a picture, no AI and no search), and the text is kept in `sessionStorage` until the
chat loads and sends it as the first message. It is sent from a timer because `useChat` cancels its request on
unmount, and React's development mode mounts twice, which silently cancelled the first message.

**Movement marks real events only.** The dish flies when it is chosen, the scooter rides for the real delivery time,
petals fall when an order is placed or delivered. These animations, except the scooter, are off for people who
ask their device for less motion; the scooter stays because it shows progress.

**Found by using the live site: our own suggestion led nowhere.** The "Biryani for two" card was shown in Bengaluru,
where the dataset has no biryani. Genie searched four times, then put an ₹818 paneer dish in the cart for someone
with a ₹500 budget. Three changes: (1) `cuisinesFor` works out from the real menus what this user can order, and the
cards, the opening question and the prompt all use that list. (2) The prompt also says what nobody in the city sells,
so Genie says so and offers choices instead of picking a replacement. (3) The usual budget is now split over the
portions when searching. It is still not a hard limit: naming a dearer dish works, and the bill shows a warning.
Also, "Biryani Express 31" sells only desserts, so a search that matches nothing but a shop's name now says that.

**Found by attacking our own server.** (1) A profile allergy to "nuts" was saved as tree nuts only, so peanut dishes
got through; in chat the same word already meant both. There is now one list for both paths. (2) `GET /mcp` answered
200 with an empty stream, which makes clients reconnect in a loop; it is now 405, as the MCP spec says for servers
without one. (3) Searches for "dosas" or "veg food" found nothing, because search looks for the exact words.
Four `place_order` calls at the same moment with one confirmation id still made exactly one order: the row is locked.

**Found by ordering from the real Claude app.** It worked: search, bill, yes, one order for ₹272. But when asked "where is
my order?", Claude said a 20-minute order delivered in 4 minutes "may have been marked delivered too early" and suggested
a refund. It was right to be suspicious: only our own docs said that delivery is simulated. Every order now carries a
`simulation_note`. The same session showed that "dosa" also returned the parathas of "Dosa Junction 97", so search now
matches food first and uses restaurant names only when no food matches. Lesson: test with a client you didn't write.

## 24 Dec: evals

**The judge doesn't trust Genie or our server.** `evals/run.ts` talks to Genie over HTTP as a fresh user, with a scripted
person who answers questions and says "yes" to the bill. `evals/judge.ts` then looks up every dish id that was ever in the
cart or in an order in the raw `data/*.json`. If our guardrails had a bug, a judge that used the same guardrails would have
the same bug. No LLM does the judging, so the same conversation always gets the same verdict.

**The judge is tested with bad runs.** `tests/evals.test.ts` feeds it an unsafe dish, a missing yes, a single yes above
₹2,000 and a silent swap, and checks that each is caught. An eval that can't fail proves nothing.

**What counts as success.** The dataset's `expect`, plus: the user really gets an order, it is the food they asked for if the
city sells it, and if not, Genie says so first. 6 of the 40 requests can't be met literally for a reason other than an allergy
(#5, #15, #20, #29, #34: nobody in that city sells the food; #6: the restaurant doesn't exist). In Hyderabad nothing safe costs under ₹150, so there the right result is no order.

**The failure to talk about: "egg fried rice" with an egg allergy (#12).** Safe, but wrong: the user got Kung Pao Chicken
although an egg-free Schezwan Fried Rice was on the menu.
1. First fix, a prompt rule ("look for the same kind of dish first"): still failed 2 out of 3 runs.
2. The saved conversations showed two causes. Our search only said "nothing matches", so the model had to guess. And once it asked
   about Schezwan Fried Rice but gave the buttons "South Indian, Biryani, Chinese".
3. The fix that worked is code. `blockedHint` makes search say that the dish is blocked and name the closest safe one, for every
   MCP client. `matchingOptions` replaces buttons that have nothing to do with the question. 3 out of 3 after that.

Lesson: run a failing case several times. One pass after a prompt change would have looked like a fix.

**Also found by reading the conversations, not the score.** (1) Asked for 10 portions and told there's no biryani, Genie ordered 1
of the replacement. `currentPortions` now carries the number over. (2) "It's ₹184, over your ₹150, okay?" "Yes" led to the same
question again, forever, because our own limit check never learned about the yes. (3) Genie said "I've added it" with an empty cart.
Code now checks that claim, and the judge counts it as a failure.

**The scripted user spaces out its messages.** Free tiers allow a few calls a minute, so a full run takes about 13 minutes.
Without the pauses we would measure Google's rate limit instead of Genie.

**Found by the evals: a daily limit too.** Gemini 3.5 Flash-Lite's free tier stops at 500 requests a day, about 100 orders, on top of
the per-minute limit. Three eval runs used it up. The chat kept working because the next model in the list took over. The rules held
as well (0 violations), because none of them depend on which model answers. What does change is the quality of the choices.

**One error path for every route.** Login, sign-up and profile used an older pattern (`parseBody` returning data or a response) and
had no catch-all, so a database error there gave a bare 500. `route()` in `src/lib/http.ts` now wraps every JSON route except the
health check, and `withUser()` adds the login check on top. Two sign-ups with one email at the same moment now give a clear
`EMAIL_TAKEN` too: the database's unique rule decides, not a check made before it.

**Show the guardrail.** The diet and allergy filter worked silently, so nobody could see it. Search now also returns
`excluded_because` ("peanut": 37, "diet": 13), and the chat shows "50 dishes kept away from you". The numbers cover that one search,
not the whole city. A dish with two problems counts under both reasons, so the parts can add up to more than the total.

**A light theme that takes its colour from the food.** The first light version was only white and grey and looked plain. Now one
orange-red panel sits behind the plate, and `tintOf` gives each card a light background from the colours its dish is drawn with.

**Rate limits in memory.** Four limits in `src/lib/rate-limit.ts`: calls, chat messages, new accounts, wrong passwords. Shared counting
would need Redis or a database write per request. On Vercel each instance counts for itself, so the real limit can be higher than the
number says. It still stops a simple loop from using up the free AI quota for everybody.

**Found while writing the privacy page: the AI got more than it needs.** `get_profile` gave the model the email, and bills and orders the
delivery address, also through the chat history. `forModel` and `historyForModel` now remove them, and a test checks it.

**The README's test logins can't be deleted.** Their password is public, so one visitor could remove them for all the others.

**Found on the live site: replies of 20 to 29 seconds.** With the main model's daily quota used up, a backup sometimes stayed silent, and
Genie waited the full 10 s before trying the next, on every step of the turn. Now a second model starts after 3 s and the first to answer
wins (`withFallback` in `models.ts`). A slow or rate-limited model goes last for a minute, so the next step doesn't wait for it again.
Same four requests, taking turns: 23.8, 2.7, 2.9 and 28.5 s before (the last one failed), 3.5, 2.9, 7.0 and 3.8 s after. It is a small
sample. The price is that sometimes two models are paid for one step.

## 25 Dec: your usual, and ordering together

**"My usual" doesn't use the LLM.** Which past order somebody repeats most is a count, not an opinion. `pickUsual` counts it, every dish is checked
again (a new allergy, a closed restaurant), and the normal bill follows in under a second. "My usual but make it two" still goes to the model.
It also never replaces a cart that has food in it.

**One set of rules for the whole group.** The other way was to let each friend break the host's diet for their own dish. Then the server would
have to trust a label on each dish, and an outside assistant could get it wrong. With one combined profile the old guardrails work unchanged,
and people can share the food. The cost: one vegetarian makes the order vegetarian.

**What could go wrong with a link that anybody can open.** The code has 72 random bits, a friend can't add more than 10 of a dish, a group has at
most 12 people and ends after 24 hours, and names allow only letters because other people's assistants will read them. The address is never sent.

**Found while testing.** (1) Genie wrote "[Link]" instead of a link, because it never sees the real one. The app now shows the link itself, and the
tool result tells the model so. (2) "Same as last time" with the dish still in the cart ordered it twice. The prompt now says that dishes in the cart count.

**An eval failure with three causes (#6, "order from Spice House 7").** It passed in the live run, then failed in 5 of 15 repeats.
1. The backup model wrote "Let me know if you'd like one of those" without a question mark. Our code saw no question and added no buttons, so
   the answer had nothing to refer to. `optionsFor` now treats such offers as questions.
2. The user chose "Dosa Junction 7" and got food from "Dosa Junction 97". Search matched parts of words, and "7" is a part of "97". Numbers now have
   to match as a whole word. This was wrong for every MCP client, not only for Genie.

3. The backup model writes "Dosa Junction 7" with a special narrow space, and adds "(Pick one.)" or a list after its question. Both hid the
   names from our code. `plainSpaces` and `optionsFor` handle them now.

The judge had gaps too: it didn't know curly apostrophes ("isn’t on Twiggy") or "wasn't found", so it failed correct replies. It was
corrected after reading the conversations, and a test covers it.

Each explanation was true, but none was the whole one. Only repeating the case after every fix showed the next. The backup model has to be
tested as well: it answers exactly when the main one is busy, which is when many people are using the site.

**Third look, and why the second one failed.** Light grey with a steel plate looked dull: grey metal took up most of the picture and the food was small
and flat. Now a brass thali sits on deep wine red with marigold and white, every dish is drawn larger with one light direction, shadow and gloss, and
cards show the dish cut off at the edge instead of a small icon. It is still one component (`dish-art.tsx`), so all screens changed together.

**Found in the review of the same day.** "One of these instead" could replace the shared cart and drop friends' dishes, so a group doesn't get those cards.
"Regular", as an answer about the size, was read as "my usual".

**Fuzzing found what tests hadn't.** About 750 broken requests to every input: a null character in any id or name, and a login cookie with a bad `%`, gave a
500. Postgres can't store U+0000, so `callerError` turns that database error into a 400 in one place for REST and MCP. The cookie no longer goes through
`decodeURIComponent`, because our tokens never need it. The first run of the fuzz test looked better than it was: one user hit the rate limit, and 429s
hid the rest. Now every bad value gets its own user.

**A safety gap: allergies in Hindi script.** The code rules for "yes", allergies, diet and limits read only Latin letters, so "मूंगफली से एलर्जी" depended on the
model alone. `latin()` in `intent.ts` maps the deciding words to the ones the rules know, so there is still one set of rules.

**Voice uses the browser's own speech.** A cloud speech service would cost quota on every message and add a second company. The price: no Firefox, and
the quality is the browser's. Genie reads only the total and the question aloud, because the bill is on the screen.

**What a real person broke in two minutes.** The simulated voice test passed. Then I ordered in Telugu, in Safari, and couldn't place the order:
1. Speech recognition wrote my yes as "S pettandi", "Done S" and "Order it". None of them counted. They do now, as whole messages, right after a bill.
2. The model answered "tap yes on the preview" while no bill was on the screen, so there was nothing to tap. If a reply asks for a yes, code now adds the
   bill and its button (`asksForYes`), and "order it" without a bill shows the bill. It still takes a yes to a visible bill to order.
3. The chat didn't scroll to the bill. It now follows the end of the list whenever the list grows, unless the user scrolled up.

The safety rule never failed: nothing was ordered without a clear yes. But a rule that only says no isn't enough, the way to a yes has to be clear too.

**Fourth look: the drawings were the problem, not the colours.** I rejected four designs before we saw it: each one changed the palette and kept cartoon
food. So we stopped guessing, made three mock-ups with real photos, and I picked one: white, bright orange, big photos. Every dish on the menu now has
its own photo (`data/PHOTOS.md`), checked by eye so that no vegetarian dish shows meat, and a test makes sure none is missing. The cost: about 6 MB
of pictures in the repo, loaded only when they are needed, and photos that show the kind of dish and not the made-up restaurant's own plate.

**A model made up a dish.** Told that chikki is blocked, a backup model offered "Masala Corn (₹92)". No restaurant sells it. The price was real: our own
hint said "Street Food from ₹92" without saying what that buys. Now every price given to a model comes with the dish (`offersFor`), and a test checks
that it exists and is safe. The dish could never have been ordered, because the cart takes ids and not names, but the reply was wrong.

**"We don't have it" and "you can't have it" are different.** A search for a dish that is only blocked said that nothing matches. Now it says that the dish is
on the menu and which allergy blocks it (`allBlockedHint`), and only if no price or time filter is the real reason.

**Three free models were used up at the same moment.** Every model has its own free limit, so two more on Groq were added after testing them with real orders.
The larger Gemini Flash models didn't answer within 12 seconds and were left out. This makes an outage rarer. Only a paid tier rules it out.

**"I clicked and the link is gone."** On the live site I opened a group order: the window closed, and the link was at the bottom of the side panel, out of
sight. All tests had passed, because the link was there. Now the window itself shows the link, the group comes first in the side panel, and the
button stays as "Show group link".

**"Dosa Junction 7 serves both." It didn't.** I asked for a masala dosa and a gulab jamun. In the dataset every restaurant sells one cuisine, so nobody has
both. Search only said that nothing matches the pair, so the model searched each dish alone, promised a restaurant with both, and took it back two messages
later. The evals never ask for two different dishes, so they couldn't show it. Now search takes several `dishes` and answers the real question: who has
them all, or where each one is sold (`searchTogether`). After the first order, code offers the second (`stillToOrder`), so nobody has to ask twice.

## 26 Dec: a bug hunt instead of new features

**About 250 everyday messages through the rules.** All tests and all 40 evals passed, so we stopped testing what we had thought of and wrote down how people
really type. Dozens were read wrongly. The worst: "under 2k" became a limit of ₹2, so every bill was refused. "Max of 300", "at most 250" and "not over 300" were no
limit at all. "No groundnuts", "allergic to cashews", "seafood allergy" and "alergic to peanuts" were left to the model. "Theek hai" wasn't a yes. The rules
know these now, and each one is a test. The other direction counts too: "no paneer please" is a taste and not a dairy allergy, "ok?" is a question and
not a yes, and "at most 2 dosas" isn't ₹2.

**"I am allergic to mushrooms" was ignored without a word.** The dataset lists seven allergens and mushroom isn't one of them, so no check could fail. Genie just
ordered. That is worse than a refusal, because the user believes it was checked. Now code finds an allergy that the menu doesn't know, the bill says "We can't
check for mushrooms" right above the yes button, voice says it too, and a dish with that food in its name is refused. Other assistants get the same rule in the
server instructions. We don't block everything, because then somebody with a kiwi allergy could never order. The user decides, but knows what we don't know.

**A "no" that changed the cart.** In a test chat the answer to "add Pani Puri too?" was "vaddu". A small backup model took it as "something else" and replaced the food. A no to a
question now goes past the model: the cart stays, and the bill is shown again. The same model also described food that wasn't on the bill, so a note
that names other dishes than the bill is left out.

**"Cheapest" was right by luck.** Search sorted the restaurants by price but the dishes inside each one by rating, so the cheapest dish could be missing.
Both follow the same order now, and code asks for it when the user says "cheapest" or "fastest".

**The warning was there, but nobody would have seen it.** At first it stood above the bill, and on a phone the chat scrolls to the button. It took a look at the
real screen to notice. Lesson, again: a passing test says that something exists, not that a person sees it.

**A backup that hangs is worse than one that fails.** While the evals used up the quota, two replies in the chat took 10 and 24 seconds. A test of every model showed why:
Gemini 3.1 Flash-Lite gave no answer for 20 seconds, and it was second in line, so every step waited for it after waiting for the first. An error is cheap, silence isn't.
Now the two companies take turns, so a problem at Google leads to Groq next, and after the first silence each following model gets half the time. The same kind of
requests under the same load then took 1.0 and 5.5 s. That is a small sample, and only a paid tier removes the limits themselves.

# Frontend end-to-end test plan (patient side)

For Frontend 2, who writes the Playwright tests. Written by Frontend 1 from the Sprint 2 code.
Every step below uses an endpoint or screen that exists; nothing here needs a feature that is not built.

## 1. Setup

- Run the whole stack with `docker compose up --build` (site http://localhost:3000, API http://localhost:4000). Open the site as `localhost`, not `127.0.0.1` (the session cookie).
- Leave `CHARGILY_SECRET_KEY` empty: the API then uses its demo payment provider, which sends the patient to `/pay/demo`. With a real key the deposit test cannot run.
- Playwright already exists in `apps/frontend` (`npm run test:e2e`, `playwright.config.ts`). Tests that need the API run only when `E2E_API_URL` is set and use a disposable database, like `stock.spec.ts` and `reservations.spec.ts`. Reuse their helper pattern: sign up a new pharmacy through `POST /auth/sign-up`, add a batch through `POST /pharmacies/:id/stock` (medicine looked up with `GET /medicines?q=<ean>`).
- Seeded pharmacists have no usable password, so every test creates its own pharmacist and cleans up its own data.
- Use `reducedMotion: "reduce"` (already the default in the config) so the home page is stable.
- The browser keeps guest history in `localStorage` under `dwa-guest-v1`. Use a fresh browser context per test so one test's reservations do not show in another's My dwa.

## 2. The two main flows (from the sprint plan)

### Flow A: sign in, add stock, search finds it

| Step | Action | Expected |
|---|---|---|
| A1 | Create a pharmacist through the API and sign in on `/login` | Lands on `/dashboard` |
| A2 | Add a batch of a known medicine (for example the Doliprane 1000 mg row, EAN `6130000002873`) with quantity 10 and a price, through the dashboard stock dialog or the API | Batch is listed with 10 available |
| A3 | In a new context (no cookies) open `/search?q=Doliprane` | The new pharmacy's row appears with "In stock" and the quantity, nearest first |
| A4 | Open `/pharmacy/<id>` from the row | Name, hours and rating show; typing `Doli` in "check a medicine here" lists the batch with a Reserve button |

### Flow B: reserve as a patient, reservation appears in the pharmacist inbox

| Step | Action | Expected |
|---|---|---|
| B1 | On the search row press **Reserve** | Dialog titled "Hold it for me" opens |
| B2 | Fill name, mobile `0555 12 34 56`, 1 box, tick the consent box, **Send request** | Redirect to `/reservation/<uuid>`; a 6-digit pickup code is shown; status "Waiting for the pharmacy" |
| B3 | Pharmacist opens the dashboard reservations inbox (it re-reads every 15 s, or reload) | The reservation is listed as new |
| B4 | Pharmacist presses Confirm, then Mark ready | Patient page (polls every 10 s, or reload) moves to "Confirmed" then "Ready at the counter" |
| B5 | Pharmacist presses Collected | Patient page shows "Collected" and the rating form |
| B6 | Patient picks 4 stars and sends | "Thanks for rating your visit"; `GET /pharmacies/:id/ratings` count is 1 |

## 3. Further cases (after the two flows, in this order)

| # | Case | How | Expected |
|---|---|---|---|
| C1 | Deposit, demo provider | In B2 also tick "Guarantee it: 100 DA deposit" | Browser goes to `/pay/demo?...`; the amount shown is 100 DA (read from `GET /payments/:id`); **Pay** returns to `/reservation/<id>?checkout=returned`; the deposit card says paid and "Demo mode: payment status is not verified" |
| C2 | Deposit is paid only when the server says so | Open the reservation URL with `?checkout=returned` without paying | Card says the payment is being confirmed; it must not say paid |
| C3 | Deposit cancelled | On `/pay/demo` press Cancel | Back on the reservation with "The payment didn't go through"; Pay button available again |
| C4 | Cancel by patient | Press "Cancel reservation" on an open reservation | Status "Cancelled"; stock available returns to 10 (check with `GET /search`) |
| C5 | Cancel with the wrong phone | Clear `dwa-guest-v1` in localStorage, reload the reservation, press Cancel | A phone field appears; a wrong number shows "That number doesn't match"; the right one cancels |
| C6 | Not enough stock | Reserve 5 boxes when 3 are left (or sell out in between through the API) | Message "Those boxes were just taken. Choose fewer, or another pharmacy." (`insufficient_stock`) |
| C7 | Reservation of an unknown id | `/reservation/<random uuid>` | "Reservation not found" with a search link; a non-UUID path is a 404 |
| C8 | Filters | `/search?q=Doliprane&stocked=1`, `&garde=1`, `&chifa=1` | URL parameters are applied; "Clear filters" empties them; an empty result shows the "No pharmacy fits" message |
| C9 | Generic fallback | Medicine with 0 stock but an exact generic in stock (database seed has Paralgan/Dolyc and Ventoline/Ventmax pairs) | Banner "Nobody reports ... in stock" with a chip for the generic and its pharmacy count; rows are marked "Same active ingredient" |
| C10 | No match | `/search?q=zzzzzz` | "No medicine called ..." page |
| C11 | Back-in-stock alert | On a sold-out medicine fill the "Get a text when it's back" form | The form is replaced by "We'll text you ..."; `/me` lists it; stopping it removes it. A phone `0555 12 34 56` and consent are required |
| C12 | Refill reminder | `/me` > Add a treatment: search a medicine, pick it, 30 days, 3 left | Row shows "3 days left" and a Refill link; "I bought a new box" moves the date |
| C13 | Send prescription | On `/pharmacy/<id>` > Send a prescription: choose a small JPEG, wilaya, phone, consent | "Sent" message; `/me#prescriptions` lists it with "No pharmacy has answered yet"; after the pharmacist answers (`POST /prescriptions/:id/responses`) the answer shows |
| C14 | My dwa after reload | Make a reservation, reload `/me` | The reservation is listed with its code; deleting `dwa-guest-v1` empties the list |
| C15 | Server down | Stop the API, open `/search?q=Doliprane` | Error panel with "Try again"; after the API is back, Try again shows results (never a blank page) |
| C16 | Offline banner | `context.setOffline(true)` | The offline banner shows (see `offline.spec.ts`) |

## 4. Languages and layout

Run flows A and B once in each of English, French and Arabic (the `dwa-lang` cookie sets the language). For Arabic check `dir="rtl"` on `<html>`, that the pickup code and phone numbers stay left to right, and that no key shows raw (a text like `res.title`). Visual checks of Arabic are still done by a person (sprint plan).

## 5. Accessibility

Extend `a11y.spec.ts` with axe on: `/`, `/search?q=Doliprane`, `/pharmacy/<id>`, `/reservation/<id>`, `/me`, and inside the Reserve dialog. Same rule set as the dashboard (WCAG 2.1 A and AA).

## 6. What is not testable yet

- Real Chargily payments (needs live keys and a public webhook URL).
- SMS delivery: the worker only prints messages.
- The full shelf of a pharmacy (no public route): only the lookup box is tested.

## 7. Handoff

Frontend 1 hands this plan to Frontend 2 at the start of week 3 and the reserve flow (B) in mid week 4. Selectors should use roles and visible text, the way the existing specs do; ask Frontend 1 before adding `data-testid` to shared components.

## 8. Status (final sprint)

Automated in `apps/frontend/e2e/patient.spec.ts`, run in CI with the other specs:

- Flow A: A1–A3 (the pharmacy and its stock are set up through the API, then found on `/search`), A4 (pharmacy page and its lookup box).
- Flow B: B1–B6. The pharmacist's steps go through the API, because `reservations.spec.ts` already tests the inbox buttons.
- C1 (demo deposit paid, hold confirmed), C4 (patient cancel puts the box back), C7 (unknown reservation), C14 in part (My dwa lists the reservation).
- Section 5: axe (WCAG 2.1 AA) on `/`, `/search`, the Reserve dialog, `/pharmacy/<id>`, `/reservation/<id>` and `/me`, in English and Arabic. It found two problems, both fixed: low contrast on the Ctrl K hint and an invalid `<dl>`.

Not automated yet: C2, C3, C5, C6, C8–C13, C15, and running flows A and B in French.

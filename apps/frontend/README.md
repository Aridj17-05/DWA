# dwa — front end

Front end for dwa, which shows which pharmacy in Alger has a medicine in stock, so people stop walking from one pharmacy to the next.

The front end talks to the DWA API in [`apps/backend`](../backend/) over HTTP and keeps no data of its own. All calls go through [`src/lib/api/`](src/lib/api/) (one typed module per area, built on `client.ts`). The only thing kept in the browser is the guest's history on this device ([`src/lib/guest.ts`](src/lib/guest.ts): reservation, prescription and alert ids, name and phone) and, for display only, the medicine names of the alerts ([`src/lib/alert-labels.ts`](src/lib/alert-labels.ts)).

## Run it

```bash
cd apps/frontend
npm install
cp .env.example .env.local   # NEXT_PUBLIC_API_URL, default http://localhost:4000
npm run dev   # the API must be running: see the root README (docker compose up, or npm run dev in apps/backend)
```

Open http://localhost:3000. The maps load their tiles from OpenFreeMap, so they need an internet connection.

Checks: `npm run typecheck` (generates Next's route types, then runs `tsc`), `npm run lint`, `npm run build`.

## Who uses it

- **Patients have no account.** They search freely. They give a name and phone number, and tick a consent box (law 18-07), only when they reserve, pay a deposit, ask for a back-in-stock text, set a refill reminder or send a prescription. Each guest is stored as a `users` row with role `patient`, found again by phone number. That is what `reservations.patient_id`, `prescriptions.patient_id` and `stock_alerts_reminders.user_id` point to. "My dwa" lists what was done on this device.
- **Only pharmacists sign in.** Signing up creates the account (`users`), the licence check (`pharmacist_verifications`, pending until an admin reviews it) and the pharmacy the account owns (`pharmacies.owner_id`). An account can own several pharmacies, and the dashboard has a picker when it does.

There are no demo accounts: the seeded pharmacists have no usable password. Create an account on `/signup`.

## Routes

| Path | What it is |
| --- | --- |
| `/` | Home: a scroll story over a 3D night map of Alger |
| `/search?q=…` | Medicine search: fuzzy match on brand or active ingredient, nearest pharmacies first. Filters: in stock, open now, on duty (`garde`), CHIFA reimbursed. Falls back to exact generics when nobody has it |
| `/pharmacy/[id]` | A pharmacy: hours, on-duty shift, rating and reviews, a box to check a medicine there and reserve it, send a prescription |
| `/reservation/[id]` | A reservation: 6-digit pickup code, status, deposit, rating. The id is a UUID, so the link can't be guessed |
| `/me` | My dwa: this device's reservations, prescriptions and answers, refill reminders and alerts |
| `/login`, `/signup` | Pharmacist sign-in and sign-up |
| `/dashboard` | Pharmacist dashboard: stock by batch, reservations, prescriptions for the wilaya, missed demand, on-duty shift |
| `/pay/demo` | Labelled test payment page. The API sends the patient here only when it has no Chargily key; it reads the payment with `GET /payments/:id` and settles it with `POST /payments/:id/demo-settle` |

Payments are started with `POST /payments/checkout` on the API, and Chargily's webhook is the API's `POST /payments/webhook`. The front end has no payment routes of its own.

## How the pages use the API

- **Search** is `GET /search` (stock, in stock only, on duty and CHIFA are query parameters; exact generics come back when nobody has the medicine). Opening hours and review counts come from `GET /pharmacies`, and "open now" is worked out in Algiers time ([`src/lib/hours.ts`](src/lib/hours.ts)). The server already logs every `GET /search`, so the front end never calls `POST /search/log`.
- **Reservations**: `POST /reservations` (the server picks the batch; 2 h hold, 4 h with a deposit), `GET /reservations/:id`, `POST /reservations/:id/cancel`, `POST /reservations/:id/rating`. Cancel, pay and rate send the phone the reservation was made with.
- **Deposits** are paid through `POST /payments/checkout`. A deposit counts as paid only when `GET /payments/:id` says `paid`; coming back from the payment page proves nothing. The reservation page asks again every few seconds while the payment is pending.
- **Prescriptions**: `POST /prescriptions` (photo as a data URL, shrunk in the browser to at most 1280 px), then `GET /prescriptions/:id?phone=` for the answers and a short-lived photo link.
- **Alerts and refill reminders**: `POST /alerts`, `GET`/`PATCH`/`DELETE /alerts/:id`. The API has no "list mine" route, so My dwa asks for each id kept on this device. An id the API no longer knows is dropped from the list.
- **The home page story** is scripted: fixed pharmacies and answers in [`map-story/story-data.ts`](src/components/map-story/story-data.ts). It is an illustration, not live data.
- **Errors** are `ApiError` with the server's `error` code; pages show a translated message chosen from the code ([`src/lib/error-text.ts`](src/lib/error-text.ts)), never the server's text.

## Known gaps

These need a small backend change (see `patches/PROGRESS.md` in the Sprint 2 delivery):

- There is no public list of what one pharmacy has, so the pharmacy page has a "check a medicine here" box instead of a full shelf.
- There is no public medicine autocomplete. Suggestions use `GET /search`, which also records the search.
- There is no "list my reservations" route, so My dwa asks for each saved id.
- `GET /reservations/:id` does not say whether a medicine needs a prescription, so that reminder shows only in the reserve dialog.

## Project layout

```
src/app/            routes (App Router)
src/components/     UI; dashboard/ is the pharmacist side, map-story/ the home page
src/lib/api/        typed API client, one module per area
src/lib/guest.ts    this device's guest history (ids, name, phone)
src/lib/format.ts   display helpers (names, strengths, prices, hours)
src/lib/i18n.ts     English, French and Arabic strings (Arabic is right-to-left)
```

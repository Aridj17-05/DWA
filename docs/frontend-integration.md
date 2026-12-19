# Frontend integration

Right now every page in `apps/frontend` reads and writes a fake store in localStorage (`apps/frontend/src/lib/db/api.ts`). To plug in the real backend, replace each function in that file with a `fetch()` to the API and keep the same function names, so the pages barely change.

This guide covers what is on `main` today: reservations, payments, alerts, prescriptions, ratings and pharmacies (Backend 2), and pharmacist sign-in and stock (Backend 1).

## Before you start

- **API URL**: `NEXT_PUBLIC_API_URL` in `apps/frontend/.env.local`, default `http://localhost:4000`. Start the API with `npm run dev` in `apps/backend`.
- **CORS** allows `FRONTEND_URL` (default `http://localhost:3000`) with credentials. If the frontend runs on another address, set `FRONTEND_URL` in the backend's `.env`.
- **Cookies**: sign-in sets an httpOnly cookie, `dwa_session`. Send `credentials: "include"` on every request. Everything the pharmacy does (its inboxes, confirming, answering, stock) answers 401 without it, and 403 for another pharmacy.
- **Errors** always come back as `{ "error": "<code>", "message": "..." }`. The codes are the same as `DbErrorCode` in `apps/frontend/src/lib/db/errors.ts`, so the error messages on the pages keep working. Bad input is `400 validation_failed`.
- **Field names are snake_case** on the backend. The frontend already uses them, except `withDeposit` in `reserve()`.
- **Patients have no account.** Every patient call carries their phone number (from guest history), and the backend checks that it matches. GET requests put it in the query: `?phone=0555123456`.

A small helper keeps all this in one place:

```ts
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json();
  if (!res.ok) throw new DbError(body.error, body.message);
  return body as T;
}
```

## Reservations

| Frontend function | Endpoint | What to change |
| --- | --- | --- |
| `reserve()` | `POST /reservations` | Body: `pharmacy_id, medicine_id, quantity, full_name, phone, with_deposit`. Rename `withDeposit` to `with_deposit`. Returns 201 and the reservation. |
| `advanceReservation(id, to)` | `PATCH /reservations/:id` | Pharmacist only. Send `{ status: to }`, where `to` is `confirmed_held` or `ready_for_pickup`. |
| `closeReservation(id, to)` from the inbox | `POST /reservations/:id/close` | Pharmacist only. Send `{ status: to }`, where `to` is `completed` or `cancelled`. |
| `closeReservation(id, "cancelled")` on the patient's reservation page | `POST /reservations/:id/cancel` | Send `{ phone }` from guest history. A wrong phone gives 404. |
| `sweepExpiredReservations()` | none | Delete it. The backend worker (`npm run worker`) expires holds on its own. |
| `maxReservable()`, `pickBatch()` | none | The backend picks the batch itself. Take the stock numbers from `GET /search` instead. |
| Reservation page, guest history | `GET /reservations/:id` | Pages read `db.reservations`; switch to this. |
| Pharmacist dashboard list | `GET /pharmacies/:id/reservations?status=` | Pharmacist only. `status` is optional, a comma list (`pending,confirmed_held`). Without it you get the active ones. |

## Payments (Chargily deposit)

The frontend currently creates the payment row itself and calls its own Next.js route `/api/checkout`. The backend does both in one call, so use the backend and delete the Next.js routes `/api/checkout` and `/api/chargily`. That way only one webhook URL is set in Chargily: `POST /payments/webhook` on the API.

| Frontend function | Endpoint | What to change |
| --- | --- | --- |
| `startDepositCheckout(reservationId)` | `POST /payments/checkout` | Send `{ reservation_id, phone }`. It returns `{ payment_id, checkout_url, mode }`; the frontend reads `url` today. Redirect to `checkout_url`. |
| `depositPayment()` | `GET /payments/:id` | The reservation page polls this until `status` is `paid`, instead of reading `db.payments`. |
| `settleDemoPayment(id, ok)` | `POST /payments/:id/demo-settle` | Send `{ outcome: ok ? "paid" : "failed" }`. Only works in demo mode, when the backend has no `CHARGILY_SECRET_KEY`. |

After paying, Chargily sends the user back to `/reservation/<id>?checkout=returned` (or `?checkout=cancelled`). The backend builds that link from `FRONTEND_URL` in its `.env`, so set it to the frontend's address.

## Alerts and refill reminders

One endpoint creates both kinds; the `type` field picks which.

| Frontend function | Endpoint | What to change |
| --- | --- | --- |
| `subscribeBackInStock(medicineId, phone)` | `POST /alerts` | Send `{ type: "back_in_stock", medicine_id, phone, full_name?, pharmacy_id? }`. Returns 201, or 200 if the same alert already exists. |
| `addRefillReminder(input)` | `POST /alerts` | Send `{ type: "refill_reminder", medicine_id, phone, refill_interval_days, days_left }`. Both numbers are whole: 1 to 365, and 0 to 365. |
| `markRefilled(id)` | `PATCH /alerts/:id` | Send `{ phone, refilled: true }`. Today the frontend sends only the id. |
| `stopAlert(id)` | `DELETE /alerts/:id` | Send `{ phone }` in the body. Today the frontend sends only the id. |
| "My DWA" alert list | `GET /alerts/:id?phone=` | Pages read `db.stock_alerts_reminders`. Save each alert id in guest history and fetch them one by one. |

## Prescriptions

| Frontend function | Endpoint | What to change |
| --- | --- | --- |
| `submitPrescription(input)` | `POST /prescriptions` | Send `{ phone, full_name?, wilaya, notes?, image }`, where `image` is the photo as a `data:` URL. Save the returned `id` in guest history. |
| Patient's prescription page | `GET /prescriptions/:id?phone=` | Pages read `db.prescriptions` and `db.prescription_responses`; switch to this. It returns the answers too. |
| `closePrescription(id)` | `PATCH /prescriptions/:id` | Send `{ phone, status: "closed" }`. |
| Pharmacist inbox | `GET /pharmacies/:id/prescriptions` | Pharmacist only. Each one has an `image_url` that works for a few minutes. |
| `prescriptionImageUrl(path)` | none | Delete it and use `image_url` from the list above. |
| `respondToPrescription(input)` | `POST /prescriptions/:id/responses` | Pharmacist only. Send `{ pharmacy_id, availability_status, response_notes?, referred_pharmacy_id? }`; the pharmacist is taken from the login, so drop `pharmacist_id`. `availability_status` is `available`, `partial` or `unavailable`. |

## Ratings

| Frontend function | Endpoint | What to change |
| --- | --- | --- |
| `ratePharmacy(reservationId, rating, comment)` | `POST /reservations/:id/rating` | Send `{ phone, rating, comment? }`, rating 1 to 5. Only after the reservation is completed; a second try gives `already_rated`. |
| Rating shown on a reservation | `GET /reservations/:id/rating?phone=` | Not used by the frontend yet. |
| Pharmacy page reviews | `GET /pharmacies/:id/ratings` | Page reads `db.pharmacy_ratings`; switch to this. |

## Pharmacist sign-in and stock

All the stock routes need a signed-in pharmacist and answer 401 otherwise. A pharmacist only sees their own pharmacy's stock; another pharmacy's batch answers 404.

| Frontend function | Endpoint | What to change |
| --- | --- | --- |
| `signIn(email, password)` | `POST /auth/sign-in` | Send `{ email, password }`. Returns the session and sets the cookie. Stop writing the session to localStorage. |
| `signOut()` | `POST /auth/sign-out` | Returns 204 and clears the cookie. |
| `useSession()` | `GET /auth/me` | Call it once on load instead of reading localStorage; 401 means signed out. The response is `{ user, pharmacies, verification }`. `verification` (licence status: pending, approved or rejected) is new, so add it to the `Session` type. |
| `signUp(input)` | `POST /auth/sign-up` | The frontend sends `license_file_name`; the backend needs `license_file`, the document itself as a `data:` URL (read it with `FileReader`, 5 MB max). `phone` must be an Algerian mobile. Returns 201 and signs the user in. |
| `addBatch(input)` | `POST /pharmacies/:id/stock` | Move `pharmacy_id` into the URL and send the rest. Dates as `YYYY-MM-DD`; an expired batch is refused. Returns 201 and the row. |
| `setBatchTotal(id, total)` | `PATCH /stock/:id` | Send `{ total_quantity: total }`. |
| `deleteBatch(id)` | `DELETE /stock/:id` | Returns the deleted row; keep it for undo. |
| `restoreBatch(row)` | `POST /pharmacies/:id/stock` | There is no restore endpoint, so undo adds the batch again. It gets a new id. |
| Pharmacist stock page | `GET /pharmacies/:id/stock` | Page reads `db.pharmacy_stock`; switch to this. |
| Medicine picker in the add-batch dialog | `GET /medicines?q=&limit=` | `q` needs at least 2 characters; `limit` is at most 50. |

## Pharmacies and on-duty shifts

Reading is public. Editing a pharmacy or its shifts needs its signed-in owner (401, or 403 for someone else's pharmacy).

| Frontend function or page | Endpoint | What to change |
| --- | --- | --- |
| Pharmacy page | `GET /pharmacies/:id` | Replaces `pharmacyDirectory()` + `ratingCount()` + `dutyShift()`. It returns `rating_count`, `is_on_duty_now` and `next_shift` (the shift running now, or the next one). |
| Map, pharmacy list | `GET /pharmacies?wilaya=&commune=&lat=&lng=&limit=` | Send `lat` and `lng` together to get the closest first, with `distance_m` on each row. `limit` is 100 by default, 200 max. |
| "De garde" filter | `GET /pharmacies?on_duty=true` | Only the pharmacies on duty right now. Replaces `onDutyNow()` and the rotas from `seed.ts`. |
| Pharmacist edits the pharmacy | `PATCH /pharmacies/:id` | Send only what changed: `name`, `address`, `phone`, `location` (`{ lat, lng }`), `opening_hours`. Wilaya and commune can't change. |
| Pharmacist's shift list | `GET /pharmacies/:id/shifts` | Shifts that aren't over yet, soonest first. |
| Add a shift | `POST /pharmacies/:id/shifts` | Send `{ duty_date, shift_type, starts_at, ends_at, notes? }`. `shift_type` is `night`, `weekend` or `holiday`; times are ISO with a timezone. One shift of each type per day (409 `unique_violation`). |
| Remove a shift | `DELETE /shifts/:id` | Returns the deleted shift. |

## Medicine search and demand

These are Mohamed's endpoints; the details are in `apps/backend/README.md`.

| Frontend function or page | Endpoint | What to change |
| --- | --- | --- |
| Search page, command search, "which pharmacy has it" | `GET /search?q=` | Public. Optional `lat` and `lng` together, `radius_m`, `wilaya`, `commune`, `in_stock`, `on_duty`, `chifa`, `prescription_only`, `allow_equivalents`, `limit`, `offset`. Replaces reading `db.medicines` and `db.pharmacy_stock`. |
| `logSearch()` | `POST /search/log` | Send `{ raw_query, wilaya?, medicine_id?, lat?, lng?, results_count, found_in_stock }`. |
| Demand panel on the dashboard | `GET /analytics/demand`, `/analytics/demand/summary`, `/analytics/demand/trends` | Pharmacist only. |

## Suggested order

1. Add the `api()` helper on the frontend.
2. Sign-in, stock and the pharmacy pages, so the pharmacist side works end to end.
3. Reservations, then payments.
4. Alerts, prescriptions and ratings.
5. Delete the mock store and the Next.js payment routes once nothing uses them.

Work on one branch (for example `feat/integration`) so two people don't edit `api.ts` at the same time.

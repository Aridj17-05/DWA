# dwa: Requirements and use cases

| | |
|---|---|
| **Project** | dwa, Algerian pharmacy stock, reservation and prescription platform |
| **Scope** | Whole system, written from the frontend's point of view (patient side and pharmacist side) |
| **Status** | DRAFT for team review. Sections marked **To decide** need a team decision before this is final. |
| **Owner** | Frontend 1 |
| **Sources** | `README.md`, `apps/backend/README.md`, `apps/frontend/README.md`, `docs/architecture/*`, `database/migrations/*` |

Most requirements below describe what the system already does, taken from the code and design documents. Requirements that are not built yet, or that the team still has to decide, are marked **Planned** or **To decide**.

---

## 1. Purpose and scope

People in Algeria walk from pharmacy to pharmacy to find a medicine. dwa shows which nearby pharmacy has a medicine in stock, lets the patient hold it for a short time, and lets a patient send a prescription photo to the pharmacies of their wilaya.

**In scope**
- Medicine search with a map, across the 58 wilayas, using the national nomenclature (about 5,400 medicines).
- Reservation of 1 to 5 boxes at a pharmacy, with an optional paid deposit (Chargily).
- Prescription sending and pharmacy answers.
- Back-in-stock alerts and refill reminders by SMS.
- Pharmacist accounts: stock by batch, reservations, prescriptions, on-duty shifts, unmet-demand analytics.
- Three languages: English, French, Arabic (right to left).

**Out of scope**
- Online sale or delivery of medicines. The patient always collects at the pharmacy.
- Patient accounts. Patients are guests.
- CHIFA claims. The system only shows whether a medicine is CHIFA-reimbursable.
- Admin review screens for licence verification (an admin reviews pending licences, but no screen for it exists in the frontend).

## 2. Users (actors)

| Actor | Description | Signs in? |
|---|---|---|
| **Patient** | Anyone looking for a medicine. Gives name and phone only when reserving, paying a deposit, asking for an alert, setting a reminder or sending a prescription. | No (guest, identified by phone number) |
| **Pharmacist** | Owns one or more pharmacies. Manages stock, answers reservations and prescriptions. | Yes, email and password |
| **Admin** | Reviews pharmacist licences. | Yes (role exists; no frontend screen yet) |
| **Chargily** | External payment provider. Sends a signed webhook when a deposit is paid. | Not a person; calls the API |
| **System (worker)** | Background process: expires holds, sends alerts and reminders. | Not a person |

## 3. Constraints

| ID | Constraint | Source / reason |
|---|---|---|
| C-1 | **Payments through Chargily Pay V2.** A deposit is 100 DZD, fixed on the server. Without a Chargily key the site uses a clearly labelled test payment page. | `payments.md` |
| C-2 | **Only the webhook proves payment.** The browser returning from the payment page must never mark a deposit as paid. | `payments.md` |
| C-3 | **Law 18-07 (personal data).** Name and phone are stored only after the person ticks a consent box. Prescription photos are health data and are never public. | `consent-field.tsx`, backend README |
| C-4 | **Prescription-only medicines.** The system flags them and tells the patient to bring the prescription. It does not check the prescription at reservation time. **To decide**: should reservation be blocked until a prescription answer exists? | `is_prescription_only` in the schema |
| C-5 | **CHIFA.** Medicines carry a `chifa_reimbursable` flag, shown as a badge and usable as a search filter. | schema, `search-view.tsx` |
| C-6 | **Pharmacist licence.** A new pharmacist uploads a licence document (PDF, JPEG, PNG or WebP, 5 MB at most). The account stays `pending` until an admin verifies it. | `auth.routes.ts` |
| C-7 | **Hosting.** PostgreSQL 15+ with PostGIS and pg_trgm. Cookie-based sessions need the site and the API to share a host (or parent domain). | README, `proxy.ts` |
| C-8 | **Languages.** All text exists in English, French and Arabic. No hard-coded strings in components. | `i18n.ts` |
| C-9 | **Project limits.** 3 sprints of 2 weeks, 2 frontend developers, feature freeze at the start of week 5. | sprint plan |

## 4. Functional requirements

Priority: **M** = must have, **S** = should have, **C** = could have (first to cut if late).

### 4.1 Search and discovery (patient)

| ID | Requirement | Priority |
|---|---|---|
| FR-01 | A patient can search for a medicine by brand name, active ingredient (DCI) or barcode, with tolerance for typing mistakes. | M |
| FR-02 | Results are sorted nearest first when the patient shares their location. | M |
| FR-03 | A patient can filter results by: in stock, open now, on duty (de garde), CHIFA-reimbursable, prescription-only, wilaya and commune. | M |
| FR-04 | When no pharmacy has the searched medicine, the system offers exact generic equivalents that are in stock. | M |
| FR-05 | Results are paged (1 to 100 per page). | S |
| FR-06 | Each search is logged anonymously (query, wilaya, number of results, found in stock) to measure unmet demand. | M |
| FR-07 | A pharmacy page shows address, opening hours, current and next on-duty shift, rating, and everything the pharmacy has in stock with price range. | M |
| FR-08 | A map shows pharmacies, including the on-duty ones tonight. | S |

### 4.2 Reservation and deposit (patient)

| ID | Requirement | Priority |
|---|---|---|
| FR-10 | A patient can reserve 1 to 5 boxes of a medicine at a pharmacy by giving full name, phone number and consent. | M |
| FR-11 | The system picks the soonest-expiring batch with enough boxes. Two patients can never reserve the last box at the same time. | M |
| FR-12 | A reservation without deposit is held for 2 hours; with a paid deposit it is held for 4 hours. | M |
| FR-13 | A reservation of a medicine that is out of stock or only in an expired batch is refused with a clear message (`insufficient_stock`, `expired_batch`). | M |
| FR-14 | The patient receives a reservation page (UUID link) with a 6-digit pickup code, the status, and the time left. | M |
| FR-15 | A patient can cancel their own reservation, proving ownership with their phone number. | M |
| FR-16 | A patient can pay a 100 DZD deposit through Chargily. The deposit shows as paid only when the server says so. | M |
| FR-17 | If the deposit arrives after the hold expired, the reservation is not revived and the payment is flagged for a manual refund. | S |
| FR-18 | After a reservation is completed, the patient can rate the pharmacy from 1 to 5 with an optional comment of up to 500 characters. One rating per reservation. | S |
| FR-19 | Expired holds are released automatically and the boxes go back on the shelf. | M |

### 4.3 Prescriptions

| ID | Requirement | Priority |
|---|---|---|
| FR-20 | A patient can send a photo of a prescription (JPEG, PNG or WebP, 5 MB at most) with their wilaya and an optional note. | M |
| FR-21 | The prescription goes to all pharmacies of that wilaya. Each pharmacy answers once with `available`, `partial` or `unavailable`, an optional note, and optionally refers to another pharmacy. | M |
| FR-22 | The patient sees every answer and can close the prescription. Status goes `uploaded`, `answered`, `closed`. | M |
| FR-23 | Pharmacists see prescriptions of their own wilaya from the last 7 days, without the patient's name or phone. | M |
| FR-24 | Prescription image links expire after 5 minutes. | M |

### 4.4 Alerts and reminders (patient)

| ID | Requirement | Priority |
|---|---|---|
| FR-30 | A patient can ask for an SMS when a medicine is back in stock (optionally at one pharmacy). The alert is used once. | S |
| FR-31 | A patient can set a refill reminder with an interval (1 to 365 days) and days left. The reminder repeats every interval and can be marked "refilled". | C |
| FR-32 | A patient can stop an alert or reminder using their phone number. | S |
| FR-33 | "My dwa" lists the reservations, prescriptions, alerts and reminders made on this device. | M |

### 4.5 Pharmacist account

| ID | Requirement | Priority |
|---|---|---|
| FR-40 | A pharmacist can sign up with name, email, optional phone, password (8 to 200 characters), licence number, licence file, and their pharmacy details (name, wilaya, commune, address, phone, location, opening hours). Sign-up also signs them in. | M |
| FR-41 | A pharmacist can sign in and out. A wrong email and a wrong password give the same error. | M |
| FR-42 | The session lasts 12 hours, then the pharmacist signs in again. | M |
| FR-43 | Pharmacist pages (`/dashboard`) are not shown to visitors who are not signed in. The backend also refuses every pharmacist request without a valid session (401), and for another pharmacy's data (403). | M |
| FR-44 | A pharmacist whose licence is `pending` or `rejected` sees a banner with the status and, if rejected, the reason. | S |
| FR-45 | An account can own several pharmacies, and the dashboard has a picker. | S |

### 4.6 Pharmacist dashboard

| ID | Requirement | Priority |
|---|---|---|
| FR-50 | A pharmacist can list their stock by batch (medicine, batch barcode, expiry, quantity, available boxes, status in stock / low / out). | M |
| FR-51 | A pharmacist can add a batch (medicine picked from the national catalogue, batch barcode, production and expiry dates, quantity, price, low-stock threshold). A pharmacist can also scan a box barcode with the camera to find its medicine and count its batches up or down. | M |
| FR-52 | A pharmacist can change a batch's quantity. The system refuses a total lower than the boxes currently held by reservations. | M |
| FR-53 | A pharmacist can delete a batch, unless reservations point to it. | M |
| FR-54 | A pharmacist sees the reservations inbox and moves each reservation through `confirmed_held`, `ready_for_pickup`, `completed` or `cancelled`. Illegal moves are refused (409 `illegal_transition`). | M |
| FR-55 | A pharmacist sees the prescriptions inbox and answers each one (FR-21). | M |
| FR-56 | A pharmacist can edit pharmacy details and opening hours, and declare on-duty shifts (night, weekend, holiday; one per type per day). | S |
| FR-57 | A pharmacist sees the unmet-demand panel: medicines patients searched for and did not find in their area (last 30 days by default). | C |
| FR-58 | A pharmacist can refer a patient to a colleague who has the medicine. | C |
| FR-59 | **Planned, not built.** A paid Pro plan for pharmacies (`payment_purpose = pro_plan`). | C |

### 4.7 System behaviour

| ID | Requirement | Priority |
|---|---|---|
| FR-60 | A reservation follows one state machine: `pending_payment`, `confirmed_held`, `ready_for_pickup`, `completed`, with `cancelled` and `expired` as ends. The database enforces it. | M |
| FR-61 | A background worker expires holds every 60 seconds, sends back-in-stock SMS, and sends refill reminders daily at 09:00. Failed jobs retry up to 5 times. | M |
| FR-62 | Every error from the API has the shape `{ error, message }` and the interface shows a translated message for each code. | M |
| FR-63 | The interface works in English, French and Arabic, and switches direction (right to left) for Arabic. | M |

## 5. Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Performance | A spatial medicine search answers in under 300 ms at the 95th percentile under 200 concurrent searches (already measured by `npm run db:load-test`). |
| NFR-02 | Concurrency | No double booking: 10 simultaneous reservations of the last box give exactly 1 success and 9 clean refusals (test case 2 in the README). |
| NFR-03 | Security | Sessions are signed tokens in an httpOnly, SameSite=Lax cookie, secure in production. Passwords are hashed (scrypt). Never store passwords, keys or sessions in browser storage. |
| NFR-04 | Security | The backend authorises every pharmacist request (session and pharmacy ownership). Hiding a page in the frontend is not enough. |
| NFR-05 | Privacy | Name and phone are collected only with consent (law 18-07). Prescription photos and licence documents are stored in private buckets and served by expiring links only. The pharmacist inbox has no patient identity. |
| NFR-06 | Privacy | A wrong phone number gets the same 404 as an unknown id, so ids and phones cannot be probed. |
| NFR-07 | Integrity | Payment is confirmed by a signed webhook only, and the webhook is idempotent (a repeated delivery changes nothing). |
| NFR-08 | Availability | The API can run on two servers behind a load balancer. If one stops, the site keeps working, sessions stay valid and the payment webhook still lands (sprint 3 demo). |
| NFR-09 | Usability | A pharmacist completes 3 to 5 typical tasks (add stock, answer a reservation, answer a prescription) without help. Checked with a real pharmacist in sprint 3. |
| NFR-10 | Accessibility | One focused pass: labels, focus handling in dialogs, colour contrast. |
| NFR-11 | Localisation | Arabic is checked by eye on a real screen: icons, spacing, numbers and tables in right-to-left. |
| NFR-12 | Resilience | Loading, error with retry, empty and offline states on every page that calls the API. A network failure is never shown as "signed out". |
| NFR-13 | Compatibility | Current Chrome, Firefox and Safari on phone and desktop. Mobile first, because most patients search from a phone. **To decide**: minimum browser versions. |
| NFR-14 | Maintainability | `npm run typecheck` and `npm run lint` pass before every commit. Pull requests are small and reviewed by the other frontend developer. CI blocks merging when checks fail. |
| NFR-15 | Portability | One command (`docker compose`) starts frontend, backend and database. A new person installs from the guide alone. |

## 6. Use cases

### UC-1: Search for a medicine

| | |
|---|---|
| **Actor** | Patient |
| **Goal** | Find a nearby pharmacy that has a medicine in stock |
| **Preconditions** | None (no account needed) |
| **Trigger** | The patient types a medicine name in the search box |

**Main flow**
1. The patient types a name (for example "doliprane") on the home page or `/search`.
2. The system shows matching medicines with the pharmacies that have them, nearest first when location is shared, with price range, stock status, open or closed, and on-duty or CHIFA badges.
3. The patient applies filters (in stock, open now, on duty, CHIFA).
4. The patient opens a pharmacy to see hours, shift and stock.
5. The system logs the search (FR-06).

**Alternative flows**
- 2a. Typing mistake: the system still finds the medicine (FR-01).
- 2b. Nobody has it: the system shows exact generics in stock (FR-04) and records the unmet demand.
- 2c. Location refused: results are sorted without distance.
- 2d. The server cannot be reached: an error panel with a retry button.

**Postcondition:** a search log row exists. Nothing else changes.

### UC-2: Reserve a medicine

| | |
|---|---|
| **Actor** | Patient |
| **Goal** | Hold 1 to 5 boxes at a chosen pharmacy |
| **Preconditions** | The pharmacy shows available stock |
| **Trigger** | The patient presses "Reserve" on a pharmacy page |

**Main flow**
1. The patient chooses a quantity (1 to 5).
2. The patient enters full name and phone and ticks the consent box (law 18-07).
3. The system validates the input and calls `POST /reservations`.
4. The system holds the boxes from the soonest-expiring valid batch and answers with the reservation.
5. The patient is shown the reservation page with pickup code and time left (2 hours).
6. The patient's device remembers the reservation id (for "My dwa").

**Alternative flows**
- 3a. Phone invalid or consent missing: inline error, nothing sent.
- 4a. Another patient took the last box: `insufficient_stock`, a clear message, back to the pharmacy page.
- 4b. The batch has expired: `expired_batch`, a clear message.
- 5a. The patient wants to hold longer: continue with UC-3.
- 5b. The hold runs out: the system sets it to `expired` and releases the boxes.
- 5c. The patient cancels (phone proves ownership): `cancelled`, boxes released.
- 5d. For a prescription-only medicine, a notice tells the patient to bring the prescription (see C-4).

**Postcondition:** a reservation in `pending_payment`, with the boxes counted as reserved. It becomes `confirmed_held` when the pharmacist confirms it or the deposit is paid (UC-3).

### UC-3: Pay the deposit

| | |
|---|---|
| **Actor** | Patient, Chargily |
| **Goal** | Extend the hold to 4 hours with a 100 DZD deposit |
| **Preconditions** | A reservation exists with the deposit option and is still open |
| **Trigger** | The patient presses "Pay deposit" |

**Main flow**
1. The system calls `POST /payments/checkout` with the reservation id and phone.
2. The API creates a `pending` payment and returns `checkout_url`.
3. The patient is redirected to the Chargily page and pays.
4. Chargily sends the signed webhook to `POST /payments/webhook`.
5. The API checks the signature, marks the payment `paid` and the reservation `confirmed_held`.
6. The patient lands on `/reservation/<id>?checkout=returned`. The page polls `GET /payments/:id` and shows "paid" only when the status says `paid`.

**Alternative flows**
- 3a. The patient cancels on the Chargily page: the page shows "cancelled", the payment stays `pending`, the patient can try again (the same checkout is reused).
- 4a. The webhook arrives twice: the second one is ignored (`duplicate`).
- 4b. The money arrives after the hold expired: the payment is `paid`, the reservation is not revived, a refund is made by hand (FR-17).
- 5a. Bad signature: 403 `bad_signature`, nothing changes.
- 6a. The webhook is late: the page keeps showing "being confirmed", never "paid".
- *Test mode.* Without a Chargily key, `/pay/demo` is used and is labelled as unverified.

**Postcondition:** payment `paid` and reservation `confirmed_held` with a 4-hour hold, or unchanged if payment failed.

### UC-4: Send a prescription

| | |
|---|---|
| **Actors** | Patient, Pharmacist |
| **Goal** | Learn which pharmacies can fill a prescription |
| **Preconditions** | None for the patient. The pharmacist is signed in. |
| **Trigger** | The patient presses "Send prescription" |

**Main flow**
1. The patient picks a photo, chooses their wilaya, adds an optional note, enters name and phone, and ticks consent.
2. The system compresses the photo and calls `POST /prescriptions`.
3. The prescription appears in the inbox of every pharmacy of that wilaya (last 7 days, without patient identity).
4. A pharmacist opens it, views the photo through a short-lived link and answers `available`, `partial` or `unavailable`, with an optional note and an optional referral.
5. The patient opens "My dwa" and sees the answers, then closes the prescription when done.

**Alternative flows**
- 2a. Photo too large or wrong type: message before sending (and 413 or 400 from the API).
- 4a. A second answer from the same pharmacy: refused (one answer per pharmacy).
- 4b. The pharmacist belongs to another wilaya: refused (403).
- 4c. The photo link expires after 5 minutes: the pharmacist reloads the inbox to get a new link.

**Postcondition:** prescription `uploaded`, then `answered` after the first answer, then `closed` by the patient.

### UC-5: Update stock (pharmacist)

| | |
|---|---|
| **Actor** | Pharmacist |
| **Goal** | Keep the shelf in dwa accurate |
| **Preconditions** | Signed in (UC-6) and owning the pharmacy |
| **Trigger** | The pharmacist opens `/dashboard` |

**Main flow**
1. The system loads the pharmacy's batches (`GET /pharmacies/:id/stock`) with status in stock, low or out.
2. The pharmacist searches the catalogue (`GET /medicines?q=`) and adds a batch with barcode, dates, quantity, price and threshold.
3. The pharmacist changes a quantity with + and -, or by scanning.
4. The system saves the change. If a medicine comes back in stock, the system queues back-in-stock alerts (UC-8).

**Alternative flows**
- 2a. Invalid dates or quantity: validation error shown on the field.
- 2b. The same batch added twice: 409 `unique_violation`.
- 3a. Total set below the boxes held by reservations: 409 `check_violation`, message explains why.
- 3b. Deleting a batch that reservations point to: 409 `foreign_key_violation`.
- 3c. A batch with an expiry date in the past: shown as expired and cannot be reserved.
- *Any step.* Session expired: 401, the pharmacist is sent to `/login` and comes back to the dashboard after signing in.

**Postcondition:** batch rows updated; patients' searches reflect the change immediately.

### UC-6: Sign up and sign in (pharmacist)

| | |
|---|---|
| **Actor** | Pharmacist |
| **Goal** | Get access to the dashboard |
| **Trigger** | The pharmacist opens `/signup` or `/login` |

**Main flow: sign up**
1. The pharmacist fills in personal details, licence number and licence file, and pharmacy details and hours, and ticks consent.
2. The system validates on the client, converts the file to a data URL and calls `POST /auth/sign-up`.
3. The API creates the user, the pending licence check and the pharmacy in one transaction, stores the licence file privately, sets the session cookie and returns the session.
4. The pharmacist is taken to `/dashboard` with a "licence pending" banner.

**Main flow: sign in**
1. The pharmacist enters email and password.
2. The system calls `POST /auth/sign-in` and receives the session cookie.
3. The pharmacist goes to the page they asked for, or to `/dashboard`.

**Alternative flows**
- Email already used: `email_taken`. Licence number already used: `unique_violation`.
- Wrong email or password: the same message for both, so emails cannot be probed.
- File over 5 MB or wrong type: refused before and after sending.
- A visitor opens `/dashboard` without a session: redirected to `/login?next=/dashboard`.
- The cookie is invalid or expired: `GET /auth/me` answers 401 and the page redirects to `/login`.
- The server is unreachable: an error with a retry, not a sign-out.
- Sign out: `POST /auth/sign-out` clears the cookie.

**Postcondition:** a valid 12-hour session cookie, or nothing changed.

### UC-7: Handle a reservation (pharmacist)

| | |
|---|---|
| **Actor** | Pharmacist |
| **Goal** | Prepare the order and hand it over |
| **Preconditions** | Signed in, a reservation exists for the pharmacy |

**Main flow**
1. The pharmacist opens the reservations inbox (active statuses).
2. The pharmacist confirms the reservation (`confirmed_held`), then marks it ready (`ready_for_pickup`).
3. The patient arrives and gives the pickup code. The pharmacist marks it `completed`. The boxes leave the shelf.
4. The patient can now rate the pharmacy (FR-18).

**Alternative flows**
- 2a. The pharmacy cannot serve the order: `cancelled`, boxes are released.
- 2b. An illegal move (for example `completed` to `cancelled`): 409 `illegal_transition`, message shown.
- 3a. The patient does not come: the hold expires and the system releases the boxes.

### UC-8: Alert and reminder (patient and system)

| | |
|---|---|
| **Actors** | Patient, System (worker) |
| **Goal** | Be told when a medicine is back, or before a treatment runs out |

**Main flow**
1. The patient asks for a back-in-stock alert (or sets a refill reminder) with name, phone and consent.
2. The API stores it (`POST /alerts`) and returns it. A repeated request returns the existing alert.
3. When stock returns (or at 09:00 each day for reminders), the worker queues one SMS per patient.
4. The patient receives the SMS. A back-in-stock alert is then closed; a reminder repeats after its interval.

**Alternative flows**
- The patient stops the alert (`DELETE /alerts/:id` with phone). A wrong phone gets a 404.
- The patient marks a reminder as refilled (`PATCH`), which resets the date.
- No SMS provider is connected yet: the worker only prints the messages. **To decide**: which SMS provider to use.

## 7. Traceability to the sprint plan

| Requirement group | Frontend 1 | Frontend 2 |
|---|---|---|
| FR-01 to FR-08 (search) | Sprint 2: search and pharmacy pages | |
| FR-10 to FR-19 (reserve, pay, rate) | Sprint 2: reserve, pay and reservation page | |
| FR-20 to FR-24 (prescriptions) | Sprint 2 (patient side) | Sprint 2 (pharmacist inbox) |
| FR-30 to FR-33 (alerts, My dwa) | Sprint 2: My dwa | |
| FR-40 to FR-45 (account) | Sprint 1: login, sessions, protected pages | |
| FR-50 to FR-59 (dashboard) | | Sprint 1 (stock), Sprint 2 (rest) |
| NFR-09, NFR-11 | | Sprint 2 to 3: RTL check, usability test |
| NFR-08 | | Sprint 3: two-server demo |
| NFR-12 | | Sprint 1 (components), Sprint 3 (applied everywhere) |

If the team falls behind, cut in this order: Pro plan and ratings (FR-59, FR-18), referrals (FR-58), refill reminders (FR-31), demand analytics (FR-57).

## 8. Open points to confirm

| # | Question | Who |
|---|---|---|
| 1 | There is no endpoint to list a guest's reservations. "My dwa" keeps ids on the device, so clearing the browser loses the history. Accept this? | Backend team |
| 2 | There is no public medicine autocomplete. Use `GET /search` with a small limit instead. OK? | Backend team |
| 3 | Prescription-only medicines (C-4): warn only, or block the reservation until a pharmacy answers a prescription? | Whole team and supervisor |
| 4 | SMS provider for alerts and reminders. | Whole team |
| 5 | Admin screen for verifying licences: in or out of scope? | Supervisor |
| 6 | Pro plan: in or out of scope? | Supervisor |
| 7 | Minimum supported browsers (NFR-13). | Frontend |
| 8 | Hosting plan so that the site and the API share a parent domain (C-7). | Frontend 2 |

## 9. Review log

| Date | Reviewer | Notes |
|---|---|---|
| | | |
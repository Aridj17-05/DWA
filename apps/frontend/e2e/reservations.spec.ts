import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/*
 * Reservations inbox against the real API and database: no mocked responses.
 * Same rules as stock.spec.ts: runs only with E2E_API_URL set, against a
 * disposable database (it signs up a new pharmacy each run).
 */
const API = process.env.E2E_API_URL;
const MEDICINE_EAN = "6130000002873"; // Doliprane 1000 mg in the catalogue seed

const run = Date.now().toString(36);
const email = `e2e-inbox-${run}@example.test`;
const password = `e2e-${run}-password`;
const batch = `E2E-INBOX-${run}`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));

let pharmacyId = "";
let medicineId = "";

test.describe("reservations inbox on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial" });

  let api: APIRequestContext;

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: API });
    const signUp = await api.post("/auth/sign-up", {
      data: {
        full_name: "E2E Inbox Pharmacist",
        email,
        password,
        license_number: `E2E-I-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: { name: `E2E Inbox Pharmacy ${run}`, wilaya: "Alger", commune: "Bab Ezzouar", address: "2 rue des Tests" },
      },
    });
    expect(signUp.status(), await signUp.text()).toBe(201);
    pharmacyId = (await signUp.json()).pharmacies[0].id;
    const found = await (await api.get("/medicines", { params: { q: MEDICINE_EAN, limit: 5 } })).json();
    medicineId = found.find((m: { barcode_ean: string | null }) => m.barcode_ean === MEDICINE_EAN).id;
    const added = await api.post(`/pharmacies/${pharmacyId}/stock`, {
      data: { medicine_id: medicineId, batch_barcode: batch, expiry_date: algiersDate(365), total_quantity: 10 },
    });
    expect(added.status(), await added.text()).toBe(201);
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  /** A guest (no account) reserves boxes, as the public site does. */
  async function guestReserves(quantity: number) {
    const guest = await request.newContext({ baseURL: API });
    const res = await guest.post("/reservations", {
      data: { pharmacy_id: pharmacyId, medicine_id: medicineId, quantity, full_name: "E2E Guest", phone: "0555000001" },
    });
    expect(res.status(), await res.text()).toBe(201);
    const reservation = await res.json();
    await guest.dispose();
    return reservation as { id: string; pickup_code: string };
  }

  async function signIn(page: Page) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/dashboard");
  }

  const inbox = (page: Page) => page.locator("section#reservations");
  const entry = (page: Page, code: string) => inbox(page).getByRole("listitem").filter({ hasText: code });
  const stockQty = (page: Page) => page.getByRole("row").filter({ hasText: batch }).getByRole("spinbutton");

  /** Waits for the reservation request a click sends, and returns its status. */
  async function call(page: Page, act: () => Promise<void>) {
    const response = page.waitForResponse((r) => /\/reservations\/[^/]+(\/close)?$/.test(new URL(r.url()).pathname) && r.request().method() !== "GET");
    await act();
    return (await response).status();
  }

  test("a new reservation shows up without a reload, then confirm, ready, collected", async ({ page }) => {
    await signIn(page);
    await expect(inbox(page).getByText("No open reservations.", { exact: false })).toBeVisible();

    // The patient reserves while the dashboard is open: the inbox reads it on its next poll.
    const r = await guestReserves(2);
    await expect(entry(page, r.pickup_code)).toBeVisible({ timeout: 25_000 });
    await expect(inbox(page).getByText("1 new")).toBeVisible();
    await expect(entry(page, r.pickup_code)).toContainText("2 × Doliprane");
    await expect(entry(page, r.pickup_code)).toContainText(batch);
    // The stock list was read before the reservation existed: it reloads too and shows the hold.
    await expect(page.getByRole("row").filter({ hasText: batch }).getByText("2 reserved")).toBeVisible();

    expect(await call(page, () => entry(page, r.pickup_code).getByRole("button", { name: "Confirm" }).click())).toBe(200);
    await expect(entry(page, r.pickup_code)).toContainText("Confirmed");
    expect(await call(page, () => entry(page, r.pickup_code).getByRole("button", { name: "Mark ready" }).click())).toBe(200);
    await expect(entry(page, r.pickup_code)).toContainText("Ready");

    // Collected: it leaves the inbox and the 2 boxes leave the shelf (10 -> 8).
    expect(await call(page, () => entry(page, r.pickup_code).getByRole("button", { name: "Collected" }).click())).toBe(200);
    await expect(entry(page, r.pickup_code)).toHaveCount(0);
    await expect(stockQty(page)).toHaveValue("8");

    // The server agrees.
    const list = await (await api.get(`/pharmacies/${pharmacyId}/reservations`)).json();
    expect(list).toEqual([]);
    const stock = await (await api.get(`/pharmacies/${pharmacyId}/stock`)).json();
    expect(stock[0]).toMatchObject({ total_quantity: 8, reserved_quantity: 0 });
  });

  test("decline asks first, then puts the boxes back", async ({ page }) => {
    const r = await guestReserves(3);
    await signIn(page);
    await expect(page.getByRole("row").filter({ hasText: batch }).getByText("3 reserved")).toBeVisible();

    await entry(page, r.pickup_code).getByRole("button", { name: `Decline ${r.pickup_code}` }).click();
    // "Keep it" leaves it alone.
    await entry(page, r.pickup_code).getByRole("button", { name: "Keep it" }).click();
    await expect(entry(page, r.pickup_code)).toBeVisible();

    await entry(page, r.pickup_code).getByRole("button", { name: `Decline ${r.pickup_code}` }).click();
    expect(await call(page, () => entry(page, r.pickup_code).getByRole("button", { name: "Decline", exact: true }).click())).toBe(200);
    await expect(entry(page, r.pickup_code)).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: batch }).getByText("3 reserved")).toHaveCount(0);
    await expect(stockQty(page)).toHaveValue("8");
  });

  test("a reservation the patient cancelled meanwhile: 409 illegal_transition, the list refreshes", async ({ page }) => {
    const r = await guestReserves(1);
    await signIn(page);
    await expect(entry(page, r.pickup_code)).toBeVisible();

    // The patient cancels from their phone; the pharmacist's page still shows it.
    const guest = await request.newContext({ baseURL: API });
    expect((await guest.post(`/reservations/${r.id}/cancel`, { data: { phone: "0555000001" } })).status()).toBe(200);
    await guest.dispose();

    expect(await call(page, () => entry(page, r.pickup_code).getByRole("button", { name: "Confirm" }).click())).toBe(409);
    await expect(inbox(page).getByRole("alert")).toHaveText("That change isn’t allowed any more. The list has been refreshed.");
    await expect(entry(page, r.pickup_code)).toHaveCount(0);
  });
});

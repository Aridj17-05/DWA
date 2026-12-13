import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/*
 * Stock manager against the real API and database: no mocked responses.
 *
 * Runs only when E2E_API_URL points at a running backend with a seeded,
 * disposable database (for example the Docker Compose stack). It signs up a
 * new pharmacy each run and writes stock to it, so never point it at shared
 * or production data. Without E2E_API_URL these tests are skipped.
 *
 *   E2E_API_URL=http://localhost:4000 npm run test:e2e
 */
const API = process.env.E2E_API_URL;

// Two medicines from the national catalogue seed, found by their EAN.
const NEW_MEDICINE_EAN = "6130000031637"; // Augmentin 1 g/125 mg
const SEEDED_MEDICINE_EAN = "6130000002873"; // Doliprane 1000 mg

const run = Date.now().toString(36);
const email = `e2e-${run}@example.test`;
const password = `e2e-${run}-password`;
const seededBatch = `E2E-SEED-${run}`;

/** YYYY-MM-DD in Algiers, `days` from today: the calendar the API checks expiry dates against. */
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));

// The smallest file the API accepts as a PDF licence.
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;

let pharmacyId = "";
let seededMedicineId = "";

test.describe("stock manager on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial" });

  let api: APIRequestContext;

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: API });
    const signUp = await api.post("/auth/sign-up", {
      data: {
        full_name: "E2E Pharmacist",
        email,
        password,
        license_number: `E2E-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: { name: `E2E Pharmacy ${run}`, wilaya: "Alger", commune: "Bab Ezzouar", address: "1 rue des Tests" },
      },
    });
    expect(signUp.status(), await signUp.text()).toBe(201);
    const me = await (await api.get("/auth/me")).json();
    pharmacyId = me.pharmacies[0].id;

    // Stock that is already there when the pharmacist opens the page.
    const found = await api.get("/medicines", { params: { q: SEEDED_MEDICINE_EAN, limit: 5 } });
    expect(found.ok()).toBe(true);
    const medicine = (await found.json()).find((m: { barcode_ean: string | null }) => m.barcode_ean === SEEDED_MEDICINE_EAN);
    seededMedicineId = medicine.id;
    const added = await api.post(`/pharmacies/${pharmacyId}/stock`, {
      data: { medicine_id: seededMedicineId, batch_barcode: seededBatch, expiry_date: algiersDate(365), total_quantity: 10, price_dzd: 180 },
    });
    expect(added.status(), await added.text()).toBe(201);
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  async function signIn(page: Page) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.getByRole("heading", { name: "Stock", exact: true })).toBeVisible();
  }

  const row = (page: Page, batch: string) => page.getByRole("row").filter({ hasText: batch });

  /** Waits for the stock request a click sends, and returns its status. */
  async function stockCall(page: Page, method: string, act: () => Promise<void>) {
    const response = page.waitForResponse((r) => r.request().method() === method && /\/(stock|pharmacies\/[^/]+\/stock)(\/|$|\?)/.test(new URL(r.url()).pathname));
    await act();
    return (await response).status();
  }

  async function openAddAndPick(page: Page, ean: string) {
    await page.getByRole("button", { name: "Add a batch" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add a batch" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("textbox", { name: "Medicine" }).fill(ean);
    const result = dialog.getByRole("button").filter({ hasText: ean }).first();
    await expect(result).toBeVisible();
    await result.click();
    return dialog;
  }

  test("add a batch, change its quantity, keep it after a reload, delete it", async ({ page }) => {
    const batch = `E2E-NEW-${run}`;

    // 1–3. Sign in, open the stock manager, load the stock already there.
    await signIn(page);
    await expect(row(page, seededBatch)).toBeVisible();
    await expect(row(page, seededBatch).getByRole("spinbutton")).toHaveValue("10");

    // 4–6. Search the catalogue, pick the medicine, add a batch.
    const dialog = await openAddAndPick(page, NEW_MEDICINE_EAN);
    await dialog.getByLabel("Batch number").fill(batch);
    await dialog.getByLabel("Boxes on shelf").fill("12");
    await dialog.getByLabel("Expiry").fill(algiersDate(400));
    expect(await stockCall(page, "POST", () => dialog.getByRole("button", { name: "Add to stock" }).click())).toBe(201);
    await expect(dialog).toBeHidden();

    // 7. It is in the list, as the server stored it.
    const added = row(page, batch);
    await expect(added).toBeVisible();
    const qty = added.getByRole("spinbutton");
    await expect(qty).toHaveValue("12");

    // 8–9. One more twice, one less once: each is a PATCH the server answers.
    expect(await stockCall(page, "PATCH", () => added.getByRole("button", { name: /^One more / }).click())).toBe(200);
    await expect(qty).toHaveValue("13");
    expect(await stockCall(page, "PATCH", () => added.getByRole("button", { name: /^One more / }).click())).toBe(200);
    await expect(qty).toHaveValue("14");
    expect(await stockCall(page, "PATCH", () => added.getByRole("button", { name: /^One less / }).click())).toBe(200);
    await expect(qty).toHaveValue("13");

    // 10–11. A reload reads the list from the server again.
    await page.reload();
    await expect(row(page, batch).getByRole("spinbutton")).toHaveValue("13");

    // 12–13. Delete (with confirmation): gone from the page and from the server.
    await row(page, batch).getByRole("button", { name: /^Delete batch of / }).click();
    expect(await stockCall(page, "DELETE", () => row(page, batch).getByRole("button", { name: "Delete", exact: true }).click())).toBe(200);
    await expect(row(page, batch)).toHaveCount(0);
    const list = await (await api.get(`/pharmacies/${pharmacyId}/stock`)).json();
    expect(list.some((s: { batch_barcode: string }) => s.batch_barcode === batch)).toBe(false);
    await page.reload();
    await expect(row(page, seededBatch)).toBeVisible();
    await expect(row(page, batch)).toHaveCount(0);
  });

  test("the server's refusals are shown on the right field", async ({ page }) => {
    await signIn(page);
    const dialog = await openAddAndPick(page, SEEDED_MEDICINE_EAN);
    const batchField = dialog.getByLabel("Batch number");
    const submit = dialog.getByRole("button", { name: "Add to stock" });

    // 14. The same batch number for the same medicine.
    await batchField.fill(seededBatch);
    await dialog.getByLabel("Expiry").fill(algiersDate(200));
    expect(await stockCall(page, "POST", () => submit.click())).toBe(409);
    await expect(dialog.getByText("This batch already exists. Change its quantity instead.")).toBeVisible();
    await expect(batchField).toHaveAttribute("aria-invalid", "true");

    // 15. An expiry date in the past.
    await batchField.fill(`E2E-OLD-${run}`);
    await dialog.getByLabel("Expiry").fill(algiersDate(-1));
    expect(await stockCall(page, "POST", () => submit.click())).toBe(400);
    await expect(dialog.getByText("This batch has already expired.")).toBeVisible();
    await expect(dialog.getByLabel("Expiry")).toHaveAttribute("aria-invalid", "true");

    // 16. More boxes than a batch can hold.
    await dialog.getByLabel("Expiry").fill(algiersDate(200));
    await dialog.getByLabel("Boxes on shelf").fill("100001");
    expect(await stockCall(page, "POST", () => submit.click())).toBe(400);
    await expect(dialog.getByText(/^A batch can hold at most .+ boxes\.$/)).toBeVisible();
    await expect(dialog.getByLabel("Boxes on shelf")).toHaveAttribute("aria-invalid", "true");

    // Nothing was added by any of them.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    const list = await (await api.get(`/pharmacies/${pharmacyId}/stock`)).json();
    expect(list.map((s: { batch_barcode: string }) => s.batch_barcode)).toEqual([seededBatch]);
  });

  test("reserved boxes: no total below them, and no delete", async ({ page }) => {
    // A guest reserves 3 boxes (no account, as on the public site).
    const guest = await request.newContext({ baseURL: API });
    const reservation = await guest.post("/reservations", {
      data: { pharmacy_id: pharmacyId, medicine_id: seededMedicineId, quantity: 3, full_name: "E2E Guest", phone: "0555000000" },
    });
    expect(reservation.status(), await reservation.text()).toBe(201);
    await guest.dispose();

    await signIn(page);
    const seeded = row(page, seededBatch);
    const qty = seeded.getByRole("spinbutton");
    await expect(seeded.getByText("3 reserved")).toBeVisible();

    // Typing a total below the reserved boxes: the server refuses, the old value comes back.
    await qty.fill("2");
    expect(await stockCall(page, "PATCH", () => qty.press("Enter"))).toBe(409);
    await expect(page.getByRole("alert").filter({ hasText: "The quantity can’t go below the boxes already reserved." })).toBeVisible();
    await expect(qty).toHaveValue("10");

    // Down to exactly the reserved boxes is fine; "one less" then stops.
    await qty.fill("3");
    expect(await stockCall(page, "PATCH", () => qty.press("Enter"))).toBe(200);
    await expect(qty).toHaveValue("3");
    await expect(seeded.getByRole("button", { name: /^One less / })).toBeDisabled();

    // Delete is refused while reservations point at the batch; nothing to empty either.
    await seeded.getByRole("button", { name: /^Delete batch of / }).click();
    expect(await stockCall(page, "DELETE", () => seeded.getByRole("button", { name: "Delete", exact: true }).click())).toBe(409);
    const blocked = page.getByRole("alert").filter({ hasText: "This batch has reservations, so it can’t be deleted." });
    await expect(blocked).toBeVisible();
    await expect(blocked.getByRole("button", { name: "Set quantity to 0" })).toHaveCount(0);

    // Still there after a reload, with the server's numbers.
    await page.reload();
    await expect(row(page, seededBatch).getByRole("spinbutton")).toHaveValue("3");
    await expect(row(page, seededBatch).getByText("3 reserved")).toBeVisible();
  });
});

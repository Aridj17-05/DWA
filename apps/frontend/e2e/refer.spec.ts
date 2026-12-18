import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/*
 * "Nearby" on a stock row: colleagues who have the medicine, from the real
 * search (GET /search). Same rules as stock.spec.ts: runs only with
 * E2E_API_URL set, against a disposable database.
 */
const API = process.env.E2E_API_URL;
const MEDICINE_EAN = "6130000002873"; // Doliprane 1000 mg in the catalogue seed

const run = Date.now().toString(36);
const password = `e2e-${run}-password`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));

type Signed = { api: APIRequestContext; email: string; pharmacyId: string; name: string };

async function signUp(tag: string, location: { lat: number; lng: number }, phone: string | null): Promise<Signed> {
  const api = await request.newContext({ baseURL: API });
  const email = `e2e-ref-${tag}-${run}@example.test`;
  const name = `E2E Ref ${tag.toUpperCase()} ${run}`;
  const res = await api.post("/auth/sign-up", {
    data: {
      full_name: `E2E Ref ${tag}`,
      email,
      password,
      license_number: `E2E-REF-${tag}-${run}`,
      license_file: LICENCE_PDF,
      pharmacy: { name, wilaya: "Alger", commune: "Bab Ezzouar", address: `${tag === "a" ? 5 : 6} rue des Tests`, phone, location },
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return { api, email, pharmacyId: (await res.json()).pharmacies[0].id, name };
}

test.describe("refer a patient to a colleague, on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial" });

  let a: Signed; // out of the medicine
  let b: Signed; // a few hundred metres away, has it
  let medicineId = "";
  let bBatchId = "";
  let aRestockId = "";

  test.beforeAll(async () => {
    a = await signUp("a", { lat: 36.7213, lng: 3.187 }, null);
    b = await signUp("b", { lat: 36.725, lng: 3.19 }, "023 70 38 91");
    const found = await (await a.api.get("/medicines", { params: { q: MEDICINE_EAN, limit: 5 } })).json();
    medicineId = found.find((m: { barcode_ean: string | null }) => m.barcode_ean === MEDICINE_EAN).id;
    const batch = (api: APIRequestContext, id: string, qty: number, code: string) =>
      api.post(`/pharmacies/${id}/stock`, { data: { medicine_id: medicineId, batch_barcode: code, expiry_date: algiersDate(300), total_quantity: qty } });
    const out = await batch(a.api, a.pharmacyId, 0, `E2E-REF-A-${run}`);
    expect(out.status(), await out.text()).toBe(201);
    const has = await batch(b.api, b.pharmacyId, 7, `E2E-REF-B-${run}`);
    expect(has.status(), await has.text()).toBe(201);
    bBatchId = (await has.json()).id;
  });

  test.afterAll(async () => {
    // Empty the boxes this run put on the shelf. Every run signs up its pharmacies at the
    // same spot, and the dialog lists only the 5 nearest: stock left behind by earlier
    // runs on a reused database would push this run's colleague out of the list.
    if (b && bBatchId) await b.api.patch(`/stock/${bBatchId}`, { data: { total_quantity: 0 } }).catch(() => undefined);
    if (a && aRestockId) await a.api.patch(`/stock/${aRestockId}`, { data: { total_quantity: 0 } }).catch(() => undefined);
    await a?.api.dispose();
    await b?.api.dispose();
  });

  async function signIn(page: Page) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(a.email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/dashboard");
  }

  test("an out-of-stock row lists the colleague who has it, with a message for the patient", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
    await signIn(page);
    const row = page.getByRole("row").filter({ hasText: `E2E-REF-A-${run}` });
    await row.getByRole("button", { name: "Find Doliprane at nearby pharmacies" }).click();

    const dialog = page.getByRole("dialog", { name: "Who has Doliprane nearby?" });
    const colleague = dialog.getByRole("listitem").filter({ hasText: b.name });
    await expect(colleague).toBeVisible();
    await expect(colleague).toContainText("7 boxes");
    await expect(colleague).toContainText(/\d km/);
    await expect(dialog.getByRole("listitem").filter({ hasText: a.name })).toHaveCount(0);
    await expect(colleague.getByRole("link", { name: `Call ${b.name}` })).toHaveAttribute("href", "tel:023703891");

    await colleague.getByRole("button", { name: "Copy text for patient" }).click();
    const text = `Doliprane 1000 mg is available at ${b.name}, 6 rue des Tests, Bab Ezzouar. Referred by ${a.name} via dwa. Tel. 023 70 38 91.`;
    await expect(dialog.getByRole("status")).toHaveText(text);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    await expect(colleague.getByRole("button", { name: "Message copied" })).toBeVisible();
  });

  test("each opening reads the stock again: a colleague who ran out is no longer listed", async ({ page }) => {
    const emptied = await b.api.patch(`/stock/${bBatchId}`, { data: { total_quantity: 0 } });
    expect(emptied.status(), await emptied.text()).toBe(200);

    await signIn(page);
    await page.getByRole("row").filter({ hasText: `E2E-REF-A-${run}` }).getByRole("button", { name: "Find Doliprane at nearby pharmacies" }).click();
    const dialog = page.getByRole("dialog", { name: "Who has Doliprane nearby?" });
    // The search really answered (a list or "nobody", not an error)...
    await expect(dialog.getByText("Nobody nearby lists it right now.", { exact: false }).or(dialog.getByRole("listitem").first())).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    // ...and other pharmacies may have it, but this colleague doesn't any more.
    await expect(dialog.getByRole("listitem").filter({ hasText: b.name })).toHaveCount(0);
  });

  test("a batch in stock has no Nearby button", async ({ page }) => {
    const restock = await a.api.post(`/pharmacies/${a.pharmacyId}/stock`, {
      data: { medicine_id: medicineId, batch_barcode: `E2E-REF-A2-${run}`, expiry_date: algiersDate(300), total_quantity: 50 },
    });
    expect(restock.status(), await restock.text()).toBe(201);
    aRestockId = (await restock.json()).id;
    await signIn(page);
    const row = page.getByRole("row").filter({ hasText: `E2E-REF-A2-${run}` });
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: /nearby pharmacies/ })).toHaveCount(0);
  });
});

import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/*
 * The missed-demand panel against the real API and database. Same rules as
 * stock.spec.ts: runs only with E2E_API_URL set, against a disposable
 * database. The pharmacy gets a wilaya name of its own, so the missed
 * searches it sees are exactly the ones this test logs.
 */
const API = process.env.E2E_API_URL;
const run = Date.now().toString(36);
const WILAYA = `E2E W ${run}`;
const email = `e2e-demand-${run}@example.test`;
const password = `e2e-${run}-password`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));
const DOLIPRANE_EAN = "6130000002873"; // Doliprane 1000 mg
const AUGMENTIN_EAN = "6130000031637"; // Augmentin 1 g/125 mg

test.describe("missed demand on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial" });

  let api: APIRequestContext;
  let pharmacyId = "";
  const ids: Record<string, string> = {};

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: API });
    const res = await api.post("/auth/sign-up", {
      data: {
        full_name: "E2E Demand Pharmacist",
        email,
        password,
        license_number: `E2E-D-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: { name: `E2E Demand Pharmacy ${run}`, wilaya: WILAYA, commune: "Test", address: "8 rue des Tests" },
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    pharmacyId = (await res.json()).pharmacies[0].id;
    for (const ean of [DOLIPRANE_EAN, AUGMENTIN_EAN]) {
      const found = await (await api.get("/medicines", { params: { q: ean, limit: 5 } })).json();
      ids[ean] = found.find((m: { barcode_ean: string | null }) => m.barcode_ean === ean).id;
    }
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
  }

  /** What the public search logs when a patient finds nothing (POST /search/log). */
  async function missedSearch(raw: string, medicineId: string | null) {
    const res = await api.post("/search/log", { data: { raw_query: raw, wilaya: WILAYA, medicine_id: medicineId, results_count: 0, found_in_stock: false } });
    expect(res.status(), await res.text()).toBe(201);
  }

  const panel = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Missed demand, last 30 days" }) });

  test("nothing missed yet: the empty message", async ({ page }) => {
    await signIn(page);
    await expect(panel(page).getByText("No missed searches in the last 30 days.")).toBeVisible();
  });

  test("missed searches, most searched first, with what this pharmacy has", async ({ page }) => {
    for (let i = 0; i < 3; i++) await missedSearch("doliprane", ids[DOLIPRANE_EAN]);
    await missedSearch("augmentin", ids[AUGMENTIN_EAN]);
    // Free text that matched no medicine: counted in the total, not listed.
    await missedSearch("e2e unknown medicine", null);
    await missedSearch("e2e unknown medicine", null);
    // This pharmacy has 4 boxes of Doliprane.
    const added = await api.post(`/pharmacies/${pharmacyId}/stock`, {
      data: { medicine_id: ids[DOLIPRANE_EAN], batch_barcode: `E2E-DEM-${run}`, expiry_date: algiersDate(200), total_quantity: 4 },
    });
    expect(added.status(), await added.text()).toBe(201);

    await signIn(page);
    const p = panel(page);
    await expect(p.getByText("6 searches in your wilaya found no stock.")).toBeVisible();
    const items = p.getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Doliprane");
    await expect(items.nth(0)).toContainText("3 searches");
    await expect(items.nth(0)).toContainText("you have 4");
    await expect(items.nth(1)).toContainText("Augmentin");
    await expect(items.nth(1)).toContainText("1 searches");
    await expect(items.nth(1)).toContainText("you have none");
  });
});

import AxeBuilder from "@axe-core/playwright";
import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import { translate, type Locale, type MessageKey } from "../src/lib/i18n";

/*
 * The patient side, end to end, against the real API and database (flows A
 * and B of docs/testing/frontend-e2e-test-plan.md, plus the deposit, a cancel,
 * an unknown reservation and axe on the patient pages). Patients are guests:
 * no account, only a name and a mobile number when they reserve.
 *
 * Same rules as stock.spec.ts: runs only with E2E_API_URL set, against a
 * disposable database. The test pharmacy is put at the search page's default
 * point (lib/format.ts DEFAULT_ORIGIN), so it is the nearest result. It stocks
 * DIOSMECTA, which no other spec touches (refer.spec.ts counts Doliprane
 * pharmacies, a11y.spec.ts uses Augmentin).
 */
const API = process.env.E2E_API_URL;
const run = Date.now().toString(36);
const email = `e2e-patient-${run}@example.test`;
const password = `e2e-${run}-password`;
const pharmacyName = `E2E Patient Pharmacy ${run}`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
const MEDICINE_EAN = "6130000022888"; // DIOSMECTA 3G/SACHET, from the catalogue seed
const ORIGIN = { lat: 36.7856, lng: 3.0603 };
const PHONE = "0555 12 34 56";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));
const en = (key: MessageKey, vars?: Record<string, string | number>) => translate("en", key, vars);

test.describe("patient side on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial", timeout: 90_000 });

  /** Signed in as the test pharmacist (the sign-up cookie). Plays the pharmacy's part. */
  let pharmacist: APIRequestContext;
  let pharmacyId = "";
  let medicineId = "";

  test.beforeAll(async () => {
    pharmacist = await request.newContext({ baseURL: API });
    const signUp = await pharmacist.post("/auth/sign-up", {
      data: {
        full_name: "E2E Patient-side Pharmacist",
        email,
        password,
        license_number: `E2E-PT-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: {
          name: pharmacyName,
          wilaya: "Alger",
          commune: "Alger Centre",
          address: "3 rue des Tests",
          location: ORIGIN,
          opening_hours: { mon_fri: "00:00-23:59", sat: "00:00-23:59", sun: "00:00-23:59" },
        },
      },
    });
    expect(signUp.status(), await signUp.text()).toBe(201);
    pharmacyId = (await signUp.json()).pharmacies[0].id;
    const found = await (await pharmacist.get("/medicines", { params: { q: MEDICINE_EAN, limit: 5 } })).json();
    medicineId = found.find((m: { barcode_ean: string | null }) => m.barcode_ean === MEDICINE_EAN).id;
    const added = await pharmacist.post(`/pharmacies/${pharmacyId}/stock`, {
      data: { medicine_id: medicineId, batch_barcode: `E2E-PT-${run}`, expiry_date: algiersDate(120), total_quantity: 10, price_dzd: 450 },
    });
    expect(added.status(), await added.text()).toBe(201);
  });

  test.afterAll(async () => {
    await pharmacist?.dispose();
  });

  /** What GET /search says this pharmacy has of the test medicine, as a patient sees it. */
  async function available(): Promise<number> {
    const guest = await request.newContext({ baseURL: API });
    const res = await guest.get("/search", { params: { q: MEDICINE_EAN, lat: ORIGIN.lat, lng: ORIGIN.lng, radius_m: 1000, limit: 50, log: "false" } });
    const body = await res.json();
    await guest.dispose();
    return body.results.find((r: { pharmacy_id: string }) => r.pharmacy_id === pharmacyId)?.total_available ?? 0;
  }

  async function reserveFromDialog(page: Page, { deposit = false } = {}) {
    const dialog = page.getByRole("dialog", { name: en("res.title") });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(en("res.name")).fill("E2E Patient");
    await dialog.getByLabel(en("common.phone")).fill(PHONE);
    if (deposit) await dialog.getByLabel(/Guarantee it/).check();
    await dialog.getByLabel(en("consent.label")).check();
    await dialog.getByRole("button", { name: en("res.send") }).click();
  }

  const reservationUrl = /\/reservation\/([0-9a-f-]{36})/;

  test("search finds the pharmacy, reserve, the pharmacy confirms and hands it over, the patient rates it", async ({ page }) => {
    // A3: the patient searches by name and sees the new pharmacy first, in stock.
    await page.goto("/search?q=Diosmecta");
    const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: pharmacyName }) });
    await expect(row).toBeVisible();
    await expect(row).toContainText(en("status.in"));
    await expect(row).toContainText("Alger Centre");

    // B1-B2: reserve one box as a guest.
    await row.getByRole("button", { name: en("res.button") }).click();
    await reserveFromDialog(page);
    await page.waitForURL(reservationUrl);
    const reservationId = reservationUrl.exec(page.url())![1];
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(en("rv.st.pending"));
    await expect(page.getByText(en("rv.code"))).toBeVisible();
    await expect(page.getByText(/^\d{6}$/).first()).toBeVisible();
    expect(await available()).toBe(9);

    // B3-B5: the pharmacy confirms, marks it ready, then hands it over. The page follows.
    const step = async (path: string, method: "patch" | "post", status: string, heading: MessageKey) => {
      const res = await pharmacist[method](path, { data: { status } });
      expect(res.status(), await res.text()).toBe(200);
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(en(heading));
    };
    await step(`/reservations/${reservationId}`, "patch", "confirmed_held", "rv.st.confirmed");
    await step(`/reservations/${reservationId}`, "patch", "ready_for_pickup", "rv.st.ready");
    await step(`/reservations/${reservationId}/close`, "post", "completed", "rv.st.completed");

    // B6: the guest rates the visit, once.
    await expect(page.getByRole("button", { name: en("rv.cancel") })).toHaveCount(0);
    await page.getByRole("radio", { name: en("rv.stars", { n: 4 }) }).click();
    await page.getByRole("button", { name: en("rv.rateSend") }).click();
    await expect(page.getByText(en("rv.rateThanks"))).toBeVisible();
    const ratings = await (await pharmacist.get(`/pharmacies/${pharmacyId}/ratings`)).json();
    expect(ratings).toMatchObject({ count: 1 });

    // "My dwa" lists the reservation from this browser's memory, without an account.
    await page.goto("/me");
    await expect(page.getByRole("link", { name: new RegExp(pharmacyName) }).first()).toBeVisible();
  });

  test("from the pharmacy page: reserve with a demo deposit, pay it, the hold is confirmed", async ({ page }) => {
    // A4: the pharmacy's own page, and its "check a medicine here" box.
    await page.goto(`/pharmacy/${pharmacyId}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(pharmacyName);
    await page.getByLabel(en("ph.filterLabel")).fill("Diosm");
    const line = page.getByRole("row").filter({ hasText: "DIOSMECTA" });
    await expect(line).toContainText(en("status.in"));

    // C1: with the deposit the browser goes to the (demo) checkout first.
    await line.getByRole("button", { name: en("res.button") }).click();
    await reserveFromDialog(page, { deposit: true });
    await page.waitForURL(/\/pay\/demo/);
    await expect(page.getByText(en("pay.test"))).toBeVisible();
    await page.getByRole("button", { name: /\(test\)$/ }).click();

    await page.waitForURL(/\/reservation\/[0-9a-f-]{36}\?checkout=returned/);
    await expect(page.getByText(en("rv.unverified"))).toBeVisible();
    await expect(page.getByText(/paid\. It’s already deducted above\./)).toBeVisible();
    // A paid deposit confirms the hold.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(en("rv.st.confirmed"));
  });

  test("the guest cancels: the box goes back on the shelf", async ({ page }) => {
    const before = await available();
    await page.goto("/search?q=Diosmecta");
    const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: pharmacyName }) });
    await row.getByRole("button", { name: en("res.button") }).click();
    await reserveFromDialog(page);
    await page.waitForURL(reservationUrl);
    expect(await available()).toBe(before - 1);

    await page.getByRole("button", { name: en("rv.cancel") }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(en("rv.st.cancelled"));
    expect(await available()).toBe(before);
  });

  test("an unknown reservation link says so, with a way back to search", async ({ page }) => {
    await page.goto("/reservation/00000000-0000-4000-8000-000000000000");
    await expect(page.getByText(en("rv.notFound"))).toBeVisible();
    await expect(page.getByRole("link", { name: en("rv.searchCta") })).toBeVisible();
  });

  // Plan section 5: axe on the patient pages, left to right and right to left.
  for (const locale of ["en", "ar"] as const satisfies readonly Locale[]) {
    test(`patient pages pass axe (${locale})`, async ({ page, baseURL }) => {
      const t = (key: MessageKey) => translate(locale, key);
      await page.context().addCookies([{ name: "dwa-lang", value: locale, url: baseURL! }]);
      const found: string[] = [];
      const check = async (screen: string, scope?: string) => {
        let builder = new AxeBuilder({ page }).withTags(WCAG);
        if (scope) builder = builder.include(scope);
        const { violations } = await builder.analyze();
        for (const v of violations) for (const n of v.nodes) found.push(`${screen}: [${v.impact}] ${v.id}: ${v.help} -> ${n.target.join(" ")}${n.failureSummary ? `\n      ${n.failureSummary.replace(/\n/g, "\n      ")}` : ""}`);
      };
      // Pages settle (animations, data) before they are checked.
      const settle = async () => {
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
        await page.waitForTimeout(400);
      };

      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await settle();
      await check("home");

      await page.goto("/search?q=Diosmecta");
      const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: pharmacyName }) });
      await expect(row).toBeVisible();
      await settle();
      await check("search");
      await row.getByRole("button", { name: t("res.button") }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(400);
      await check("reserve dialog", '[role="dialog"]');
      await page.keyboard.press("Escape");

      await page.goto(`/pharmacy/${pharmacyId}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(pharmacyName);
      await settle();
      await check("pharmacy page");

      // A reservation made through the API, then remembered by this browser as the site does.
      const guest = await request.newContext({ baseURL: API });
      const made = await guest.post("/reservations", { data: { pharmacy_id: pharmacyId, medicine_id: medicineId, quantity: 1, full_name: "E2E Axe", phone: "0555000010" } });
      expect(made.status(), await made.text()).toBe(201);
      const reservationId = (await made.json()).id;
      await guest.dispose();
      await page.goto(`/reservation/${reservationId}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("rv.st.pending"));
      await settle();
      await check("reservation");

      await page.goto("/me");
      await settle();
      await check("my dwa");

      expect(found, `axe found ${found.length} problem(s):\n${found.join("\n")}`).toEqual([]);
    });
  }
});

import AxeBuilder from "@axe-core/playwright";
import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import { translate, type Locale, type MessageKey } from "../src/lib/i18n";

/*
 * Automated accessibility check of the pharmacist dashboard with axe-core:
 * the WCAG 2.1 A and AA rules (labels, names, contrast, ARIA, landmarks...),
 * in English and in Arabic (right to left), on the page and inside each of
 * its dialogs. axe finds about a third of real problems; keyboard use and
 * Arabic layout still need a person to check them on a screen.
 *
 * Same rules as stock.spec.ts: runs only with E2E_API_URL set, against a
 * disposable database. It signs up its own pharmacy with stock, a
 * reservation and a prescription, so every panel has content to check.
 */
const API = process.env.E2E_API_URL;
const run = Date.now().toString(36);
const email = `e2e-a11y-${run}@example.test`;
const password = `e2e-${run}-password`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
// A real 1×1 PNG: the API checks the file's first bytes, not its name.
const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
// Augmentin, from the catalogue seed. Not Doliprane: refer.spec.ts expects its own colleague
// among the 5 nearest pharmacies with Doliprane, so this file adds none.
const MEDICINE_EAN = "6130000031637";
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/** axe's findings as one readable line per problem, so a failure says what to fix and where. */
async function violations(page: Page, scope?: string): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(WCAG);
  if (scope) builder = builder.include(scope);
  const { violations } = await builder.analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `[${v.impact}] ${v.id}: ${v.help} -> ${n.target.join(" ")}${n.failureSummary ? `\n      ${n.failureSummary.replace(/\n/g, "\n      ")}` : ""}`));
}

test.describe("dashboard accessibility (axe, WCAG 2.1 AA)", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  // Each test loads the whole dashboard and runs axe several times: slower than the others.
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  let api: APIRequestContext;

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: API });
    const signUp = await api.post("/auth/sign-up", {
      data: {
        full_name: "E2E A11y Pharmacist",
        email,
        password,
        license_number: `E2E-A-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: { name: `E2E A11y Pharmacy ${run}`, wilaya: "Alger", commune: "Bab Ezzouar", address: "9 rue des Tests" },
      },
    });
    expect(signUp.status(), await signUp.text()).toBe(201);
    const pharmacyId = (await signUp.json()).pharmacies[0].id;
    const found = await (await api.get("/medicines", { params: { q: MEDICINE_EAN, limit: 5 } })).json();
    const medicineId = found.find((m: { barcode_ean: string | null }) => m.barcode_ean === MEDICINE_EAN).id;

    // One batch in stock (reservable), one almost empty (low stock: shows the Nearby button).
    for (const [code, qty] of [[`E2E-A11Y-1-${run}`, 20], [`E2E-A11Y-2-${run}`, 1]] as const) {
      const added = await api.post(`/pharmacies/${pharmacyId}/stock`, { data: { medicine_id: medicineId, batch_barcode: code, expiry_date: algiersDate(60), total_quantity: qty } });
      expect(added.status(), await added.text()).toBe(201);
    }

    // A guest reserves and sends a prescription, as the public site does.
    const guest = await request.newContext({ baseURL: API });
    const reserved = await guest.post("/reservations", { data: { pharmacy_id: pharmacyId, medicine_id: medicineId, quantity: 1, full_name: "E2E Guest", phone: "0555000009" } });
    expect(reserved.status(), await reserved.text()).toBe(201);
    const rx = await guest.post("/prescriptions", { data: { phone: "0555000009", full_name: "E2E Guest", wilaya: "Alger", notes: `E2E a11y ${run}`, image: PHOTO } });
    expect(rx.status(), await rx.text()).toBe(201);
    await guest.dispose();
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  async function openDashboard(page: Page, locale: Locale) {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/dashboard");
    if (locale !== "en") {
      await page.context().addCookies([{ name: "dwa-lang", value: locale, url: page.url() }]);
      await page.reload();
    }
    await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    // Wait until every panel has loaded, so axe checks the real content and not skeletons.
    await expect(page.getByRole("spinbutton").first()).toBeVisible();
    await expect(page.locator("section#prescriptions").getByText(`E2E a11y ${run}`)).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  }

  for (const locale of ["en", "fr", "ar"] as const) {
    const t = (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars);

    test(`dashboard and its dialogs pass axe (${locale})`, async ({ page }) => {
      await openDashboard(page, locale);
      const found: string[] = [];
      const check = async (screen: string, scope?: string) => {
        for (const v of await violations(page, scope)) found.push(`${screen}: ${v}`);
      };

      await check("dashboard");

      const dialogs: { name: string; open: () => Promise<void> }[] = [
        { name: "add batch", open: () => page.getByRole("button", { name: t("dash.add"), exact: true }).first().click() },
        { name: "scan", open: () => page.getByRole("button", { name: t("scan.button"), exact: true }).click() },
        { name: "duty shifts", open: () => page.getByRole("button", { name: new RegExp(`${t("shift.manage")}$`) }).click() },
        { name: "refer", open: () => page.getByRole("button", { name: /Augmentin/ }).filter({ hasText: t("ref.button") }).first().click() },
        { name: "pharmacy details", open: () => page.getByRole("button", { name: t("settings.button"), exact: true }).click() },
      ];
      for (const d of dialogs) {
        await d.open();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        // Let the open animation finish: contrast is measured on the final colours.
        await page.waitForTimeout(400);
        await check(d.name, '[role="dialog"]');
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }

      expect(found, `axe found ${found.length} problem(s):\n${found.join("\n")}`).toEqual([]);
    });
  }

  // What axe cannot see: where the keyboard focus goes. When a button is
  // replaced by an "are you sure?" question, focus must land on the safe
  // answer, and come back to the button when the person changes their mind.
  test("inline confirmations keep the keyboard focus (en)", async ({ page }) => {
    await openDashboard(page, "en");

    const row = page.getByRole("row").filter({ hasText: `E2E-A11Y-1-${run}` });
    const remove = row.getByRole("button", { name: /^Delete batch of / });
    await remove.focus();
    await page.keyboard.press("Enter");
    await expect(row.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter"); // on Cancel
    await expect(remove).toBeFocused();

    const reservation = page.locator("section#reservations li").first();
    const decline = reservation.getByRole("button", { name: /^Decline / });
    await decline.focus();
    await page.keyboard.press("Enter");
    await expect(reservation.getByRole("button", { name: "Keep it" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(decline).toBeFocused();

    // Dialogs (Radix) give focus back to the button that opened them.
    const add = page.getByRole("button", { name: "Add a batch", exact: true }).first();
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Add a batch" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(add).toBeFocused();
  });
});

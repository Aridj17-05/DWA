import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/*
 * The on-duty (garde) rota on the dashboard, against the real API and
 * database. Same rules as stock.spec.ts: runs only with E2E_API_URL set,
 * against a disposable database.
 */
const API = process.env.E2E_API_URL;
const run = Date.now().toString(36);
const email = `e2e-shift-${run}@example.test`;
const password = `e2e-${run}-password`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
const algiersDate = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date(Date.now() + days * 86_400_000));

test.describe("on-duty shifts on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial" });

  let api: APIRequestContext;
  let pharmacyId = "";

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: API });
    const res = await api.post("/auth/sign-up", {
      data: {
        full_name: "E2E Shift Pharmacist",
        email,
        password,
        license_number: `E2E-S-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: { name: `E2E Shift Pharmacy ${run}`, wilaya: "Alger", commune: "Bab Ezzouar", address: "7 rue des Tests" },
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    pharmacyId = (await res.json()).pharmacies[0].id;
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

  const badge = (page: Page) => page.getByRole("button", { name: /Manage on-duty shifts$/ });

  test("add a night shift, see it on the badge and after a reload, then remove it", async ({ page }) => {
    await signIn(page);
    await expect(badge(page)).toHaveText("No garde shift scheduled");
    await badge(page).click();
    const dialog = page.getByRole("dialog", { name: "On-duty shifts (garde)" });
    await expect(dialog.getByText("No upcoming shift.")).toBeVisible();

    // Tomorrow, 20:00 to 08:00: it ends the next morning.
    const tomorrow = algiersDate(1);
    await dialog.getByLabel("Date").fill(tomorrow);
    await dialog.getByLabel("Type").selectOption({ label: "Night" });
    await dialog.getByLabel("From").fill("20:00");
    await dialog.getByLabel("To").fill("08:00");
    await expect(dialog.getByText("Ends the next day.")).toBeVisible();
    await dialog.getByLabel("Note (optional)").fill("E2E rota");
    const added = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/pharmacies/${pharmacyId}/shifts`));
    await dialog.getByRole("button", { name: "Add shift" }).click();
    expect((await added).status()).toBe(201);

    await expect(dialog.getByRole("listitem").filter({ hasText: "Night" })).toContainText("E2E rota");
    // The server stored it in Algiers time: 20:00 is 19:00 UTC, and it ends the day after.
    const stored = await (await api.get(`/pharmacies/${pharmacyId}/shifts`)).json();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ shift_type: "night", duty_date: tomorrow, notes: "E2E rota" });
    expect(new Date(stored[0].starts_at).toISOString()).toBe(new Date(`${tomorrow}T19:00:00Z`).toISOString());
    expect(Date.parse(stored[0].ends_at) - Date.parse(stored[0].starts_at)).toBe(12 * 3_600_000);

    await page.keyboard.press("Escape");
    await expect(badge(page)).toContainText("De garde");
    await page.reload();
    await expect(badge(page)).toContainText("De garde");

    // Remove it: the list and the badge are empty again.
    await badge(page).click();
    const removed = page.waitForResponse((r) => r.request().method() === "DELETE" && /\/shifts\/[^/]+$/.test(r.url()));
    await dialog.getByRole("button", { name: /^Remove the shift of / }).click();
    expect((await removed).status()).toBe(200);
    await expect(dialog.getByText("No upcoming shift.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(badge(page)).toHaveText("No garde shift scheduled");
  });

  test("the server's refusals: a second shift of the same type that day, and a shift already over", async ({ page }) => {
    const day = algiersDate(2);
    const first = await api.post(`/pharmacies/${pharmacyId}/shifts`, {
      data: { duty_date: day, shift_type: "weekend", starts_at: `${day}T08:00:00+01:00`, ends_at: `${day}T20:00:00+01:00` },
    });
    expect(first.status(), await first.text()).toBe(201);

    await signIn(page);
    await badge(page).click();
    const dialog = page.getByRole("dialog", { name: "On-duty shifts (garde)" });
    await dialog.getByLabel("Date").fill(day);
    await dialog.getByLabel("Type").selectOption({ label: "Weekend" });
    await dialog.getByLabel("From").fill("09:00");
    await dialog.getByLabel("To").fill("18:00");
    await dialog.getByRole("button", { name: "Add shift" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("There is already a shift of this type on that day.");
    await expect(dialog.getByLabel("Date")).toHaveAttribute("aria-invalid", "true");

    // Yesterday, 08:00 to 09:00: over already.
    await dialog.getByLabel("Date").fill(algiersDate(-1));
    await dialog.getByLabel("Type").selectOption({ label: "Public holiday" });
    await dialog.getByLabel("From").fill("08:00");
    await dialog.getByLabel("To").fill("09:00");
    await dialog.getByRole("button", { name: "Add shift" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("This shift is already over.");
    await expect(dialog.getByLabel("To")).toHaveAttribute("aria-invalid", "true");

    // Only the first shift exists.
    expect(await (await api.get(`/pharmacies/${pharmacyId}/shifts`)).json()).toHaveLength(1);
  });
});

import { expect, request, test, type APIRequestContext } from "@playwright/test";

/*
 * FR-56: the pharmacist edits their pharmacy's details from the dashboard,
 * against the real API and database. Same rules as stock.spec.ts: runs only
 * with E2E_API_URL set, against a disposable database.
 */
const API = process.env.E2E_API_URL;
const run = Date.now().toString(36);
const email = `e2e-settings-${run}@example.test`;
const password = `e2e-${run}-password`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;

test.describe("pharmacy details on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");

  let api: APIRequestContext;
  let pharmacyId = "";

  test.beforeAll(async () => {
    api = await request.newContext({ baseURL: API });
    const res = await api.post("/auth/sign-up", {
      data: {
        full_name: "E2E Settings Pharmacist",
        email,
        password,
        license_number: `E2E-P-${run}`,
        license_file: LICENCE_PDF,
        pharmacy: { name: `E2E Settings Pharmacy ${run}`, wilaya: "Alger", commune: "Hydra", address: "1 rue des Tests" },
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    pharmacyId = (await res.json()).pharmacies[0].id;
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  test("edit the name, phone and hours; bad hours are refused before sending", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/dashboard");

    await page.getByRole("button", { name: "Pharmacy details" }).click();
    const dialog = page.getByRole("dialog", { name: "Your pharmacy's details" });
    await expect(dialog.getByLabel("Pharmacy name")).toHaveValue(`E2E Settings Pharmacy ${run}`);

    // Checked in the browser: nothing is sent.
    await dialog.getByLabel("Saturday").fill("all day");
    let patches = 0;
    page.on("request", (r) => {
      if (r.method() === "PATCH") patches++;
    });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Write hours as 08:00-20:00, or closed.");
    expect(patches).toBe(0);

    const renamed = `E2E Renamed Pharmacy ${run}`;
    await dialog.getByLabel("Pharmacy name").fill(renamed);
    await dialog.getByLabel("Pharmacy phone (optional)").fill("+213 21 00 00 00");
    await dialog.getByLabel("Saturday").fill("09:00-13:00");
    const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith(`/pharmacies/${pharmacyId}`));
    await dialog.getByRole("button", { name: "Save" }).click();
    expect((await saved).status()).toBe(200);
    await expect(dialog).toBeHidden();

    // The rail shows the new name (the session was reloaded), and the API stored it all.
    await expect(page.getByRole("complementary").getByText(renamed)).toBeVisible();
    const stored = await (await api.get(`/pharmacies/${pharmacyId}`)).json();
    expect(stored).toMatchObject({ name: renamed, phone: "+213 21 00 00 00", commune: "Hydra" });
    expect(stored.opening_hours).toMatchObject({ sat: "09:00-13:00" });

    // Opening again starts from the saved details.
    await page.getByRole("button", { name: "Pharmacy details" }).click();
    await expect(dialog.getByLabel("Pharmacy name")).toHaveValue(renamed);
    await expect(dialog.getByLabel("Saturday")).toHaveValue("09:00-13:00");
  });
});

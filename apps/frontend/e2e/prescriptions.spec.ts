import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/*
 * Prescriptions inbox and referrals against the real API and database: no
 * mocked responses. Same rules as stock.spec.ts: runs only with E2E_API_URL
 * set, against a disposable database (it signs up new pharmacies each run).
 */
const API = process.env.E2E_API_URL;
const WILAYA = "Alger";
const GUEST_PHONE = "0555000002";

const run = Date.now().toString(36);
const password = `e2e-${run}-password`;
const LICENCE_PDF = `data:application/pdf;base64,${Buffer.from("%PDF-1.4\n% e2e test licence\n").toString("base64")}`;
// A real 1×1 PNG: the API checks the file's first bytes, not its name.
const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

type Signed = { api: APIRequestContext; email: string; pharmacyId: string; name: string };

async function signUp(tag: string): Promise<Signed> {
  const api = await request.newContext({ baseURL: API });
  const email = `e2e-rx-${tag}-${run}@example.test`;
  const name = `E2E Rx ${tag.toUpperCase()} ${run}`;
  const res = await api.post("/auth/sign-up", {
    data: {
      full_name: `E2E Rx ${tag}`,
      email,
      password,
      license_number: `E2E-RX-${tag}-${run}`,
      license_file: LICENCE_PDF,
      pharmacy: { name, wilaya: WILAYA, commune: "Bab Ezzouar", address: "3 rue des Tests" },
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return { api, email, pharmacyId: (await res.json()).pharmacies[0].id, name };
}

/** A guest (no account) sends a prescription photo to the wilaya, as the public site does. */
async function guestSends(note: string) {
  const guest = await request.newContext({ baseURL: API });
  const res = await guest.post("/prescriptions", { data: { phone: GUEST_PHONE, full_name: "E2E Guest", wilaya: WILAYA, notes: note, image: PHOTO } });
  expect(res.status(), await res.text()).toBe(201);
  const rx = (await res.json()) as { id: string };
  await guest.dispose();
  return rx;
}

test.describe("prescriptions inbox on the real backend", () => {
  test.skip(!API, "set E2E_API_URL to a running backend with a disposable database");
  test.describe.configure({ mode: "serial" });

  let a: Signed; // the pharmacy under test
  let b: Signed; // a colleague in the same wilaya

  test.beforeAll(async () => {
    a = await signUp("a");
    b = await signUp("b");
  });

  test.afterAll(async () => {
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

  const inbox = (page: Page) => page.locator("section#prescriptions");
  const item = (page: Page, note: string) => inbox(page).getByRole("listitem").filter({ hasText: note });

  async function answer(page: Page, note: string) {
    const response = page.waitForResponse((r) => /\/prescriptions\/[^/]+\/responses$/.test(new URL(r.url()).pathname));
    await item(page, note).getByRole("button", { name: "Answer" }).click();
    return (await response).status();
  }

  test("answer with a referral: the patient sees it, with the colleague's details", async ({ page }) => {
    const note = `E2E note ${run} one`;
    const rx = await guestSends(note);
    await signIn(page);

    const it = item(page, note);
    await expect(it).toBeVisible();
    // The photo comes through its signed link and really loads.
    const photo = it.getByRole("img", { name: "Prescription photo" });
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);

    // "Has everything" can't come with a referral: the menu is off until another answer is chosen.
    const refer = it.getByLabel("Refer to a colleague");
    await expect(refer).toBeDisabled();
    await it.getByLabel("Availability").selectOption({ label: "Doesn’t have it" });
    await expect(refer).toBeEnabled();
    await refer.selectOption({ label: `Refer to ${b.name} (Bab Ezzouar)` });
    await it.getByLabel("Note for the patient").fill("Try our colleague nearby.");

    expect(await answer(page, note)).toBe(201);
    await expect(it).toContainText("You answered this prescription.");
    await expect(it.getByRole("button", { name: "Answer" })).toHaveCount(0);

    // The patient's page reads the answer, with the colleague they were sent to.
    const guest = await request.newContext({ baseURL: API });
    const view = await (await guest.get(`/prescriptions/${rx.id}`, { params: { phone: GUEST_PHONE } })).json();
    await guest.dispose();
    expect(view.status).toBe("answered");
    expect(view.responses).toHaveLength(1);
    expect(view.responses[0]).toMatchObject({
      availability_status: "unavailable",
      response_notes: "Try our colleague nearby.",
      pharmacy: { id: a.pharmacyId },
      referred_pharmacy: { id: b.pharmacyId, name: b.name },
    });

    // Still answered after a reload; the colleague's own answer shows as "1 other".
    const other = await b.api.post(`/prescriptions/${rx.id}/responses`, { data: { pharmacy_id: b.pharmacyId, availability_status: "available" } });
    expect(other.status(), await other.text()).toBe(201);
    await page.reload();
    await expect(item(page, note)).toContainText("You answered this prescription.");
    await expect(item(page, note)).toContainText("1 other pharmacies answered");
  });

  test("answered meanwhile (another device): 409 already_answered, the list refreshes", async ({ page }) => {
    const note = `E2E note ${run} two`;
    const rx = await guestSends(note);
    await signIn(page);
    await expect(item(page, note).getByRole("button", { name: "Answer" })).toBeVisible();

    // The same pharmacy answers from another device.
    const res = await a.api.post(`/prescriptions/${rx.id}/responses`, { data: { pharmacy_id: a.pharmacyId, availability_status: "partial" } });
    expect(res.status(), await res.text()).toBe(201);

    expect(await answer(page, note)).toBe(409);
    await expect(inbox(page).getByRole("alert")).toHaveText("Your pharmacy has already answered this prescription. The list has been refreshed.");
    await expect(item(page, note)).toContainText("You answered this prescription.");
  });

  test("closed by the patient meanwhile: 409 illegal_transition, it leaves the inbox", async ({ page }) => {
    const note = `E2E note ${run} three`;
    const rx = await guestSends(note);
    await signIn(page);
    await expect(item(page, note)).toBeVisible();

    const guest = await request.newContext({ baseURL: API });
    const closed = await guest.patch(`/prescriptions/${rx.id}`, { data: { phone: GUEST_PHONE, status: "closed" } });
    expect(closed.status(), await closed.text()).toBe(200);
    await guest.dispose();

    expect(await answer(page, note)).toBe(409);
    await expect(inbox(page).getByRole("alert")).toHaveText("The patient has closed this prescription. The list has been refreshed.");
    await expect(item(page, note)).toHaveCount(0);
  });
});

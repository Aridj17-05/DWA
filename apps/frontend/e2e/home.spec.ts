import { expect, test } from "@playwright/test";

/*
 * Smoke test: the production build starts and the home page renders with its
 * medicine search box. No backend is involved: the home page makes no API call.
 */
test("home page renders with the medicine search box", async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on("pageerror", (err) => pageErrors.push(err));

  const response = await page.goto("/");
  expect(response?.status(), "HTTP status of the home page").toBeLessThan(400);

  // Not the 404 page, and not Next.js's crash screen.
  await expect(page).toHaveTitle(/dwa/i);
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  await expect(page.getByText("Application error")).toHaveCount(0);

  // The search form at the top of the page (aria-label "Find a medicine") and its input.
  const search = page.getByRole("search", { name: "Find a medicine", exact: true });
  await expect(search).toBeVisible();
  await expect(search.getByRole("combobox", { name: "Medicine name or active ingredient" })).toBeVisible();

  expect(pageErrors, "uncaught errors in the page").toEqual([]);
});

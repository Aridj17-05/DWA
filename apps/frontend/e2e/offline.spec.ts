import { expect, test } from "@playwright/test";

/*
 * The offline banner reacts to the browser's own online/offline events (no
 * backend needed): Playwright switches the page's network off and on.
 */
test("offline banner appears without a connection and goes away when it is back", async ({ page, context }) => {
  await page.goto("/");
  const status = page.getByRole("status", { name: "Connection status" });
  await expect(status).toBeAttached();
  await expect(status).toHaveText("");

  await context.setOffline(true);
  await expect(status).toHaveText("You’re offline. Changes can’t be saved until the connection is back.");

  await context.setOffline(false);
  await expect(status).toHaveText("");
});

test("offline banner speaks the page's language, right to left in Arabic", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "dwa-lang", value: "ar", url: baseURL! }]);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  await context.setOffline(true);
  const status = page.getByRole("status", { name: "حالة الاتصال" });
  await expect(status).toHaveText("أنت غير متصل بالإنترنت. لا يمكن حفظ التغييرات قبل عودة الاتصال.");
  await context.setOffline(false);
  await expect(status).toHaveText("");
});

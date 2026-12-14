import { test, expect, type Page } from "@playwright/test";

const PASSWORD = "password123";
// Unique suffix so repeated runs don't collide on unique constraints.
const TAG = Date.now().toString().slice(-6);

async function login(page: Page, username: string) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/");
}

test.describe.serial("shop inventory", () => {
  const categoryName = `E2E Cat ${TAG}`;
  const templateName = `E2E Sizes ${TAG}`;
  const productName = `E2E Tee ${TAG}`;

  test("admin can create a category", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/dashboard/categories");
    await page.getByPlaceholder("e.g. Hoodies").fill(categoryName);
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByText(categoryName)).toBeVisible();
  });

  test("admin can create a variant template", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/dashboard/variant-templates");
    await page.getByPlaceholder("e.g. Clothing Sizes").fill(templateName);
    await page.getByPlaceholder("S, M, L, XL").fill("S, M, L");
    await page.getByRole("button", { name: "Add template" }).click();
    await expect(page.getByText(templateName)).toBeVisible();
  });

  test("admin can create a product using the template", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/dashboard/products/new");
    await page.getByPlaceholder("e.g. Classic Logo Tee").fill(productName);
    await page
      .getByRole("combobox")
      .first()
      .selectOption({ label: categoryName });
    // Prefill variants from the template we created.
    await page
      .locator('select[name="variantTemplateId"]')
      .selectOption({ label: `${templateName} (S/M/L)` });
    // Template prefilled three variant rows.
    await expect(page.getByPlaceholder("e.g. M")).toHaveCount(3);
    // One piece in the first size. Staff only see sizes that are on the shelf,
    // so a product created entirely empty would be invisible to the editor and
    // viewer tests below.
    await page.locator('input[type="number"]').first().fill("1");
    await page.getByRole("button", { name: "Create product" }).click();
    await page.waitForURL("**/dashboard/products");
    await expect(page.getByText(productName)).toBeVisible();
  });

  test("editor can adjust stock and it persists", async ({ page }) => {
    await login(page, "editor");
    await page.goto("/");
    // Expand our product's accordion.
    await page.getByRole("button", { name: new RegExp(productName) }).click();

    const inc = page.getByRole("button", { name: "Increase" }).first();
    const dec = page.getByRole("button", { name: "Decrease" }).first();
    await expect(inc).toBeVisible();

    // The first variant starts at 1 (the only size staff can see); increment
    // twice.
    await inc.click();
    await inc.click();
    // Quantity display sits between the two step buttons.
    const qty = page
      .locator("div", { has: dec })
      .locator("span")
      .filter({ hasText: /^\d+$/ })
      .first();
    await expect(qty).toHaveText("3");

    // Persist across a full reload.
    await page.reload();
    await page.getByRole("button", { name: new RegExp(productName) }).click();
    await expect(
      page
        .locator("div", { has: page.getByRole("button", { name: "Decrease" }).first() })
        .locator("span")
        .filter({ hasText: /^\d+$/ })
        .first(),
    ).toHaveText("3");
  });

  test("viewer sees quantities but no +/- controls", async ({ page }) => {
    await login(page, "viewer");
    await page.goto("/");
    await page.getByRole("button", { name: new RegExp(productName) }).click();
    await expect(
      page.getByRole("button", { name: "Increase" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Decrease" }),
    ).toHaveCount(0);
    // Quantity text still shows.
    await expect(page.getByText("in stock").first()).toBeVisible();
  });

  test("viewer is redirected away from the dashboard", async ({ page }) => {
    await login(page, "viewer");
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/$/);
  });
});

// There is no request gate (Next proxy) in front of the app: each page, server
// action and API route checks access itself. These pin that down.
test.describe("access is checked by every route", () => {
  test("anonymous visitors are sent to sign in", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login(\?|$)/);
    await page.goto("/dashboard/products");
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test("anonymous API calls are refused with 401", async ({ request }) => {
    const res = await request.post("/api/variants/does-not-exist/adjust", {
      data: { delta: 1 },
    });
    expect(res.status()).toBe(401);
  });

  test("viewer cannot open a dashboard page directly", async ({ page }) => {
    await login(page, "viewer");
    await page.goto("/dashboard/products");
    await expect(page).toHaveURL(/\/$/);
  });
});

// Money is for the admingg account only (moneyAccess), not every admin.
test.describe.serial("money section", () => {
  const note = `E2E note ${Date.now().toString().slice(-6)}`;

  test("an ordinary admin cannot see or open Money", async ({ page }) => {
    await login(page, "admin");
    await expect(page.getByRole("link", { name: "Money" })).toHaveCount(0);
    await page.goto("/money");
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/dashboard/employees");
    await expect(page.getByText("admingg")).toHaveCount(0);
  });

  test("admingg records money in and out and the balance follows", async ({ page }) => {
    await login(page, "admingg");
    await page.getByRole("link", { name: "Money" }).click();
    await expect(page.getByRole("heading", { name: "Money", exact: true })).toBeVisible();
    const balanceText = async () =>
      Number((await page.getByTestId("cash-balance").innerText()).replace(/[^\d-]/g, ""));
    const before = await balanceText();

    await page.getByRole("button", { name: "+ Money in" }).click();

    const inForm = page.locator("form", { has: page.getByRole("button", { name: "Add money in" }) });
    await inForm.getByPlaceholder("0").fill("250000");
    await inForm.getByRole("button", { name: "بيع" }).click();
    await inForm.locator('textarea[name="note"]').fill(note);
    await inForm.getByRole("button", { name: "Add money in" }).click();
    await expect(page.getByText(note)).toBeVisible();

    await page.getByRole("button", { name: "− Money out" }).click();

    const outForm = page.locator("form", { has: page.getByRole("button", { name: "Add money out" }) });
    await outForm.getByPlaceholder("0").fill("50,000");
    await outForm.getByRole("button", { name: "توصيل" }).click();
    await outForm.getByRole("button", { name: "Add money out" }).click();

    await expect.poll(balanceText).toBe(before + 200000);
  });

  test("a partner-paid expense shows under يطلب and leaves the cash only when repaid", async ({ page }) => {
    await login(page, "admingg");
    await page.goto("/money");
    const bal = async () => Number((await page.getByTestId("cash-balance").innerText()).replace(/[^\d-]/g, ""));
    const before = await bal();
    const tag = `P${Date.now().toString().slice(-6)}`;
    await page.getByRole("button", { name: "− Money out" }).click();
    const outForm = page.locator("form", { has: page.getByRole("button", { name: "Add money out" }) });
    await outForm.getByPlaceholder("0").fill("30000");
    await outForm.getByRole("button", { name: "مواد" }).click();
    await outForm.getByRole("button", { name: "حسن", exact: true }).click();
    await outForm.locator('textarea[name="note"]').fill(tag);
    await outForm.getByRole("button", { name: "Add money out" }).click();
    const card = page.getByTestId("owed-حسن");
    await expect(card.getByText(tag)).toBeVisible();
    expect(await bal()).toBe(before);
    await card.locator("li", { hasText: tag }).getByRole("button", { name: "تسديد" }).click();
    await card.locator("li", { hasText: tag }).getByRole("button", { name: /تم التسديد/ }).click();
    await expect.poll(bal).toBe(before - 30000);
  });

  test("a partner can be paid back part of an expense", async ({ page }) => {
    await login(page, "admingg");
    await page.goto("/money");
    const bal = async () => Number((await page.getByTestId("cash-balance").innerText()).replace(/[^\d-]/g, ""));
    const before = await bal();
    const tag = `Part${Date.now().toString().slice(-6)}`;
    await page.getByRole("button", { name: "− Money out" }).click();
    const outForm = page.locator("form", { has: page.getByRole("button", { name: "Add money out" }) });
    await outForm.getByPlaceholder("0").fill("30000");
    await outForm.locator('input[name="category"]').fill(tag);
    await outForm.getByRole("button", { name: "حسين", exact: true }).click();
    await outForm.getByRole("button", { name: "Add money out" }).click();
    const row = page.getByTestId("owed-حسين").locator("li", { hasText: tag });
    await row.getByRole("button", { name: "تسديد" }).click();
    await row.getByRole("button", { name: "تحديد المبلغ" }).click();
    await row.getByLabel("Amount paid back").fill("10000");
    await row.getByRole("button", { name: "تسديد" }).click();
    await expect(row.getByText("20,000")).toBeVisible();
    await expect(row.getByText("من 30,000")).toBeVisible();
    await expect.poll(bal).toBe(before - 10000);
    // more than what is left is refused
    await row.getByRole("button", { name: "تسديد" }).click();
    await row.getByRole("button", { name: "تحديد المبلغ" }).click();
    await row.getByLabel("Amount paid back").fill("25000");
    await row.getByRole("button", { name: "تسديد" }).click();
    await expect(row.getByText(/Only 20,000 is left/)).toBeVisible();
  });

  test("opening balance can be saved as 0 with just a date", async ({ page }) => {
    await login(page, "admingg");
    await page.goto("/money");
    await page.locator("summary", { hasText: "Opening balance" }).click();
    const form = page.locator("form", { has: page.locator('input[name="openingBalance"]') });
    await form.locator('input[name="openingBalance"]').fill("0");
    await form.locator('input[name="openingDate"]').fill("2020-01-01");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("button", { name: "Saved" })).toBeVisible();
    await expect(form.getByText(/more than 0/)).toHaveCount(0);
  });

  test("Arabic-Indic digits are accepted in the amount", async ({ page }) => {
    await login(page, "admingg");
    await page.goto("/money");
    await page.getByRole("button", { name: "+ Money in" }).click();
    const inForm = page.locator("form", { has: page.getByRole("button", { name: "Add money in" }) });
    const box = inForm.getByPlaceholder("0");
    await box.fill("١٢٣٠٠٠");
    await expect(box).toHaveValue("123,000");
  });

  test("an unpaid partner expense stays out of the month's category totals", async ({ page }) => {
    await login(page, "admingg");
    await page.goto("/money");
    const cat = `Cat${Date.now().toString().slice(-6)}`;
    await page.getByRole("button", { name: "− Money out" }).click();
    const outForm = page.locator("form", { has: page.getByRole("button", { name: "Add money out" }) });
    await outForm.getByPlaceholder("0").fill("7000");
    await outForm.locator('input[name="category"]').fill(cat);
    await outForm.getByRole("button", { name: "حسين", exact: true }).click();
    await outForm.getByRole("button", { name: "Add money out" }).click();
    await expect(page.getByTestId("owed-حسين").getByText(cat)).toBeVisible();
    await expect(page.getByTestId("month-categories").getByText(cat)).toHaveCount(0);
  });
});

test("admin can rename a product from the Stock page", async ({ page }) => {
  await login(page, "admin");
  const row = page.locator("button[aria-expanded]:has(.truncate)").first();
  const old = (await row.locator(".truncate").first().innerText()).trim();
  await row.click();
  await page.getByRole("button", { name: "Rename" }).click();
  const box = page.getByLabel("Product name");
  const renamed = `${old} R`;
  await box.fill(renamed);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(renamed, { exact: true })).toBeVisible();
  // put it back
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Product name").fill(old);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(old, { exact: true }).first()).toBeVisible();
});

test("staff don't get the Rename button", async ({ page }) => {
  await login(page, "editor");
  await page.locator("button[aria-expanded]:has(.truncate)").first().click();
  await expect(page.getByRole("button", { name: "Rename" })).toHaveCount(0);
});

test("phone: bottom tab bar switches pages and a long debt note shows in full", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "admingg");
  const bar = page.locator("nav.fixed");
  await bar.getByRole("link", { name: "Money" }).click();
  await expect(page).toHaveURL(/\/money$/);
  const note = `ملاحظة طويلة ${Date.now()} ` + "تفاصيل الدين ".repeat(12);
  await page.getByRole("button", { name: "− Money out" }).click();
  const outForm = page.locator("form", { has: page.getByRole("button", { name: "Add money out" }) });
  await outForm.getByPlaceholder("0").fill("5000");
  await outForm.getByRole("button", { name: "مواد" }).click();
  await outForm.getByRole("button", { name: "حسن", exact: true }).click();
  await outForm.locator('textarea[name="note"]').fill(note);
  await outForm.getByRole("button", { name: "Add money out" }).click();
  const p = page.getByTestId("owed-حسن").getByText(note.trim());
  await expect(p).toBeVisible();
  // shown in full: the text box is not clipped
  expect(await p.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await bar.getByRole("link", { name: "Stock" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("monthly report is closed to admins without money access", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/money/report");
  await expect(page).toHaveURL(/\/$/);
});

test("monthly report: this month matches the Money page", async ({ page }) => {
  await login(page, "admingg");
  await page.goto("/money");
  const net = (await page.locator("dt", { hasText: "Net" }).locator("..").locator("dd").innerText()).trim();
  await page.getByRole("link", { name: "Monthly report" }).click();
  await expect(page.getByRole("heading", { name: "Monthly report" })).toBeVisible();
  const first = page.locator("li").first();
  await expect(first.getByText("so far")).toBeVisible();
  await expect(first.getByText(net, { exact: true })).toBeVisible();
});

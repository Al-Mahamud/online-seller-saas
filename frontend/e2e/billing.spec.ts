import type { APIRequestContext, Page } from "@playwright/test";
import { joinAsStaff, signUpWithBusiness } from "./support/accounts";
import { expectAccessible } from "./support/axe";
import { expect, test } from "./support/test";

const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
const banner = (page: Page) =>
  page
    .getByRole("status")
    .filter({ hasText: /ট্রায়াল|প্ল্যান|স্থগিত/ })
    .first();
const taka = (poisha: number) => `৳${new Intl.NumberFormat("bn-BD").format(poisha / 100)}`;
/** The dialog's own button: "বিকাশে ৳… দিন", "নগদে ৳… দিন" or "৳… পেমেন্ট করুন". */
const payButton = (page: Page) => page.getByRole("dialog").getByRole("button", { name: /(পেমেন্ট করুন|দিন)$/ });

async function businessId(request: APIRequestContext): Promise<string> {
  return ((await (await request.get("/api/v1/business")).json()) as { id: string }).id;
}

/** Puts the business in a status, as time, payments and the daily job would. */
async function setStatus(request: APIRequestContext, status: string, query = "") {
  const answer = await request.post(
    `/dev/subscription?businessId=${await businessId(request)}&status=${status}${query}`,
  );
  expect(answer.status()).toBe(204);
}

/** The plan's card, by its name as the server gives it. */
async function planCard(page: Page, code: string) {
  const plans = (await (await page.request.get("/api/v1/plans")).json()) as {
    code: string;
    nameBn: string;
    priceMonthly: number;
  }[];
  const plan = plans.find((one) => one.code === code);
  if (!plan) {
    throw new Error(`No plan ${code}`);
  }
  return { card: page.getByRole("article", { name: plan.nameBn, exact: true }), ...plan };
}

test("starts on Free, pays for Starter through the gateway, and the plan becomes active", async ({ page }) => {
  await signUpWithBusiness(page.request, { plan: "FREE" });
  await page.goto("/more");
  await page.getByRole("link", { name: "প্ল্যান ও পেমেন্ট" }).click();
  await expect(heading(page, "প্ল্যান ও পেমেন্ট")).toBeVisible();
  await expect(page.getByText("সবসময় ফ্রি, কোনো মেয়াদ নেই")).toBeVisible();
  await expect(page.getByText("শুধু আপনি", { exact: true })).toBeVisible();
  await expect(page.getByText("এখনো কোনো ইনভয়েস নেই।")).toBeVisible();
  const free = await planCard(page, "FREE");
  await expect(free.card.getByRole("button", { name: "আপনার এখনকার প্ল্যান" })).toBeDisabled();
  await expectAccessible(page);

  await page.getByRole("group", { name: "কত দিনের জন্য" }).getByRole("button", { name: "৬ মাস" }).click();
  const starter = await planCard(page, "STARTER");
  await expect(starter.card).toContainText(taka(starter.priceMonthly * 6));
  await starter.card.getByRole("button", { name: "এই প্ল্যান নিন" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: /^৬ মাস/ })).toBeChecked();
  // bKash first: most sellers pay with it.
  await expect(dialog.getByRole("radio", { name: /বিকাশ/ })).toBeChecked();
  await expect(payButton(page)).toHaveText(`বিকাশে ${taka(starter.priceMonthly * 6)} দিন`);
  await dialog.getByRole("radio", { name: /^১ মাস/ }).check();
  await expect(payButton(page)).toHaveText(`বিকাশে ${taka(starter.priceMonthly)} দিন`);
  await dialog.getByRole("radio", { name: /^৬ মাস/ }).check();
  await expectAccessible(page);

  // The browser's return proves nothing: the page waits until the server says it's paid.
  let answers = 0;
  await page.route("**/api/v1/billing/invoices/*", async (route) => {
    const response = await route.fetch();
    answers += 1;
    if (answers <= 2) {
      await route.fulfill({ response, json: { ...(await response.json()), status: "OPEN", paidAt: null } });
    } else {
      await route.fulfill({ response });
    }
  });
  await payButton(page).click();
  await expect(page.getByRole("heading", { name: "Test gateway" })).toBeVisible();
  await expect(page.getByText("Opens on: bkash")).toBeVisible();
  await page.getByRole("link", { name: "Pay", exact: true }).click();
  await expect(page).toHaveURL(/\/billing\/return\?result=success/);
  await expect(page.getByText("পেমেন্ট নিশ্চিত হওয়ার অপেক্ষায় আছি।", { exact: false })).toBeVisible();
  await expect(page.getByText(`${taka(starter.priceMonthly * 6)} পেমেন্ট পাওয়া গেছে।`, { exact: false })).toBeVisible({
    timeout: 15_000,
  });
  await expectAccessible(page);

  await page.getByRole("link", { name: "প্ল্যান পাতায় যান" }).click();
  await expect(page.getByText("চালু", { exact: true })).toBeVisible();
  await expect(page.getByText(/পর্যন্ত পরিশোধিত/)).toBeVisible();
  const billing = (await (await page.request.get("/api/v1/billing")).json()) as {
    status: string;
    plan: { code: string };
  };
  expect(billing).toMatchObject({ status: "ACTIVE", plan: { code: "STARTER" } });

  // The invoice, and its page to print.
  await page.getByRole("link", { name: /^MJ-/ }).filter({ visible: true }).click();
  await expect(heading(page, /^MJ-/)).toBeVisible();
  await expect(page.getByText("পরিশোধিত", { exact: false }).first()).toBeVisible();
  await expectAccessible(page);
  const [printed] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("link", { name: "প্রিন্ট বা PDF" }).click(),
  ]);
  await expect(printed.getByText(/MJ-/).first()).toBeVisible();
});

test("a failed or cancelled payment changes nothing, and says so", async ({ page }) => {
  await signUpWithBusiness(page.request, { plan: "FREE" });
  const pay = async (choice: string) => {
    await page.goto("/billing");
    await (await planCard(page, "STARTER")).card.getByRole("button", { name: "এই প্ল্যান নিন" }).click();
    await payButton(page).click();
    await page.getByRole("link", { name: choice, exact: true }).click();
  };

  await pay("Fail");
  await expect(page).toHaveURL(/result=fail/);
  await expect(page.getByText("পেমেন্ট হয়নি।", { exact: false })).toBeVisible();
  await pay("Cancel");
  await expect(page).toHaveURL(/result=cancel/);
  await expect(page.getByText("আপনি পেমেন্ট বাতিল করেছেন।", { exact: false })).toBeVisible();

  // Neither adds a row to the invoices.
  await page.goto("/billing");
  await expect(page.getByText("সবসময় ফ্রি, কোনো মেয়াদ নেই")).toBeVisible();
  await expect(page.getByText("এখনো কোনো ইনভয়েস নেই।")).toBeVisible();
});

test("a wallet the gateway refuses says so, and a card or another way is chosen on the gateway's page", async ({
  page,
}) => {
  await signUpWithBusiness(page.request, { plan: "FREE" });
  await page.goto("/billing");
  const starter = await planCard(page, "STARTER");
  await starter.card.getByRole("button", { name: "এই প্ল্যান নিন" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /নগদ/ }).check();
  await expect(payButton(page)).toHaveText(`নগদে ${taka(starter.priceMonthly * 10)} দিন`);

  await page.route("**/api/v1/billing/checkout", (route) =>
    route.fulfill({
      status: 502,
      contentType: "application/problem+json",
      json: {
        status: 502,
        title: "Bad Gateway",
        detail: "The payment could not be started.",
        code: "billing.gateway_error",
      },
    }),
  );
  await payButton(page).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "নগদে এখন দেওয়া যাচ্ছে না। বিকাশ বা কার্ডে দিন, অথবা একটু পরে আবার নগদে চেষ্টা করুন।",
  );
  await expect(dialog.getByText("এখন বন্ধ")).toBeVisible();
  await expectAccessible(page);
  await page.unroute("**/api/v1/billing/checkout");

  await dialog.getByRole("radio", { name: /^কার্ড বা অন্য উপায়ে/ }).check();
  await expect(dialog.getByText("পরের পাতায় পেমেন্ট শেষ করে আবার এখানে ফিরবেন।")).toBeVisible();
  await expect(payButton(page)).toHaveText(`${taka(starter.priceMonthly * 10)} পেমেন্ট করুন`);
  await payButton(page).click();
  await expect(page.getByText("Opens on: every way")).toBeVisible();
});

test("a bank transfer gives the steps, and its page keeps them", async ({ page }) => {
  await signUpWithBusiness(page.request, { plan: "FREE" });
  await page.goto("/billing");
  const starter = await planCard(page, "STARTER");
  await starter.card.getByRole("button", { name: "এই প্ল্যান নিন" }).click();
  const dialog = page.getByRole("dialog");
  // A year, as the page offers first: ten months' price.
  await dialog.getByRole("radio", { name: /^ব্যাংক ট্রান্সফার/ }).check();
  await dialog.getByRole("button", { name: "ব্যাংকের তথ্য দেখুন" }).click();

  await expect(heading(page, /^MJ-/)).toBeVisible();
  const number = (await heading(page, /^MJ-/).textContent()) as string;
  await expect(page.getByText(`এই অ্যাকাউন্টে ${taka(starter.priceMonthly * 10)} পাঠান`)).toBeVisible();
  await expect(page.getByText(`Reference: ${number}`, { exact: false })).toBeVisible();
  await expect(page.getByText("রেফারেন্সে ইনভয়েস নম্বর লিখুন")).toBeVisible();
  await expectAccessible(page);

  // Listed once it's paid, not before; its own link still leads back to the steps.
  const url = page.url();
  await page.goto("/billing");
  await expect(page.getByText("সবসময় ফ্রি, কোনো মেয়াদ নেই")).toBeVisible();
  await expect(page.getByText("এখনো কোনো ইনভয়েস নেই।")).toBeVisible();
  await page.goto(url);
  await expect(page.getByText(`Reference: ${number}`, { exact: false })).toBeVisible();
});

test("upgrades for the prorated amount, and a cheaper plan waits for the renewal", async ({ page }) => {
  await signUpWithBusiness(page.request, { plan: "FREE" });
  await setStatus(page.request, "ACTIVE", "&plan=STARTER&days=10");
  await page.goto("/billing");

  // The amount on screen is what is charged.
  const pro = await planCard(page, "PRO");
  const quote = (await (await page.request.get("/api/v1/billing/quote?planCode=PRO")).json()) as { amount: number };
  expect(quote.amount).toBeGreaterThan(0);
  expect(quote.amount).toBeLessThan(pro.priceMonthly);
  await pro.card.getByRole("button", { name: "আপগ্রেড করুন" }).click();
  await expect(page.getByRole("dialog").getByText("শুধু পার্থক্যটুকু")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("radio", { name: /নগদ$|^নগদ/ })
    .check();
  await expect(payButton(page)).toHaveText(`নগদে ${taka(quote.amount)} দিন`);
  await payButton(page).click();
  // SSLCommerz names no page of Nagad's own: it opens on the mobile wallets.
  await expect(page.getByText("Opens on: mobilebank")).toBeVisible();
  await page.getByRole("link", { name: "Pay", exact: true }).click();
  await expect(page.getByText(`${taka(quote.amount)} পেমেন্ট পাওয়া গেছে।`, { exact: false })).toBeVisible();
  const after = (await (await page.request.get("/api/v1/billing")).json()) as { plan: { code: string } };
  expect(after.plan.code).toBe("PRO");

  await page.goto("/billing");
  const starter = await planCard(page, "STARTER");
  await starter.card.getByRole("button", { name: "পরের নবায়নে বদলান" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "পরের নবায়নে বদলান" }).click();
  await expect(page.getByText(new RegExp(`থেকে ${starter.nameBn}। তার আগে`))).toBeVisible();
  await expect(starter.card.getByRole("button", { name: "বর্তমান প্ল্যানই রাখুন" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: /-ই রাখুন$/ }).click();
  await expect(page.getByText(new RegExp(`থেকে ${starter.nameBn}। তার আগে`))).toHaveCount(0);
});

test("read-only: a banner, the server refuses what the screen didn't stop, and paying turns it back on", async ({
  page,
  browser,
}) => {
  await signUpWithBusiness(page.request);
  const staff = await joinAsStaff(page, browser);
  await setStatus(page.request, "READ_ONLY");
  await page.goto("/");
  await expect(banner(page)).toContainText("দোকানটি এখন শুধু দেখা যাবে");
  await expectAccessible(page);
  await page.goto("/orders");
  await expect(page.getByRole("heading", { level: 1, name: "অর্ডার" })).toBeVisible();
  await expect(page.getByRole("link", { name: "নতুন অর্ডার" })).toHaveCount(0);

  // Reading still works; a form that would be refused says so before anything is typed.
  await page.goto("/orders/new");
  await expect(page.getByText("নতুন অর্ডার নেওয়া যাবে না", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "খসড়া রাখুন" })).toBeDisabled();

  // A write the screen doesn't stop: refused by the server, with its reason.
  await page.goto("/customers");
  await page.getByRole("button", { name: "নতুন গ্রাহক" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("গ্রাহকের নাম", { exact: true }).fill("করিম");
  await dialog.getByLabel("ফোন নম্বর", { exact: true }).fill("01712345678");
  await dialog.getByRole("button", { name: "সংরক্ষণ করুন" }).click();
  await expect(dialog.getByRole("alert")).toContainText("শুধু দেখা যাবে");
  await page.keyboard.press("Escape");
  const customers = (await (await page.request.get("/api/v1/customers")).json()) as { items: unknown[] };
  expect(customers.items).toHaveLength(0);

  // Staff are told whom to ask, and don't get the billing pages.
  await staff.goto("/");
  await expect(banner(staff)).toContainText("মালিককে প্ল্যান নিতে বলুন");
  await expect(staff.getByRole("link", { name: "আবার চালু করুন" })).toHaveCount(0);
  await staff.goto("/billing");
  await expect(staff).toHaveURL(/localhost:\d+\/$/);
  await staff.context().close();

  // The owner pays, and the shop is back without a reload.
  await page.getByRole("link", { name: "আবার চালু করুন" }).click();
  await expect(heading(page, "প্ল্যান ও পেমেন্ট")).toBeVisible();
  await page.getByRole("button", { name: "আবার চালু করুন" }).click();
  await payButton(page).click();
  await page.getByRole("link", { name: "Pay", exact: true }).click();
  await expect(page.getByText("পেমেন্ট পাওয়া গেছে।", { exact: false })).toBeVisible();
  await expect(page.getByText("দোকানটি এখন শুধু দেখা যাবে")).toHaveCount(0);
  await page.goto("/orders/new");
  await expect(page.getByRole("button", { name: "খসড়া রাখুন" })).toBeEnabled();
});

test("a lapsed plan can move to Free at once", async ({ page }) => {
  await signUpWithBusiness(page.request, { plan: "FREE" });
  await setStatus(page.request, "READ_ONLY");
  await page.goto("/billing");
  await expect(page.getByText("দোকানটি এখন শুধু দেখা যাবে। নতুন অর্ডার", { exact: false })).toBeVisible();

  await (await planCard(page, "FREE")).card.getByRole("button", { name: "ফ্রি-তে যান" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "ফ্রি-তে যান" }).click();

  await expect(page.getByText("এখন ফ্রি প্ল্যানে চলছে।")).toBeVisible();
  await expect(page.getByText("সবসময় ফ্রি, কোনো মেয়াদ নেই")).toBeVisible();
  await page.goto("/orders/new");
  await expect(page.getByRole("button", { name: "খসড়া রাখুন" })).toBeEnabled();
});

test("a suspended business still opens, says why, and can't pay its way out", async ({ page }) => {
  await signUpWithBusiness(page.request);
  await setStatus(page.request, "SUSPENDED");
  await page.goto("/");
  await expect(banner(page)).toContainText("এই ব্যবসাটি স্থগিত করা হয়েছে");
  await expect(page.getByRole("navigation", { name: "প্রধান" }).first()).toBeAttached();

  await page.goto("/billing");
  await expect(page.getByText("স্থগিত", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "এই প্ল্যান নিন" })).toHaveCount(0);
  await expectAccessible(page);
});

test("the banners warn of an old trial's end and a payment due, and only then", async ({ page }) => {
  await signUpWithBusiness(page.request);
  await page.goto("/");
  await expect(heading(page, "আজ")).toBeVisible();
  await expect(page.getByText("আপনার ফ্রি ট্রায়াল", { exact: false })).toHaveCount(0);

  await setStatus(page.request, "TRIALING", "&days=2");
  await page.reload();
  await expect(banner(page)).toContainText("আপনার ফ্রি ট্রায়াল");

  await setStatus(page.request, "GRACE", "&days=5");
  await page.goto("/orders");
  await expect(banner(page)).toContainText("পেমেন্ট করুন");
  await expect(page.getByRole("link", { name: "পেমেন্ট করুন" })).toBeVisible();
  await expectAccessible(page);
  // Grace still works: the way to a new order stays.
  await expect(page.getByRole("link", { name: "নতুন অর্ডার" })).toBeVisible();
});

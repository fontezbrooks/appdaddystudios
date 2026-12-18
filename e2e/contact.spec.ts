import { test, expect, type Page, type Route } from "@playwright/test";

/**
 * The contact form in the browser. Every request to /api/contact is
 * answered here by page.route, so no test ever sends a real mail.
 */
const HIDDEN_FIELD = "leave_blank";
const TAB_PRESSES = 10;

function hiddenInput(page: Page) {
  return page.locator(`input[name="${HIDDEN_FIELD}"]`);
}

async function fillVisibleFields(page: Page) {
  await page.getByLabel("Name", { exact: true }).fill("Jane Smith");
  await page.getByLabel("Business Name").fill("Smith Roofing Co.");
  await page.getByLabel("Email").fill("jane@smithroofing.example");
}

async function answerContact(page: Page, status: number, body: object) {
  const posted: unknown[] = [];
  await page.route("**/api/contact", (route: Route) => {
    posted.push(route.request().postDataJSON());
    return route.fulfill({ status, json: body });
  });
  return posted;
}

test.describe("contact form", () => {
  test("has a hidden field that is not visible and hidden from screen readers", async ({ page }) => {
    await page.goto("/");
    const hidden = hiddenInput(page);

    await expect(hidden).toBeAttached();
    await expect(hidden).toBeHidden();
    await expect(hidden).toHaveAttribute("tabindex", "-1");
    await expect(hidden).toHaveAttribute("autocomplete", "off");
    await expect(page.locator(`[aria-hidden="true"] input[name="${HIDDEN_FIELD}"]`)).toHaveCount(1);
    await expect(page.getByRole("textbox", { name: /leave/i })).toHaveCount(0);
  });

  test("the Tab key never reaches the hidden field", async ({ page }) => {
    await page.goto("/");
    await expect(hiddenInput(page)).toBeAttached();

    await page.getByLabel("Name", { exact: true }).focus();
    const focused: (string | null)[] = [];
    for (let i = 0; i < TAB_PRESSES; i++) {
      await page.keyboard.press("Tab");
      focused.push(await page.evaluate(() => document.activeElement?.getAttribute("name") ?? null));
    }

    expect(focused).toContain("message");
    expect(focused).not.toContain(HIDDEN_FIELD);
  });

  test("a visitor who fills the three fields and sends sees the success message", async ({ page }) => {
    const posted = await answerContact(page, 200, { success: true });
    await page.goto("/");

    await fillVisibleFields(page);
    await page.getByRole("button", { name: /let's talk/i }).click();

    await expect(page.getByText("We'll be in touch.")).toBeVisible();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      name: "Jane Smith",
      businessName: "Smith Roofing Co.",
      email: "jane@smithroofing.example",
      [HIDDEN_FIELD]: "",
    });
  });

  test("a visitor over the limit is told to try again later", async ({ page }) => {
    await answerContact(page, 429, { error: "Too many messages." });
    await page.goto("/");

    await fillVisibleFields(page);
    await page.getByRole("button", { name: /let's talk/i }).click();

    await expect(page.getByText(/try again in a few minutes/i)).toBeVisible();
    await expect(page.getByText("We'll be in touch.")).toHaveCount(0);
  });

  test("a mail the server could not send shows the address to write to, not success", async ({ page }) => {
    // What the route answers when Resend refuses the mail.
    await answerContact(page, 500, { error: "Failed to send email." });
    await page.goto("/");

    await fillVisibleFields(page);
    await page.getByRole("button", { name: /let's talk/i }).click();

    await expect(
      page.getByText("Something went wrong. Try emailing us directly at hi@appdaddystudios.com"),
    ).toBeVisible();
    await expect(page.getByText("We'll be in touch.")).toHaveCount(0);
  });

  const REFUSED = [
    { reason: "a wrong address", error: "Check your email address.", shown: /check your email address/i },
    { reason: "a missing field", error: "Missing required fields.", shown: /required field is empty/i },
  ];

  for (const { reason, error, shown } of REFUSED) {
    test(`a form refused for ${reason} tells the visitor so and keeps what they typed`, async ({ page }) => {
      await answerContact(page, 400, { error });
      await page.goto("/");

      await fillVisibleFields(page);
      await page.getByRole("button", { name: /let's talk/i }).click();

      await expect(page.getByText(shown)).toBeVisible();
      await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
      await expect(page.getByText("We'll be in touch.")).toHaveCount(0);
      await expect(page.getByLabel("Email")).toHaveValue("jane@smithroofing.example");
    });
  }

  test("a refusal the page does not know shows the general text, never the server's", async ({ page }) => {
    await answerContact(page, 400, { error: "Text from somewhere else." });
    await page.goto("/");

    await fillVisibleFields(page);
    await page.getByRole("button", { name: /let's talk/i }).click();

    await expect(page.getByText(/something went wrong/i)).toBeVisible();
    await expect(page.getByText("Text from somewhere else.")).toHaveCount(0);
  });
});

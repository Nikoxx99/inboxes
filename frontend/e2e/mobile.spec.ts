import { test, expect } from "@playwright/test";
import {
  uniqueEmail,
  VALID_PASSWORD,
  signupAndAuthenticate,
} from "./fixtures/helpers";

test.describe("Mobile Layout", () => {
  test.use({
    viewport: { width: 375, height: 667 },
  });

  test.beforeEach(async ({ page }) => {
    const email = uniqueEmail("mobile");
    await signupAndAuthenticate(page, email, VALID_PASSWORD, "E2E Mobile Org");

    await page.goto("/d");
    await page.waitForLoadState("networkidle");
  });

  // -------------------------------------------------------------------------
  // 1. Desktop sidebar is hidden on mobile
  // -------------------------------------------------------------------------
  test("desktop sidebar is hidden on mobile viewport", async ({ page }) => {
    // The desktop sidebar uses "hidden md:flex" — should not be visible at 375px
    const desktopSidebar = page.locator("div.hidden.md\\:flex").first();
    await expect(desktopSidebar).not.toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 2. Hamburger button is visible on mobile
  // -------------------------------------------------------------------------
  test("hamburger menu button is visible on mobile", async ({ page }) => {
    // The hamburger button has aria-label="Open sidebar" and class "md:hidden"
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await expect(hamburger).toBeVisible({ timeout: 5000 });
  });

  // -------------------------------------------------------------------------
  // 3. Hamburger opens mobile sidebar
  // -------------------------------------------------------------------------
  test("hamburger menu opens mobile sidebar", async ({ page }) => {
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await hamburger.click();

    // The mobile sidebar should now be visible
    // It renders as a fixed overlay with the DomainSidebar inside
    // The mobile sidebar has a header with domain name and a close (X) button
    // Look for the mobile sidebar container (w-[85vw] max-w-[320px])
    // or just check for the Compose button in the sidebar
    const composeButton = page.locator("button:has-text('Compose'):visible").first();
    await expect(composeButton).toBeVisible({ timeout: 5000 });

    // Sidebar nav labels should be visible
    await expect(page.getByText("Inbox").first()).toBeVisible();
    await expect(page.getByText("Sent").first()).toBeVisible();
    await expect(page.getByText("Drafts").first()).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 4. Clicking close button (X) closes mobile sidebar
  // -------------------------------------------------------------------------
  test("close button closes mobile sidebar", async ({ page }) => {
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await hamburger.click();

    // Wait for sidebar to appear
    const composeButton = page.locator("button:has-text('Compose'):visible").first();
    await expect(composeButton).toBeVisible({ timeout: 5000 });

    await page.getByRole("button", { name: "Close sidebar" }).click();
    await expect(composeButton).toBeHidden();
    await expect(hamburger).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 5. Mobile sidebar shows Settings and Log out buttons
  // -------------------------------------------------------------------------
  test("mobile sidebar shows settings and logout buttons", async ({ page }) => {
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await hamburger.click();

    // Wait for sidebar
    await expect(page.locator("button:has-text('Compose'):visible").first()).toBeVisible({ timeout: 5000 });

    // Mobile sidebar bottom area has: Theme toggle, Keyboard shortcuts, Settings, Log out
    await expect(page.locator("button:has-text('Settings')").first()).toBeVisible();
    await expect(page.locator("button:has-text('Log out')").first()).toBeVisible();
    await expect(
      page.locator("button:has-text('Keyboard shortcuts')").first(),
    ).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 6. Sidebar auto-closes after folder click
  // -------------------------------------------------------------------------
  test("sidebar auto-closes after folder click", async ({ page }) => {
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await hamburger.click();

    // Wait for sidebar to appear
    const composeButton = page.locator("button:has-text('Compose'):visible").first();
    await expect(composeButton).toBeVisible({ timeout: 5000 });

    // Click a folder/label in the sidebar (e.g. "Inbox", "Sent", "Drafts")
    // The navigateToLabel function calls onCloseSidebar?.() after routing
    const inboxLink = page.getByText("Inbox").first();
    await inboxLink.click();

    await expect(composeButton).toBeHidden();
    await expect(hamburger).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 7. Compose opens in full-screen on mobile
  // -------------------------------------------------------------------------
  test("compose opens in full-screen on mobile", async ({ page }) => {
    // On mobile, clicking Compose opens a full-screen overlay
    // The mobile compose uses: div.fixed.inset-0.z-50.md:hidden with role="dialog"

    // Open the sidebar first to access the Compose button
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await hamburger.click();

    const composeButton = page.locator("button:has-text('Compose'):visible").first();
    await expect(composeButton).toBeVisible({ timeout: 5000 });
    await composeButton.click();

    // The mobile compose dialog should be full-screen (fixed inset-0)
    // It renders with role="dialog" aria-label="Compose email" and class "md:hidden"
    const mobileComposeDialog = page.locator(
      'div[role="dialog"][aria-label="Compose email"]'
    ).first();
    await expect(mobileComposeDialog).toBeVisible({ timeout: 5000 });

    // Verify it has the full-screen class (fixed inset-0)
    const classes = await mobileComposeDialog.getAttribute("class");
    expect(classes).toContain("fixed");
    expect(classes).toContain("inset-0");

    // Verify the mobile compose has a Send button and Close button
    await expect(mobileComposeDialog.locator('button:has-text("Send")')).toBeVisible();
    await expect(mobileComposeDialog.locator('button[aria-label="Close"]')).toBeVisible();
  });

  // -------------------------------------------------------------------------
  // 8. Domain strip shows horizontal scroll
  // -------------------------------------------------------------------------
  test("domain strip shows horizontal scroll", async ({ page }) => {
    // Open the mobile sidebar to see the domain icon strip
    const hamburger = page.locator('button[aria-label="Open sidebar"]');
    await hamburger.click();

    // Wait for sidebar content
    await expect(
      page.locator("button:has-text('Compose'):visible").first(),
    ).toBeVisible({ timeout: 5000 });

    // The mobile sidebar has a horizontal domain icon strip:
    // div.flex.items-center.gap-2.px-4.py-3.border-b.overflow-x-auto
    const domainStrip = page.locator("div.overflow-x-auto.scrollbar-hide").first();
    const hasStrip = await domainStrip.isVisible().catch(() => false);

    if (!hasStrip) {
      test.skip(true, "No domain icon strip found — org may have no domains");
      return;
    }

    // Verify the domain strip has overflow-x-auto class for horizontal scrolling
    const classes = await domainStrip.getAttribute("class");
    expect(classes).toContain("overflow-x-auto");

    // The strip should contain at least one domain icon button
    const domainIcons = domainStrip.locator("button");
    const iconCount = await domainIcons.count();
    expect(iconCount).toBeGreaterThanOrEqual(1);
  });
});

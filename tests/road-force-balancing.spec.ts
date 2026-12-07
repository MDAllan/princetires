import { test, expect, Page } from '@playwright/test';
import { ctl, expectStep, guardWrites, next, sheet } from './booking-helpers';

/**
 * Road force balancing (live site) — Edmonton Trail NE only.
 *
 * The service lives in the catalog (GET /api/services, `locations: ["ne"]`) and
 * the storefront narrows its location picker to Edmonton Trail whenever it is
 * chosen. These checks pin the three places a customer meets it:
 *
 *   1. the service page exists and its CTA deep-links the booking page with
 *      the service slug (the one rule that keeps breaking — see the booking skill)
 *   2. /pages/booking?service=road_force_balancing opens the booking popup with
 *      Edmonton Trail picked and 42 Ave switched off, and says why
 *   3. the +$20/tire upgrade does the same when ticked, and undoes it
 *
 * If the shop names change, update NE_NAME / SW_NAME. If NE stops being
 * bookable online, the form shows a call-us note instead of the shop picker.
 */

const SERVICE_PAGE = '/pages/road-force-balancing';
const BOOKING_DEEP_LINK = '/pages/booking?service=road_force_balancing';
const NE_NAME = /Edmonton Trail/i;
const SW_NAME = /42 Ave/i;

test.describe('Road force balancing — NE only', () => {
  test('service page loads and books with the service slug', async ({ page }) => {
    const res = await page.goto(SERVICE_PAGE, { waitUntil: 'domcontentloaded' });
    expect(res?.status(), 'service page should exist (create the Shopify Page with db/create-service-pages.mjs)').toBeLessThan(400);
    await expect(page.locator('h1')).toContainText(/road force balancing/i);
    // Every "Book …" CTA carries ?service=road_force_balancing.
    const ctas = page.locator('a.cgs__btn--primary');
    const n = await ctas.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      await expect(ctas.nth(i)).toHaveAttribute('href', /service=road_force_balancing/);
    }
    // The page says which shop, and it is the NE one (location card since the 2026-10-30 rebuild).
    await expect(page.locator('.cgs__loc-card')).toContainText(/Edmonton Trail/i);
    await expect(page.locator('.cgs__loc-card')).toContainText(/825/);
    // Search essentials from the rebuild: title, FAQ markup, service markup, sitewide footer link.
    await expect(page).toHaveTitle(/Road Force Balancing Calgary/);
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    const types = ld.map((t) => { try { return JSON.stringify(JSON.parse(t)); } catch { return 'INVALID'; } });
    expect(types.some((t) => t === 'INVALID'), 'every JSON-LD block parses').toBe(false);
    expect(types.some((t) => t.includes('"FAQPage"')), 'FAQPage markup').toBe(true);
    expect(types.some((t) => t.includes('"Service"') && t.includes('"price":"35')), 'Service markup with the $35 price').toBe(true);
    await expect(page.locator('footer a[href="/pages/road-force-balancing"]')).toHaveCount(1);
  });

  test.beforeEach(async ({ page }) => { await guardWrites(page); });

  const open = async (page: Page, slug: string) => {
    await page.goto(`/pages/booking?service=${slug}`, { waitUntil: 'domcontentloaded' });
    await expectStep(page, 'Pick a time');
  };
  const upgrade = (page: Page) => ctl(page, 'add', 'addon_road_force');
  const expectOnlyNE = async (page: Page) => {
    await expect(ctl(page, 'shop', 'ne')).toHaveAttribute('aria-checked', 'true');
    await expect(ctl(page, 'shop', 'ne')).toContainText(NE_NAME);
    await expect(ctl(page, 'shop', 'sw')).toHaveAttribute('aria-disabled', 'true');
    await expect(sheet(page)).toContainText(/Road force balancing is done at our Edmonton Trail.* shop/);
  };

  test('the deep link opens on road force and pins the shop to Edmonton Trail', async ({ page }) => {
    await page.goto(BOOKING_DEEP_LINK, { waitUntil: 'domcontentloaded' });
    await toTime(page);
    await expect(page.locator('.rd-summary__ctx:visible').first()).toContainText(/road force/i);
    await expectOnlyNE(page);
  });

  test('the $20 upgrade is offered on a rotation and pins the shop when ticked', async ({ page }) => {
    await open(page, 'rotation');
    await expect(upgrade(page)).toContainText('+$20/tire');
    await expect(upgrade(page)).toContainText(/Edmonton Trail.* only/);
    await expect(ctl(page, 'shop', 'sw')).not.toHaveAttribute('aria-disabled', 'true');
    await upgrade(page).click();
    await expect(upgrade(page)).toHaveAttribute('aria-checked', 'true');
    await expectOnlyNE(page);
  });

  test('the upgrade is not offered on a plain balance, and both shops are open', async ({ page }) => {
    // Balance + upgrade would cost more than road force on its own.
    await page.goto('/pages/booking?service=balancing', { waitUntil: 'domcontentloaded' });
    await expect(sheet(page)).toBeVisible({ timeout: 15_000 });
    await expect(upgrade(page)).toHaveCount(0);
    await toTime(page);
    await expect(upgrade(page)).toHaveCount(0);
    for (const s of ['sw', 'ne']) await expect(ctl(page, 'shop', s)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(ctl(page, 'shop', 'sw')).toContainText(SW_NAME);
  });

  test('unticking the upgrade opens both shops again', async ({ page }) => {
    await open(page, 'rotation');
    await upgrade(page).click();
    await expectOnlyNE(page);
    await upgrade(page).click();
    await expect(ctl(page, 'shop', 'sw')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(sheet(page)).not.toContainText(/Road force balancing is done at our/);
  });
});

/** Services that ask about the job first have one more step before the time. */
async function toTime(page: Page) {
  await expect(sheet(page)).toBeVisible({ timeout: 15_000 });
  if (await sheet(page).getByRole('heading', { name: 'Your job', exact: true }).count()) await next(page).click();
  await expectStep(page, 'Pick a time');
}

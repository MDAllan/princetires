import { test, expect, Page } from './live-test';
import { answerJobQuestions, continueToTime, ctl, expectStep, fillContact, gotoTireProduct, guardWrites, mockOpenDays, next, pickDayNextWeek, Posted, sheet } from './booking-helpers';

/**
 * Booking requests and "Drop off for the day" (live site).
 * Rewritten 2026-12-07 for the one booking form (pt-book.js).
 *
 * Customers BUYING tires can drop the car off for the day instead of picking a
 * time (owner, 2026-10-29). The choice shows for a tire from us (product page,
 * results card, cart) and for a wheel + tire package. It must NOT show for a
 * plain service, My Garage (no product) or a bare wheel (no tire size).
 *
 * Nothing is ever sent: see guardWrites in booking-helpers.ts.
 */

const LONG_DAY = /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z]+ \d{1,2}/;
const openSlot = (page: Page) => sheet(page).locator('.ptb-slot[data-ptb="time"]:not(.ptb-slot--alt)').first();

/** Open the form the way other scripts do: a button carrying data-*. */
const openWith = (page: Page, data: Record<string, string>) =>
  page.evaluate((d) => {
    const b = document.createElement('button');
    Object.assign(b.dataset, d);
    (window as any).openBookingModal(b);
  }, data);

test.describe('Booking requests and drop-off', () => {
  let posted: Posted[] = [];
  test.beforeEach(async ({ page }) => { posted = await guardWrites(page); });

  test('the real schedule answers (booking app is up)', async ({ page }) => {
    // No mocked days here: this is the one that catches an outage.
    const answered = page.waitForResponse((r) => r.url().includes('app.princetires.ca/api/availability'), { timeout: 30_000 });
    await page.goto('/pages/booking?service=rotation', { waitUntil: 'domcontentloaded' });
    expect((await answered).status()).toBe(200);
    await expectStep(page, 'Pick a time');
    await expect(sheet(page).getByText(/Checking availability/)).toHaveCount(0, { timeout: 15_000 });
    await expect(sheet(page)).not.toContainText(/not working right now/i);
  });

  test('a tire rotation can be requested from start to finish', async ({ page }) => {
    await mockOpenDays(page);
    await page.goto('/pages/booking?service=rotation', { waitUntil: 'domcontentloaded' });
    await expectStep(page, 'Pick a time');
    const iso = await pickDayNextWeek(page);
    await openSlot(page).click();
    await next(page).click();
    await fillContact(page);
    await next(page).click();
    await expect(sheet(page).getByRole('heading', { name: 'Request sent' })).toBeVisible({ timeout: 15_000 });
    await expect(sheet(page)).toContainText(/It isn’t booked yet/);
    expect(posted, 'exactly one (mocked) send').toHaveLength(1);
    expect(posted[0].url).toContain('/api/book');
    expect(posted[0].body.date).toBe(iso);
    expect(posted[0].body.time).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
  });

  test('a tire page offers drop-off, and the request carries no time', async ({ page }) => {
    await mockOpenDays(page);
    await (await gotoTireProduct(page)).click();
    await continueToTime(page);
    await expect(ctl(page, 'visit', 'wait')).toHaveAttribute('aria-checked', 'true');
    await expect(sheet(page).locator('[data-ptb-grid]')).toBeVisible();

    await ctl(page, 'visit', 'drop_off').click();
    await expect(sheet(page).locator('[data-ptb-grid]')).toHaveCount(0);
    const iso = await pickDayNextWeek(page);
    await expect(sheet(page).locator('[data-ptb-drop]')).toContainText(/Bring your car any time we’re open on .*We’ll text you when it’s ready\./);
    await expect(sheet(page).locator('[data-ptb-dropmsg]')).toHaveText('', { timeout: 15_000 });
    await next(page).click();
    await fillContact(page);
    await next(page).click();

    await expect(sheet(page).getByRole('heading', { name: 'Drop-off requested' })).toBeVisible({ timeout: 15_000 });
    await expect(sheet(page)).toContainText(LONG_DAY);
    await expect(sheet(page)).toContainText(/It isn’t booked yet/);
    expect(posted, 'exactly one (mocked) send').toHaveLength(1);
    const { body } = posted[0];
    expect(body.waitOrDrop).toBe('drop_off');
    expect(body.time ?? null, 'a drop-off sends no time').toBeNull();
    expect(body.date).toBe(iso);
    expect(body.oldTires).toBe('keep');
    expect(String(body.productHandle || '')).not.toBe('');
  });

  test('the mobile sticky Book button carries the same tire as the main one', async ({ page }) => {
    const btn = await gotoTireProduct(page);
    const sticky = page.locator('.ptp__sticky-book').first();
    for (const attr of ['data-product-handle', 'data-variant-id', 'data-tire-size', 'data-supplier-tier']) {
      const v = await btn.getAttribute(attr);
      expect(v, `${attr} on the main Book button`).not.toBeNull();
      await expect(sticky).toHaveAttribute(attr, v as string);
    }
  });

  test('a full drop-off day says so and cannot continue', async ({ page }) => {
    await mockOpenDays(page, { dropOffsFull: true });
    await (await gotoTireProduct(page)).click();
    await continueToTime(page);
    await ctl(page, 'visit', 'drop_off').click();
    await pickDayNextWeek(page);
    await expect(sheet(page).locator('[data-ptb-dropmsg]')).toHaveText(
      /^Drop-offs are full on .+\. Pick another day, or choose a time and wait\.$/, { timeout: 15_000 });
    await next(page).click();
    await expectStep(page, 'Pick a time');
    await ctl(page, 'visit', 'wait').click();
    await expect(sheet(page).locator('[data-ptb-grid]')).toBeVisible();
    expect(posted).toHaveLength(0);
  });

  test('a results card offers drop-off', async ({ page }) => {
    await page.goto('/collections/tires', { waitUntil: 'domcontentloaded' });
    await page.locator('main .rd-card__book[data-product-handle]:visible').first().click();
    await continueToTime(page);
    await expect(ctl(page, 'visit', 'drop_off')).toContainText('Drop off for the day');
  });

  for (const [name, data] of [
    ['My Garage (no product)', { tireName: '2019 Toyota RAV4', tireSize: '225/65R17', tirePrice: '0' }],
    ['a bare wheel (no tire size)', { tireName: 'Test wheel', tireSize: '', tirePrice: '20000', productHandle: 'test-wheel' }],
  ] as [string, Record<string, string>][]) {
    test(`${name} does not get drop-off`, async ({ page }) => {
      await page.goto('/collections/tires', { waitUntil: 'domcontentloaded' });
      await openWith(page, data);
      await continueToTime(page);
      await expect(ctl(page, 'shop').first()).toBeVisible();
      await expect(ctl(page, 'visit')).toHaveCount(0);
    });
  }

  test('a plain service never offers drop-off', async ({ page }) => {
    await page.goto('/pages/booking?service=rotation', { waitUntil: 'domcontentloaded' });
    await expectStep(page, 'Pick a time');
    await expect(ctl(page, 'shop').first()).toBeVisible();
    await expect(ctl(page, 'visit')).toHaveCount(0);
  });

  test('the booking page sends tire buyers to the tire search', async ({ page }) => {
    await page.goto('/pages/booking', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-ptb-pick="buy"]').click();
    await expect(sheet(page)).toContainText(/tap Request installation on its page/, { timeout: 15_000 });
    await expect(ctl(page, 'buytab', 'tires')).toHaveAttribute('aria-selected', 'true');
    await expect(next(page)).toHaveCount(0);
  });

  test('cart install button carries the tire and offers drop-off', async ({ page }) => {
    // One tire in THIS test's own throwaway cart. Nothing is ordered.
    const btn = await gotoTireProduct(page);
    const variantId = (await btn.getAttribute('data-variant-id')) as string;
    const handle = (await btn.getAttribute('data-product-handle')) as string;
    const status = await page.evaluate(
      async (id) =>
        (await fetch('/cart/add.js', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, quantity: 1 }),
        })).status,
      Number(variantId),
    );
    test.skip(status !== 200, `could not add the tire to the cart (HTTP ${status})`);
    await page.goto('/cart', { waitUntil: 'domcontentloaded' });
    const install = page.locator('.ptc__install-btn');
    await expect(install).toHaveAttribute('data-product-handle', handle);
    await expect(install).toHaveAttribute('data-variant-id', variantId);
    await expect(install).toHaveAttribute('data-from-cart', '1');
    await install.click();
    await answerJobQuestions(page);
    // Already in the cart: no "just the tires" button that would add a second set.
    await expect(ctl(page, 'cart-only')).toHaveCount(0);
    await next(page).click();
    await expect(ctl(page, 'visit', 'drop_off')).toBeVisible({ timeout: 15_000 });
  });

  test('wheel + tire package offers drop-off and sends no time', async ({ page }) => {
    await mockOpenDays(page);
    await page.goto('/pages/wheel-package', { waitUntil: 'load' });
    for (const tile of [/^\s*2020\s*$/, /^\s*Toyota\s*$/, /^\s*RAV4\s*$/, /^\s*LE\b/]) {
      await page.locator('.ptpb button:visible', { hasText: tile }).first().click();
    }
    await expect(page.locator('.ptpb__wcard').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('input[name="ptpb-wheel"]').first().evaluate((el: HTMLInputElement) => el.click());
    const ack = page.locator('#ptpb-ack');
    if (await ack.isVisible().catch(() => false)) await ack.check();
    const request = page.locator('.ptpb [data-act="request"]:visible:not([disabled])').first();
    await expect(request).toBeVisible({ timeout: 25_000 });
    await request.click();

    await expectStep(page, 'Pick a time');
    await ctl(page, 'visit', 'drop_off').click({ timeout: 20_000 });
    await pickDayNextWeek(page);
    await expect(sheet(page).locator('[data-ptb-dropmsg]')).toHaveText('', { timeout: 20_000 });
    await next(page).click();
    await fillContact(page);
    await next(page).click();
    await expect(sheet(page).getByRole('heading', { name: 'Drop-off requested' })).toBeVisible({ timeout: 15_000 });
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toContain('/api/package/request');
    expect(posted[0].body.waitOrDrop).toBe('drop_off');
    expect('time' in posted[0].body, 'a drop-off request leaves time out').toBe(false);
  });
});

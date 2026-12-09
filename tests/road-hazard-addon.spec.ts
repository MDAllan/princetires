import { test, expect, Page } from './live-test';
import { answerJobQuestions, ctl, expectStep, gotoTireProduct, guardWrites, next, sheet } from './booking-helpers';

/**
 * Protection Plan add-on and the old-tires question (live site).
 * Rewritten 2026-12-07 for the one booking form (pt-book.js).
 *
 * The plan is offered on EVERY tire brand (owner, 2026-11-14): one 12-month
 * term at 10% of the tire price, $12 to $50 per tire. The old pop-up nudge is
 * gone with the old form. If the rate changes, update RATE.
 */

const RATE = { percent: 10, min: 12, max: 50 };
const PLAN = 'addon_road_hazard';
const money = (s: string) => parseFloat(s.replace(/[^\d.]/g, ''));
const total = (page: Page) => page.locator('.rd-summary__line--total:visible > span').last();

async function openTire(page: Page, brand: string): Promise<{ price: number; qty: number }> {
  const btn = await gotoTireProduct(page, `/search?q=${brand}&type=product`);
  expect(((await btn.getAttribute('data-vendor')) || '').toLowerCase()).toBe(brand.toLowerCase());
  const price = Number(await btn.getAttribute('data-tire-price')) / 100;
  // A set of 4, or fewer when only 1 to 3 are left (0 = no cap).
  const max = Number(await btn.getAttribute('data-max-qty')) || 0;
  await btn.click();
  await expectStep(page, 'Your job');
  return { price, qty: max > 0 && max < 4 ? max : 4 };
}

test.describe('Protection Plan and old tires', () => {
  test.beforeEach(async ({ page }) => { await guardWrites(page); });

  for (const brand of ['Kumho', 'Michelin']) {
    test(`the plan is offered on ${brand} at the right price and adds to the total`, async ({ page }) => {
      const { price, qty } = await openTire(page, brand);
      const unit = Math.min(RATE.max, Math.max(RATE.min, (price * RATE.percent) / 100));
      const row = ctl(page, 'add', PLAN);
      await expect(row).toContainText('Protection Plan (12 months)');
      await expect(row).toHaveAttribute('aria-checked', 'false');
      expect(money(await row.locator('.ptb-add__p').innerText())).toBeCloseTo(unit, 1);
      const before = money(await total(page).innerText());
      await row.click();
      await expect(row).toHaveAttribute('aria-checked', 'true');
      // The total includes 5% GST.
      await expect.poll(async () => money(await total(page).innerText()) - before).toBeCloseTo(unit * qty * 1.05, 0);
    });
  }

  test('cannot continue until the old-tires question is answered', async ({ page }) => {
    await openTire(page, 'Kumho');
    await expect(ctl(page, 'old')).toHaveCount(2);
    for (const v of ['keep', 'dispose']) await expect(ctl(page, 'old', v)).toHaveAttribute('aria-checked', 'false');
    await next(page).click();
    const err = sheet(page).getByText('Please choose what we should do with your old tires.').first();
    await expect(err).toBeVisible();
    await expectStep(page, 'Your job');
    await answerJobQuestions(page);
    await expect(sheet(page).locator('[data-ptb-old] .rd-field__error')).toHaveCount(0);
    await next(page).click();
    await expectStep(page, 'Pick a time');
  });
});

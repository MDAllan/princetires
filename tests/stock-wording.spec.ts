import { test, expect } from '@playwright/test';
import { blockAnalytics } from './helpers';

/**
 * Storefront stock wording (live site). Rewritten 2026-12-07.
 *
 * Owner rule, 2026-11-13: customers see ONLY the lead time ("Ready today",
 * "Ready in 1-2 business days", "Order in", "Sold out"). Never a count, never
 * "low stock", never a supplier or warehouse name. "Ready today" is only for
 * tires on our own shelves. It all comes from snippets/pt-stock-state.liquid
 * and snippets/pt-lead-time.liquid.
 */

// Shopify's CDN challenges the HeadlessChrome user agent.
test.use({
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
});

const LEAD = /^(Ready today|Ready in 1–2 (business )?days|Order in|Sold out)( · (ask us for timing|call us for options))?$/;
const COUNT = /\d+\s*\+|\d+ in stock|\d+ left|available|low stock|warehouse|supplier/i;
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

test.describe('Stock wording: lead time only', () => {
  test.beforeEach(async ({ page }) => { await blockAnalytics(page); });

  test('results cards show a lead time and no count', async ({ page }) => {
    await page.goto('/collections/tires', { waitUntil: 'domcontentloaded' });
    const labels = (await page.locator('main .ptg__card [data-pt-lead]').allTextContents()).map(clean);
    expect(labels.length, 'cards should carry a lead time').toBeGreaterThan(0);
    for (const l of labels) expect(l).toMatch(LEAD);
  });

  test('supplier tires never say "Ready today" or "in stock"', async ({ page }) => {
    await page.goto('/search?q=transmate&type=product', { waitUntil: 'domcontentloaded' });
    const labels = (await page.locator('.pt-result__availability[data-pt-stock-kind="supplier"]').allTextContents()).map(clean);
    test.skip(labels.length === 0, 'no supplier tires in this search today');
    for (const l of labels) {
      expect(l).toMatch(LEAD);
      expect(l).not.toMatch(/today/i);
    }
    await page.goto((await page.locator('.pt-result__title').first().getAttribute('href')) as string, { waitUntil: 'domcontentloaded' });
    const badge = page.locator('.ptp__stock').first();
    await expect(badge).toHaveAttribute('data-pt-stock-kind', /supplier|out/);
    await expect(badge).not.toContainText(/today|in stock/i);
  });

  // A continue-selling product with 0 units anywhere: pickup being "available"
  // in Shopify must not make it count as ours.
  test('a product with 0 on hand never counts as our stock', async ({ page }) => {
    const res = await page.goto('/products/armed-offroad-havoc-wheels', { waitUntil: 'domcontentloaded' });
    test.skip(!res || res.status() !== 200, 'product not on the online store');
    const badge = page.locator('.ptp__stock').first();
    await expect(badge).not.toHaveAttribute('data-pt-stock-kind', 'own');
    await expect(badge).not.toContainText(/today|in stock/i);
  });

  // Hand-counted tire (tag Counted30). Since 2026-11-15 only 8 or fewer are
  // "exact" inside the page code; either way the customer sees no number.
  test('a hand-counted tire shows the lead time, not the count', async ({ page }) => {
    const res = await page.goto('/products/lt285-70r17-duraturn-121-118s-trava-h-t', { waitUntil: 'domcontentloaded' });
    test.skip(!res || res.status() !== 200, 'product not on the online store');
    const badge = page.locator('.ptp__stock').first();
    expect(clean((await badge.locator('[data-pt-lead]').first().textContent()) || '')).toMatch(LEAD);
    await expect(badge).not.toContainText(COUNT);
  });

  test('home page strips do not claim "In stock"', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.pti__eyebrow', { hasText: /in stock/i })).toHaveCount(0);
    await expect(page.locator('.inv-pulse__label', { hasText: /in stock/i })).toHaveCount(0);
  });
});

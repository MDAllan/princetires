import { Page, Route, Locator, expect } from '@playwright/test';
import { ANALYTICS_URL, blockAnalytics } from './helpers';

/**
 * Helpers for the ONE booking form (assets/pt-book.js, live since 2026-11-18).
 *
 * Every Book / Request installation button, and /pages/booking, opens the same
 * popup: Service -> Details ("Your job") -> Time -> You. Controls carry
 * data-ptb="<action>" data-v="<value>".
 *
 * SAFE ON THE LIVE SITE: call guardWrites(page) before the first navigation.
 * Booking sends are answered here with a fake "received", and any other write
 * to any host that isn't on the short allowlist is aborted. No booking, text
 * or email can come out of these tests.
 */

const APP = 'https://app.princetires.ca';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export type Posted = { url: string; body: Record<string, any> };

/** Price check (computes only, writes nothing), this browser's own cart, analytics (aborted below). */
const ALLOWED_WRITES = [
  /^https:\/\/app\.princetires\.ca\/api\/package\/price(\?|$)/,
  /^https:\/\/princetires\.ca\/cart\/(add|change|update|clear)(\.js)?(\?|$)/,
  ANALYTICS_URL,
];

export async function guardWrites(page: Page): Promise<Posted[]> {
  const posted: Posted[] = [];
  // Registered first, so it runs last: the safety net under the mocks.
  await page.route('**/*', (route) => {
    const req = route.request();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.fallback();
    if (ALLOWED_WRITES.some((re) => re.test(req.url()))) return route.fallback();
    return route.abort('blockedbyclient');
  });
  await blockAnalytics(page);
  const answer = async (route: Route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.method() !== 'POST') return route.fallback();
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch { /* keep {} */ }
    posted.push({ url: req.url(), body });
    return route.fulfill({
      status: 201,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, id: 'playwright-mock', autoConfirmed: false, fitCheck: false }),
    });
  };
  await page.route(`${APP}/api/book**`, answer);
  await page.route(`${APP}/api/package/request**`, answer);
  return posted;
}

/** Every day open (or drop-offs full), so results don't depend on how busy the shop is. */
export async function mockOpenDays(page: Page, opts: { dropOffsFull?: boolean } = {}) {
  await page.route(`${APP}/api/availability**`, async (route) => {
    let real: Record<string, unknown> = {};
    try {
      const res = await route.fetch();
      if (res.ok()) real = await res.json();
    } catch { /* synthetic below */ }
    const body = {
      ...real,
      booked: [],
      allDayBlocked: false,
      blockedReason: null,
      dayFull: false,
      onlineFull: false,
      dropOff: { cap: 5, taken: opts.dropOffsFull ? 5 : 1, full: !!opts.dropOffsFull },
    };
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** The open booking popup. */
export const sheet = (page: Page): Locator => page.locator('.ptb__panel[role="dialog"]:visible');
/** One control in the popup, e.g. ctl(page, 'shop', 'ne'). */
export const ctl = (page: Page, action: string, value?: string): Locator =>
  sheet(page).locator(`[data-ptb="${action}"]${value === undefined ? '' : `[data-v="${value}"]`}`);
export const next = (page: Page): Locator => ctl(page, 'next');

export async function expectStep(page: Page, heading: string) {
  await expect(sheet(page).getByRole('heading', { name: heading, exact: true })).toBeVisible({ timeout: 15_000 });
}

/** Answer the two required questions on "Your job" when they are asked. */
export async function answerJobQuestions(page: Page) {
  await expectStep(page, 'Your job');
  if (await ctl(page, 'old', 'keep').count()) await ctl(page, 'old', 'keep').click();
  if (await ctl(page, 'wset', 'on_car').count()) await ctl(page, 'wset', 'on_car').click();
}

/** "Your job" -> "Pick a time". */
export async function continueToTime(page: Page) {
  await answerJobQuestions(page);
  await next(page).click();
  await expectStep(page, 'Pick a time');
}

/** Pick an open day next week (never "today after closing"). Returns its date. */
export async function pickDayNextWeek(page: Page): Promise<string> {
  await ctl(page, 'wk', '1').click();
  const day = sheet(page).locator('[data-ptb="day"]:not([aria-disabled="true"]):not([disabled])').nth(1);
  const iso = (await day.getAttribute('data-v')) as string;
  await day.click();
  return iso;
}

export async function fillContact(page: Page) {
  await expectStep(page, 'Your details');
  await sheet(page).locator('[data-ptb-c="name"]').fill('Playwright Test');
  await sheet(page).locator('[data-ptb-c="phone"]').fill('(403) 555-0123');
  await sheet(page).locator('[data-ptb-c="email"]').fill('playwright@example.com');
}

/** Open a tire's page (one with a size, bookable) and return its Request installation button. */
export async function gotoTireProduct(page: Page, from = '/collections/tires'): Promise<Locator> {
  await page.goto(from, { waitUntil: 'domcontentloaded' });
  const hrefs: string[] = await page
    .locator('main a[href*="/products/"]')
    .evaluateAll((els) => Array.from(new Set(els.map((e) => new URL((e as HTMLAnchorElement).href).pathname))));
  for (const href of hrefs.slice(0, 5)) {
    await page.goto(href, { waitUntil: 'domcontentloaded' });
    const btn = page.locator('.ptp__book-btn[data-product-handle]:not([disabled])').first();
    if ((await btn.count()) && ((await btn.getAttribute('data-tire-size')) || '').trim()) return btn;
  }
  throw new Error(`no bookable tire with a size found from ${from}`);
}

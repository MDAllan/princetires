import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';
export type { Page, Route, Locator } from '@playwright/test';

/**
 * `test` for the live store. When Shopify answers with its "Verifying your
 * connection" page, we were not shown the site, so there is nothing to judge:
 * the test is skipped ("not checked"), never reported as a broken page. We do
 * not try to get past that page.
 *
 * CHALLENGE=fail (the key booking step in CI) fails instead, so a day when
 * booking could not be checked at all is not silently green.
 */
/** The exact host the signature was made for. It is never sent anywhere else. */
const SIGNED_ORIGIN = 'https://princetires.ca';

/**
 * Shopify's official pass for the store's own crawler (Shopify admin > Online
 * Store > Preferences > Crawler access). Lasts 90 days at most; make a new one
 * and replace the two GitHub secrets. Added per request, not through
 * extraHTTPHeaders, so it cannot reach app.princetires.ca, Google or Facebook.
 * Tests must use page.route(...).fallback(), not continue(), or it is skipped.
 */
const signature = process.env.SHOPIFY_SIGNATURE?.trim();
const signatureInput = process.env.SHOPIFY_SIGNATURE_INPUT?.trim();

export const test = base.extend({
  context: async ({ context }, use) => {
    if (signature && signatureInput) {
      await context.route(
        (url) => url.origin === SIGNED_ORIGIN,
        (route) =>
          route.fallback({
            headers: {
              ...route.request().headers(),
              signature,
              'signature-input': signatureInput,
              'signature-agent': '"https://shopify.com"',
            },
          }),
      );
    }
    await use(context);
  },
  page: async ({ page }, use, testInfo) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const res = await goto(url, options);
      if (/verifying your connection/i.test(await page.title().catch(() => ''))) {
        const why = `NOT CHECKED: Shopify asked this runner to verify its connection at ${url}`;
        if (process.env.CHALLENGE === 'fail') throw new Error(why);
        testInfo.skip(true, why);
      }
      return res;
    };
    await use(page);
  },
});

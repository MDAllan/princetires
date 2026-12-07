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
export const test = base.extend({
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

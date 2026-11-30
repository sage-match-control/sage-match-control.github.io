// The operator board in halves (?halves=1; pampanga-interclub-year-end-2026-spec §6.3): a manual scroll of either half
// shows "Back to now" and holds the board where it was scrolled to across a refresh, until BACK_TO_NOW_MS has passed.
// The comparison harness never scrolls (its screenshots are full-page), so nothing else would catch a refresh that
// jumps the board back to the slot in play. Runs on the Pampanga Inter-Club's own board, in fixture mode.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_ROOT } from '../helpers/paths.mjs';
import { launchBrowser, openPage, settle } from '../helpers/browser.mjs';
import { startSite } from '../helpers/server.mjs';

const PAGE = '/events/pampanga-interclub-2026/schedule.html?day=pampanga-interclub-day1&halves=1&fixture=day1-mid';
const TIME = '2026-12-05T13:00:00+08:00';

const scrollTops = page => page.evaluate(() => ({
  top: document.getElementById('halfTop').scrollTop,
  bottom: document.getElementById('halfBottom').scrollTop,
}));
const backToNowShown = page => page.evaluate(() => !document.getElementById('backToNow').hidden);

describe('the operator board in halves', () => {
  let browser, site;
  before(async () => { browser = await launchBrowser(); site = await startSite({ root: SITE_ROOT }); });
  after(async () => { await browser.close(); await site.close(); });

  async function withBoard(fn) {
    const h = await openPage(browser, site.baseUrl + PAGE, { viewport: { width: 1280, height: 800 }, time: TIME });
    try {
      await settle(h.page);
      await fn(h);
      assert.deepEqual(h.errors, [], 'the page logged errors');
    } finally { await h.close(); }
  }

  for (const half of ['halfTop', 'halfBottom']) {
    it(`a scroll of ${half === 'halfTop' ? 'the top' : 'the bottom'} half moves both, shows Back to now and survives a refresh`, async () => {
      await withBoard(async ({ page }) => {
        const start = await scrollTops(page);
        assert.equal(await backToNowShown(page), false, 'no Back to now before a scroll');
        const target = start.top + 500;
        await page.locator(`#${half}`).hover();
        await page.mouse.wheel(0, 500);
        await page.waitForFunction(t => document.getElementById('halfTop').scrollTop >= t - 1
          && document.getElementById('halfBottom').scrollTop >= t - 1, target);
        await settle(page);
        assert.equal(await backToNowShown(page), true, 'Back to now shows after a manual scroll');
        const scrolled = await scrollTops(page);

        await page.clock.runFor(11_000);   // one poll (POLL_INTERVAL_MS) and the redraw it brings
        await settle(page);
        assert.deepEqual(await scrollTops(page), scrolled, 'the refresh keeps the board where it was scrolled to');
        assert.equal(await backToNowShown(page), true, 'Back to now still shows');

        await page.locator('#backToNow').click();
        await settle(page);
        assert.deepEqual(await scrollTops(page), start, 'Back to now returns both halves to the slot in play');
        assert.equal(await backToNowShown(page), false, 'and hides itself');
      });
    });
  }
});

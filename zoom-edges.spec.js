// @ts-check
/**
 * ZOOM-EDGES (2026-12-02): after a deep zoom the whole view is sharp, not its middle first.
 *
 * An estimator, on a trackpad: the change DEEP-ZOOM made showed with the cursor at the middle
 * of the screen and not toward its edges. Past the canvas budget the full-page base is soft and
 * the tile compositor (pdf-tile-cache.js) lays sharp 512 px cells over the view. Measured on the
 * restaurant sheet at 3000%: the cells filled outward from the view's centre with a 200 ms settle
 * between each, so a pointer at a corner waited 1.5 to 3 s where the centre waited 0.7 s; the
 * sharp window the zoom commit had already painted was dropped the moment the soft base landed;
 * and where one screen of cells passed the budget the corner cells were evicted and rastered
 * again for as long as the view stood. Pinned here:
 *   1. the first cell to land is the one under the pointer,
 *   2. once a zoom commit has painted the view sharp, no frame shows part of it soft again,
 *   3. a screen of cells past the budget is kept whole, and the rastering stops.
 */
const { test, expect } = require('@playwright/test');
const { bootApp, collectConsoleErrors, uploadPdf } = require('./spec-helpers');

const TILE = 512;        // pdf-tile-cache.js TILE_CSS
const DEEP = 30;         // 3000%

// The sheet filling the view at 300%, its centre at the view's centre.
async function fillView(page) {
  await page.evaluate(() => {
    const st = window.state, App = window.App;
    st.maxZoom = 50;
    const wrap = document.getElementById('canvasWrapper').getBoundingClientRect();
    const vp = st.pages[0].pdfPage.getViewport({ scale: 1, rotation: st.pages[0].rotation ?? 0 });
    st.zoom = 3;
    st.pan = { x: wrap.width / 2 - vp.width * 1.5, y: wrap.height / 2 - vp.height * 1.5 };
    App.renderPdf();
  });
  await page.waitForFunction(() => {
    const c = /** @type {HTMLCanvasElement} */ (document.getElementById('pdfCanvas'));
    return !!c && c.width > 0 && Math.abs(parseFloat(c.style.width) / window.state.zoom - window.state.pages[0].pdfPage.getViewport({ scale: 1 }).width) < 1 && Math.abs(window.state.zoom - 3) < 1e-9;
  }, null, { timeout: 30000 });
  await page.waitForTimeout(300);
}

// A point of the view, as fractions of the wrapper, in client px.
const viewPoint = (page, fx, fy) => page.evaluate(({ fx, fy }) => {
  const r = document.getElementById('canvasWrapper').getBoundingClientRect();
  return { x: r.left + r.width * fx, y: r.top + r.height * fy };
}, { fx, fy });

// A trackpad zoom to about 3300%: the real pointer at `pt` (so the app knows where it is), then
// twelve wheel steps, one a frame, dispatched in the page so no round trip can stretch a gap
// past the 150 ms commit debounce and split the gesture in two.
async function wheelZoomDeep(page, pt) {
  await page.mouse.move(pt.x, pt.y);
  await page.evaluate(async (pt) => {
    const wrapper = document.getElementById('canvasWrapper');
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    for (let i = 0; i < 12; i++) {
      // deltaY +200: the factor is exp(0.2) a step, under the per-frame clamp. 3 x exp(2.4) = 33.
      wrapper.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: pt.x, clientY: pt.y, deltaY: 200 }));
      await raf();
    }
  }, pt);
}

// The cells the view needs, from the same window math the compositor uses.
const visibleCells = (page) => page.evaluate((TILE) => {
  const st = window.state;
  const r = document.getElementById('canvasWrapper').getBoundingClientRect();
  const c = /** @type {HTMLCanvasElement} */ (document.getElementById('pdfCanvas'));
  const x0 = Math.max(0, -st.pan.x), y0 = Math.max(0, -st.pan.y);
  const x1 = Math.min(parseFloat(c.style.width), x0 + r.width), y1 = Math.min(parseFloat(c.style.height), y0 + r.height);
  const keys = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y1 - 0.01) / TILE); ty++) {
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x1 - 0.01) / TILE); tx++) keys.push(tx + '|' + ty);
  }
  return keys;
}, TILE);

// Every cell of the view cached, nothing in flight, the exact render landed.
async function waitForWholeGrid(page) {
  await page.waitForFunction((TILE) => {
    const st = window.state, s = window.App.__tileGridStats();
    const c = /** @type {HTMLCanvasElement} */ (document.getElementById('pdfCanvas'));
    if (!c || !c.width || s.inFlight > 0) return false;
    if (Math.abs(parseFloat(c.style.width) / st.zoom - st.pages[0].pdfPage.getViewport({ scale: 1 }).width) > 1) return false;   // the base is at this zoom
    const r = document.getElementById('canvasWrapper').getBoundingClientRect();
    const x0 = Math.max(0, -st.pan.x), y0 = Math.max(0, -st.pan.y);
    const x1 = Math.min(parseFloat(c.style.width), x0 + r.width), y1 = Math.min(parseFloat(c.style.height), y0 + r.height);
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y1 - 0.01) / TILE); ty++) {
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x1 - 0.01) / TILE); tx++) if (!s.keys.includes(tx + '|' + ty)) return false;
    }
    return true;
  }, TILE, { timeout: 30000 });
}

test.describe('ZOOM-EDGES: a deep zoom is sharp to the edges of the view', () => {
  test('the cell under the pointer lands first, and the view never goes soft again once it is sharp', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await bootApp(page, { viewport: { width: 1600, height: 1000 } });
    await uploadPdf(page, 'samples/sample-plan-advanced.pdf');
    await fillView(page);

    // Every frame from here: is the sharp layer up, and does it cover the view's centre, the
    // pointer's corner and the three other corners? The count starts over whenever the zoom
    // moves (mid-gesture the view is a stretched preview, soft by design), so `drops` is the
    // frames that showed any of the five soft AFTER a frame at the SAME zoom showed all five sharp.
    await page.evaluate(() => {
      const rec = { zoom: 0, full: 0, drops: 0, fullWithNoCells: 0, stop: false };
      /** @type {any} */ (window).__zoomEdges = rec;
      const at = [[0.5, 0.5], [0.94, 0.92], [0.06, 0.08], [0.94, 0.08], [0.06, 0.92]];
      const tick = () => {
        if (rec.stop) return;
        if (window.state.zoom !== rec.zoom) { rec.zoom = window.state.zoom; rec.full = 0; rec.drops = 0; rec.fullWithNoCells = 0; }
        const crop = /** @type {HTMLCanvasElement} */ (document.getElementById('cropCanvas'));
        let sharp = false;
        if (crop && crop.width > 0 && crop.style.display !== 'none') {
          const wrap = document.getElementById('canvasWrapper').getBoundingClientRect();
          const cr = crop.getBoundingClientRect();
          const g = crop.getContext('2d');
          sharp = at.every(([fx, fy]) => {
            const sx = wrap.left + wrap.width * fx, sy = wrap.top + wrap.height * fy;
            if (sx < cr.left || sx >= cr.right || sy < cr.top || sy >= cr.bottom) return false;
            return g.getImageData(Math.floor((sx - cr.left) / cr.width * crop.width), Math.floor((sy - cr.top) / cr.height * crop.height), 1, 1).data[3] > 0;
          });
        }
        if (sharp) {
          rec.full++;
          if (window.App.__tileGridStats().tiles === 0) rec.fullWithNoCells++;
        } else if (rec.full > 0) rec.drops++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    const corner = await viewPoint(page, 0.94, 0.92);
    await wheelZoomDeep(page, corner);
    await waitForWholeGrid(page);
    await page.waitForTimeout(400);

    const got = await page.evaluate((TILE) => {
      const st = window.state, rec = /** @type {any} */ (window).__zoomEdges;
      rec.stop = true;
      const s = window.App.__tileGridStats();
      const r = document.getElementById('canvasWrapper').getBoundingClientRect();
      return {
        rec, first: s.keys[0], inFlight: s.inFlight,
        pointerCell: Math.floor(st.mousePos.x * st.zoom / TILE) + '|' + Math.floor(st.mousePos.y * st.zoom / TILE),
        centreCell: Math.floor((r.width / 2 - st.pan.x) / TILE) + '|' + Math.floor((r.height / 2 - st.pan.y) / TILE),
        zoom: st.zoom,
      };
    }, TILE);

    expect(got.zoom).toBeGreaterThanOrEqual(DEEP);
    expect(got.pointerCell).not.toBe(got.centreCell);   // the pointer's corner is another cell than the centre's
    expect(got.first).toBe(got.pointerCell);            // 1. outward from the pointer
    expect(got.rec.full).toBeGreaterThan(0);
    expect(got.rec.fullWithNoCells).toBeGreaterThan(0); // the commit's own window was up, whole, before any cell
    expect(got.rec.drops).toBe(0);                      // 2. and nothing went soft after it
    errors.assertNoErrors();
  });

  test.describe('at twice the pixel density, without navigator.deviceMemory', () => {
    test.use({ deviceScaleFactor: 2, viewport: { width: 2000, height: 1300 } });

    test('a screen of cells past the budget stays whole and the rastering stops', async ({ page }) => {
      // Safari and Firefox report no device memory: the grid's budget is then its smaller one.
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined, configurable: true });
      });
      const errors = collectConsoleErrors(page);
      await bootApp(page);
      await uploadPdf(page, 'samples/sample-plan-advanced.pdf');
      await fillView(page);

      const corner = await viewPoint(page, 0.94, 0.92);
      await wheelZoomDeep(page, corner);
      await waitForWholeGrid(page);

      const cells = await visibleCells(page);
      const before = await page.evaluate(() => window.App.__tileGridStats());
      expect(before.totalPx).toBeGreaterThan(before.budgetPx);          // the case: one screen of cells is over the budget
      for (const k of cells) expect(before.keys).toContain(k);          // 3. every cell of the view is kept
      await page.waitForTimeout(1500);
      const after = await page.evaluate(() => window.App.__tileGridStats());
      expect(after.rasters).toBe(before.rasters);                       // and nothing is rastered again
      expect(after.inFlight).toBe(0);
      for (const k of cells) expect(after.keys).toContain(k);
      errors.assertNoErrors();
    });
  });
});

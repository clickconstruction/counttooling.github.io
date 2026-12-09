// @ts-check
/**
 * Tests: TRACKPAD-NAV (2026-11-30, field report: wendi). Working the sheet without a
 * mouse wheel or a middle button.
 *
 *   - A wheel event is read by intent (sheet-nav-model.js classifyWheel): a mouse wheel
 *     zooms exactly as before, a trackpad's two-finger scroll SLIDES the sheet, and a
 *     pinch zooms the way the fingers move. Before, every scroll zoomed at the pointer
 *     and a spread pinch zoomed out.
 *   - Zoom Settings carries the device's override (Auto / Zooms / Slides) and the edge
 *     slide switch, under the zoomSettings key with the wheel speed.
 *   - L arms the last line type again with no dialog; pressed again it opens the picker.
 *   - M (and the Move button) keep a line in progress: a Line start is parked as a ring
 *     for L to pick back up, a polyline or duct draft waits for P / U. Esc still drops them.
 *   - The edge slide: a line in progress held at an edge of the plan area brings the
 *     hidden sheet into view, and only hidden sheet.
 */
const { test, expect } = require('@playwright/test');
const { bootApp, uploadPdf, collectConsoleErrors, PDFS } = require('./spec-helpers');

/**
 * Boot on the one-page test sheet with a scale, two line types and a known view.
 * Auto reads a trackpad on macOS only (sheet-nav-model.js says why), and the suite's browser
 * reports Windows or Linux, so the page is told it is a Mac unless a test is about the others.
 */
async function boot(page, opts = {}) {
  await page.addInitScript((p) => {
    Object.defineProperty(navigator, 'platform', { get: () => p.legacy });
    Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: p.ua }) });
  }, opts.mac === false ? { legacy: 'Win32', ua: 'Windows' } : { legacy: 'MacIntel', ua: 'macOS' });
  await bootApp(page, { viewport: { width: 1300, height: 900 } });
  await uploadPdf(page, PDFS.onePage);
  await page.evaluate(() => {
    const s = window.state;
    s.pages[0].scale = { pixelsPerUnit: 12, unit: 'ft', label: '1/4" = 1\'' };
    s.zoom = 1; s.pan = { x: 60, y: 40 };
    s.lineTypes = [
      { id: 'gas', name: 'Gas', color: '#e8c547', curveStyle: 'straight' },
      { id: 'cw', name: 'Cold water', color: '#3050f0', curveStyle: 'straight' },
    ];
    s.activeLineTypeId = null;
    s.tool = window.App.TOOL.NONE;
    window.App.hideModal && window.App.hideModal('airboardToastModal');
    window.App.renderPdf();
    window.App.updateUI();
  });
}

const frames = (page, n = 3) => page.evaluate((count) => new Promise((resolve) => {
  let left = count;
  const tick = () => (--left <= 0 ? resolve(null) : requestAnimationFrame(tick));
  requestAnimationFrame(tick);
}), n);

/** The plan area's rect. */
const wrapRect = (page) => page.evaluate(() => {
  const r = document.getElementById('canvasWrapper').getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
});

/**
 * One wheel event at a point of the plan area (offsets from its top-left), as a device
 * reports it. wheelDeltaY is Chromium's legacy field, which the classifier reads.
 */
async function wheel(page, at, init, times = 1) {
  await page.evaluate(({ at, init, times }) => {
    const wrap = document.getElementById('canvasWrapper');
    const r = wrap.getBoundingClientRect();
    for (let i = 0; i < times; i++) {
      wrap.dispatchEvent(new WheelEvent('wheel', Object.assign({ bubbles: true, cancelable: true, clientX: r.left + at.x, clientY: r.top + at.y }, init)));
    }
  }, { at, init, times });
  await frames(page);
}
const MOUSE_NOTCH_IN = { deltaY: 120, wheelDeltaY: -120 };              // the app's own direction: +deltaY zooms in
const TWO_FINGERS = (dy, dx = 0) => ({ deltaY: dy, deltaX: dx, wheelDeltaY: -3 * dy });
const PINCH = (dy) => ({ deltaY: dy, wheelDeltaY: Math.round(-3 * dy), ctrlKey: true });

const view = (page) => page.evaluate(() => ({ zoom: window.state.zoom, x: window.state.pan.x, y: window.state.pan.y }));
const TOOL = (page) => page.evaluate(() => window.App.TOOL);

/** Screen point for a sheet (PDF) point at the live view. */
const screenFor = (page, pdf) => page.evaluate((p) => {
  const r = document.getElementById('canvasWrapper').getBoundingClientRect();
  const s = window.state;
  return { x: r.left + s.pan.x + p.x * s.zoom, y: r.top + s.pan.y + p.y * s.zoom };
}, pdf);
async function clickSheet(page, pdf) {
  const p = await screenFor(page, pdf);
  await page.mouse.click(p.x, p.y);
}
const press = (page, key) => page.keyboard.press(key);
const armLine = (page, id) => page.evaluate((lineTypeId) => window.App.setActiveLineType(lineTypeId), id);

test.describe('TRACKPAD-NAV: slide, pinch and zoom by intent', () => {
  /** @type {ReturnType<typeof collectConsoleErrors>} */
  let errors;
  test.beforeEach(async ({ page }) => { errors = collectConsoleErrors(page); await boot(page); });
  test.afterEach(() => { errors.assertNoErrors(); });

  test('the model and the readers are published', async ({ page }) => {
    expect(await page.evaluate(() => [
      typeof window.SheetNavModel.classifyWheel, typeof window.App.getScrollMode, typeof window.App.isEdgePanEnabled,
      typeof window.App.reloadZoomPrefs, typeof window.App.panSheetBy, window.App.getScrollMode(), window.App.isEdgePanEnabled(),
    ])).toEqual(['function', 'function', 'function', 'function', 'function', 'auto', true]);
  });

  test('a mouse wheel still zooms at the pointer, the sheet point under it held', async ({ page }) => {
    const at = { x: 400, y: 300 };
    const before = await view(page);
    const pdfBefore = { x: (at.x - before.x) / before.zoom, y: (at.y - before.y) / before.zoom };
    await wheel(page, at, MOUSE_NOTCH_IN);
    const after = await view(page);
    expect(after.zoom).toBeCloseTo(before.zoom * Math.exp(0.12), 6);   // the same step as ever
    expect((at.x - after.x) / after.zoom).toBeCloseTo(pdfBefore.x, 4);
    expect((at.y - after.y) / after.zoom).toBeCloseTo(pdfBefore.y, 4);
  });

  test('a two-finger scroll slides the sheet and leaves the zoom alone', async ({ page }) => {
    await page.evaluate(() => { window.state.zoom = 3; window.state.pan = { x: -400, y: -300 }; window.App.renderPdf(); });
    const before = await view(page);
    await wheel(page, { x: 400, y: 300 }, TWO_FINGERS(12, 3), 5);   // fingers up and a little left: what is below comes in
    const after = await view(page);
    expect(after.zoom).toBe(before.zoom);
    expect(after.y).toBeCloseTo(before.y - 60, 6);
    expect(after.x).toBeCloseTo(before.x - 15, 6);
    // Straight down, no sideways part: still a slide (whole pixels, the precise-scroll signature).
    await wheel(page, { x: 400, y: 300 }, TWO_FINGERS(-20), 2);
    const back = await view(page);
    expect(back.zoom).toBe(before.zoom);
    expect(back.y).toBeCloseTo(after.y + 40, 6);
    // Sideways only slides too.
    await wheel(page, { x: 400, y: 300 }, { deltaX: 25, deltaY: 0, wheelDeltaY: 0 });
    expect((await view(page)).x).toBeCloseTo(back.x - 25, 6);
  });

  test('the first slide in Auto says so once, with the way to change it', async ({ page }) => {
    await page.evaluate(() => { window.state.zoom = 3; window.state.pan = { x: -400, y: -300 }; window.App.renderPdf(); });
    await wheel(page, { x: 400, y: 300 }, TWO_FINGERS(12, 3));
    await expect(page.locator('#airboardToastText')).toContainText('slides the sheet');
    expect(await page.evaluate(() => localStorage.getItem('clickcount-scroll-slide-notice'))).toBe('1');
  });

  test('a pinch zooms the way the fingers move: spread in, close out', async ({ page }) => {
    const at = { x: 500, y: 350 };
    const start = await view(page);
    await wheel(page, at, PINCH(-3), 10);   // browsers report a spread as a negative Ctrl-wheel
    const spread = await view(page);
    expect(spread.zoom).toBeGreaterThan(start.zoom * 1.2);   // was a 3% zoom OUT before the fix
    expect((at.x - spread.x) / spread.zoom).toBeCloseTo((at.x - start.x) / start.zoom, 3);   // about the pointer
    await wheel(page, at, PINCH(3), 10);
    expect((await view(page)).zoom).toBeCloseTo(start.zoom, 3);
  });

  test('a scroll cannot lose the sheet: a corner of it always stays on screen', async ({ page }) => {
    await wheel(page, { x: 400, y: 300 }, TWO_FINGERS(4000, 4000), 4);
    const info = await page.evaluate(() => {
      const s = window.state, r = document.getElementById('canvasWrapper').getBoundingClientRect();
      const vp = s.pages[0].pdfPage.getViewport({ scale: 1, rotation: s.pages[0].rotation || 0 });
      return { right: s.pan.x + vp.width * s.zoom, bottom: s.pan.y + vp.height * s.zoom, keep: window.SheetNavModel.PAN_KEEP_VISIBLE_PX, w: r.width, h: r.height };
    });
    expect(info.right).toBeGreaterThanOrEqual(Math.min(info.keep, info.w) - 0.001);
    expect(info.bottom).toBeGreaterThanOrEqual(Math.min(info.keep, info.h) - 0.001);
    await wheel(page, { x: 400, y: 300 }, TWO_FINGERS(-9000, -9000), 4);
    const v = await view(page);
    expect(v.x).toBeLessThanOrEqual(info.w - info.keep + 0.001);
    expect(v.y).toBeLessThanOrEqual(info.h - info.keep + 0.001);
  });

  test('a line in progress follows the pointer while the sheet slides under it', async ({ page }) => {
    await page.evaluate(() => { window.state.zoom = 3; window.state.pan = { x: -400, y: -300 }; window.App.renderPdf(); });
    await armLine(page, 'gas');
    await clickSheet(page, { x: 260, y: 220 });
    expect(await page.evaluate(() => !!window.state.quickLineStart)).toBe(true);
    const r = await wrapRect(page);
    await page.mouse.move(r.left + 600, r.top + 500);
    await wheel(page, { x: 600, y: 500 }, TWO_FINGERS(30), 3);
    const got = await page.evaluate(() => ({ m: window.state.mousePos, s: window.state.quickLineStart, pan: window.state.pan, zoom: window.state.zoom }));
    // The band's far end is the sheet point now under the resting pointer; the start has not moved.
    expect(got.m.x).toBeCloseTo((600 - got.pan.x) / got.zoom, 3);
    expect(got.m.y).toBeCloseTo((500 - got.pan.y) / got.zoom, 3);
    expect(got.s).toEqual({ x: 260, y: 220 });
  });

  test('Zoom Settings: the override and the edge switch are saved and take effect', async ({ page }) => {
    await page.evaluate(() => window.App.showZoomModal());
    await expect(page.locator('#zoomModal')).toHaveClass(/visible/);
    await expect(page.locator('input[name="zoomScrollMode"][value="auto"]')).toBeChecked();
    await expect(page.locator('#zoomEdgePanBtn')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#zoomScrollModeHint')).toContainText('mouse wheel zooms');
    await page.locator('#zoomModal .radio-seg label:has(input[value="zoom"])').click();
    await expect(page.locator('#zoomScrollModeHint')).toContainText('Any scroll zooms');
    await page.locator('#zoomEdgePanBtn').click();
    await page.locator('#zoomModalClose').click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('zoomSettings')))).toEqual({ wheelZoomSpeed: 1, scrollMode: 'zoom', edgePan: false });
    expect(await page.evaluate(() => [window.App.getScrollMode(), window.App.isEdgePanEnabled()])).toEqual(['zoom', false]);
    // "Zooms": two fingers zoom again, the old way.
    const before = await view(page);
    await wheel(page, { x: 400, y: 300 }, TWO_FINGERS(12, 3), 5);
    const after = await view(page);
    expect(after.zoom).toBeGreaterThan(before.zoom);
    // "Slides": a mouse wheel slides; a pinch still zooms.
    await page.evaluate(() => window.App.showZoomModal());
    await expect(page.locator('input[name="zoomScrollMode"][value="zoom"]')).toBeChecked();
    await expect(page.locator('#zoomEdgePanBtn')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#zoomModal .radio-seg label:has(input[value="pan"])').click();
    await page.locator('#zoomModalClose').click();
    const z = await view(page);
    await wheel(page, { x: 400, y: 300 }, { deltaY: 100, wheelDeltaY: -120 });
    const slid = await view(page);
    expect(slid.zoom).toBe(z.zoom);
    expect(slid.y).toBeCloseTo(z.y - 100, 6);
    await wheel(page, { x: 400, y: 300 }, PINCH(-3), 5);
    expect((await view(page)).zoom).toBeGreaterThan(slid.zoom);
  });
});

test.describe('TRACKPAD-NAV: off macOS, Auto never guesses a trackpad', () => {
  /** @type {ReturnType<typeof collectConsoleErrors>} */
  let errors;
  test.beforeEach(async ({ page }) => { errors = collectConsoleErrors(page); await boot(page, { mac: false }); });
  test.afterEach(() => { errors.assertNoErrors(); });

  test('every plain scroll zooms in Auto, Slides is the touchpad setting, and the pinch is right in both', async ({ page }) => {
    const at = { x: 400, y: 300 };
    // The shapes a Windows touchpad, a high-resolution wheel and zoom-edges.spec.js's own
    // synthetic wheel share: whole pixels, no whole notch. All zoom, none slides.
    for (const init of [TWO_FINGERS(12, 3), TWO_FINGERS(12), { deltaY: 200 }, MOUSE_NOTCH_IN]) {
      const before = await view(page);
      await wheel(page, at, init);
      const after = await view(page);
      expect(after.zoom, JSON.stringify(init)).toBeGreaterThan(before.zoom);
      expect((at.x - after.x) / after.zoom).toBeCloseTo((at.x - before.x) / before.zoom, 3);
    }
    // No slide happened, so no notice either.
    expect(await page.evaluate(() => localStorage.getItem('clickcount-scroll-slide-notice'))).toBe(null);
    // The pinch is fixed here too.
    const z = await view(page);
    await wheel(page, at, PINCH(-3), 5);
    expect((await view(page)).zoom).toBeGreaterThan(z.zoom);
    // The dialog says what Auto does on this machine, and Slides turns the two fingers on.
    await page.evaluate(() => window.App.showZoomModal());
    await expect(page.locator('#zoomScrollModeHint')).toContainText('choose Slides');
    await page.locator('#zoomModal .radio-seg label:has(input[value="pan"])').click();
    await expect(page.locator('#zoomScrollModeHint')).toContainText('Any scroll slides');
    await page.locator('#zoomModalClose').click();
    const s0 = await view(page);
    await wheel(page, at, TWO_FINGERS(12, 3), 5);
    const s1 = await view(page);
    expect(s1.zoom).toBe(s0.zoom);
    expect(s1.y).toBeCloseTo(s0.y - 60, 6);
    await wheel(page, at, PINCH(-3), 5);
    expect((await view(page)).zoom).toBeGreaterThan(s1.zoom);
  });
});

/** What the footer's scroll button says, and what is stored. */
const scrollState = (page) => page.evaluate(() => {
  const b = document.getElementById('scrollModeBtn');
  const shown = (sel) => getComputedStyle(b.querySelector(sel)).display !== 'none';
  return {
    mode: window.App.getScrollMode(), icon: b.dataset.mode, pressed: b.getAttribute('aria-pressed'), title: b.title,
    lit: getComputedStyle(b).backgroundColor === getComputedStyle(document.getElementById('zoomFit')).backgroundColor ? false : true,
    zoomIcon: shown('.scroll-mode-zoom'), slideIcon: shown('.scroll-mode-slide'),
    stored: (JSON.parse(localStorage.getItem('zoomSettings') || '{}') || {}).scrollMode || null,
  };
});

test.describe('SCROLL-KEY: Z flips a scroll between zooming and sliding the sheet', () => {
  /** @type {ReturnType<typeof collectConsoleErrors>} */
  let errors;
  test.beforeEach(async ({ page }) => { errors = collectConsoleErrors(page); await boot(page); });
  test.afterEach(() => { errors.assertNoErrors(); });

  test('on a Mac: Z makes two fingers zoom, Z again slides; the button, the toast and the store agree', async ({ page }) => {
    await page.evaluate(() => { window.state.zoom = 2; window.state.pan = { x: -300, y: -200 }; window.App.renderPdf(); });
    const at = { x: 400, y: 300 };
    expect(await scrollState(page)).toEqual({ mode: 'auto', icon: 'slide', pressed: 'false', lit: false, title: 'Scrolling slides the sheet · Z switches', zoomIcon: false, slideIcon: true, stored: null });

    await press(page, 'z');
    // Z lights the button: the accent fill, not the plain one Fit wears beside it.
    expect(await scrollState(page)).toEqual({ mode: 'zoom', icon: 'zoom', pressed: 'true', lit: true, title: 'Scrolling zooms · Z switches', zoomIcon: true, slideIcon: false, stored: 'zoom' });
    await expect(page.locator('#airboardToastText')).toHaveText('Scrolling zooms · Z switches back');
    let a = await view(page);
    await wheel(page, at, TWO_FINGERS(12, 3), 5);
    let b = await view(page);
    expect(b.zoom).toBeGreaterThan(a.zoom);   // two fingers zoom, the fast way in
    expect((at.x - b.x) / b.zoom).toBeCloseTo((at.x - a.x) / a.zoom, 3);   // about the pointer
    // A pinch still zooms, the same way as ever.
    await wheel(page, at, PINCH(3), 5);
    expect((await view(page)).zoom).toBeLessThan(b.zoom);

    await press(page, 'z');
    expect(await scrollState(page)).toMatchObject({ mode: 'auto', icon: 'slide', pressed: 'false', lit: false, stored: 'auto' });   // and Z again puts it out
    await expect(page.locator('#airboardToastText')).toHaveText('Scrolling slides the sheet · Z switches back');
    a = await view(page);
    await wheel(page, at, TWO_FINGERS(12, 3), 5);
    b = await view(page);
    expect(b.zoom).toBe(a.zoom);
    expect(b.y).toBeCloseTo(a.y - 60, 6);
    // In Auto on a Mac the mouse wheel zoomed all along; it still does.
    await page.waitForTimeout(250);   // past the two-finger burst
    await wheel(page, at, { deltaY: 4.000244140625, wheelDeltaY: -12 }, 3);
    expect((await view(page)).zoom).toBeGreaterThan(b.zoom);
  });

  test('the footer button is the same switch, and Ctrl+Z is still undo', async ({ page }) => {
    await page.locator('#scrollModeBtn').click();
    expect(await scrollState(page)).toMatchObject({ mode: 'zoom', icon: 'zoom' });
    await page.locator('#scrollModeBtn').click();
    expect(await scrollState(page)).toMatchObject({ mode: 'auto', icon: 'slide' });
    // Ctrl / Cmd + Z never reaches the switch.
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Meta+z');
    expect(await scrollState(page)).toMatchObject({ mode: 'auto', icon: 'slide' });
    // Typing a z into a field is typing.
    await page.locator('#counterSearchInput').click();
    await page.keyboard.type('z');
    expect(await scrollState(page)).toMatchObject({ mode: 'auto', icon: 'slide' });
  });

  test('Zoom Settings and the key are one setting; Slides chosen outright is where Z returns', async ({ page }) => {
    await press(page, 'z');
    await page.evaluate(() => window.App.showZoomModal());
    await expect(page.locator('input[name="zoomScrollMode"][value="zoom"]')).toBeChecked();
    // Under the dialog its own choice is the control: Z does nothing.
    await press(page, 'z');
    expect(await scrollState(page)).toMatchObject({ mode: 'zoom' });
    await page.locator('#zoomModal .radio-seg label:has(input[value="pan"])').click();
    await page.locator('#zoomModalClose').click();
    expect(await scrollState(page)).toMatchObject({ mode: 'pan', icon: 'slide', stored: 'pan' });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('zoomSettings')))).toEqual({ wheelZoomSpeed: 1, scrollMode: 'pan', edgePan: true, slideMode: 'pan' });
    await press(page, 'z');
    expect(await scrollState(page)).toMatchObject({ mode: 'zoom', icon: 'zoom' });
    await press(page, 'z');
    expect(await scrollState(page)).toMatchObject({ mode: 'pan', icon: 'slide' });   // Slides, not Auto
    // The dialog's other fields survive the key.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('zoomSettings')))).toEqual({ wheelZoomSpeed: 1, scrollMode: 'pan', edgePan: true, slideMode: 'pan' });
  });

  test('the choice survives a reload, and the shortcut list carries the key', async ({ page }) => {
    await press(page, 'z');
    await page.reload();
    await page.waitForFunction(() => !!window.App && window.App.bootSettled === true);
    expect(await scrollState(page)).toMatchObject({ mode: 'zoom', icon: 'zoom', pressed: 'true', lit: true });
    await page.evaluate(() => document.getElementById('statusBarMacros').click());
    await page.waitForSelector('#macrosModal.visible');
    const row = await page.evaluate(() => Array.from(document.querySelectorAll('#macrosModal .macros-table tr')).map((tr) => tr.textContent.replace(/\s+/g, ' ').trim()).find((t) => /^Z\s*Scrolling/.test(t)));
    expect(row).toMatch(/^Z\s*Scrolling: zoom or slide the sheet/);
    expect(await page.evaluate(() => { const k = document.querySelector('#macrosKeyboardBoard .kb-key[data-key="Z"]'); return !!k && k.className.includes('is-mapped'); })).toBe(true);
  });
});

test.describe('SCROLL-KEY: off macOS the first Z is the one that slides', () => {
  /** @type {ReturnType<typeof collectConsoleErrors>} */
  let errors;
  test.beforeEach(async ({ page }) => { errors = collectConsoleErrors(page); await boot(page, { mac: false }); });
  test.afterEach(() => { errors.assertNoErrors(); });

  test('Auto shows the magnifier; Z slides (a mouse wheel too); Z again zooms', async ({ page }) => {
    await page.evaluate(() => { window.state.zoom = 2; window.state.pan = { x: -300, y: -200 }; window.App.renderPdf(); });
    const at = { x: 400, y: 300 };
    // Zooming is what this machine does unasked, so the button is not lit; Z lights it.
    expect(await scrollState(page)).toMatchObject({ mode: 'auto', icon: 'zoom', pressed: 'false', lit: false, title: 'Scrolling zooms · Z switches' });
    await press(page, 'z');
    expect(await scrollState(page)).toMatchObject({ mode: 'pan', icon: 'slide', pressed: 'true', lit: true, stored: 'pan' });
    await expect(page.locator('#airboardToastText')).toHaveText('Scrolling slides the sheet · Z switches back');
    let a = await view(page);
    await wheel(page, at, TWO_FINGERS(12, 3), 5);
    let b = await view(page);
    expect(b.zoom).toBe(a.zoom);
    expect(b.y).toBeCloseTo(a.y - 60, 6);
    await wheel(page, at, { deltaY: 100, wheelDeltaY: -120 });   // a notched wheel slides too: the toast said so
    expect((await view(page)).y).toBeCloseTo(b.y - 100, 6);
    await press(page, 'z');
    expect(await scrollState(page)).toMatchObject({ mode: 'zoom', icon: 'zoom', pressed: 'false', lit: false });   // back at the default: out
    a = await view(page);
    await wheel(page, at, TWO_FINGERS(12, 3), 5);
    expect((await view(page)).zoom).toBeGreaterThan(a.zoom);
  });
});

test.describe('TRACKPAD-NAV: L picks the last line type, M keeps the line in progress', () => {
  /** @type {ReturnType<typeof collectConsoleErrors>} */
  let errors;
  test.beforeEach(async ({ page }) => { errors = collectConsoleErrors(page); await boot(page); });
  test.afterEach(() => { errors.assertNoErrors(); });

  test('L: no type selected opens the picker; a selected type arms with no dialog; L again opens the picker', async ({ page }) => {
    const T = await TOOL(page);
    await press(page, 'l');
    await expect(page.locator('#chooseLineTypeModal')).toHaveClass(/visible/);
    // The picker takes the caret a beat after it opens, and the browser hands it back to the
    // page a frame after the close. Let both happen: a key sent inside that frame would be
    // typed into the hidden search field (no hand is that fast; a spec is).
    await expect(page.locator('#lineTypeModalSearchInput')).toBeFocused();
    await press(page, 'Escape');
    await expect(page.locator('#chooseLineTypeModal')).not.toHaveClass(/visible/);
    await page.waitForFunction(() => document.activeElement !== document.getElementById('lineTypeModalSearchInput'));

    await armLine(page, 'gas');
    await press(page, 'm');
    expect(await page.evaluate(() => [window.state.tool, window.state.activeLineTypeId])).toEqual([T.NONE, 'gas']);
    await press(page, 'l');
    await expect(page.locator('#chooseLineTypeModal')).not.toHaveClass(/visible/);
    expect(await page.evaluate(() => [window.state.tool, window.state.activeLineTypeId])).toEqual([T.LINE, 'gas']);
    // Armed already: the next L is how another type is reached.
    await press(page, 'l');
    await expect(page.locator('#chooseLineTypeModal')).toHaveClass(/visible/);
  });

  test('M keeps a Line start as a ring; L picks it back up and the line lands from the first point', async ({ page }) => {
    const T = await TOOL(page);
    await armLine(page, 'gas');
    await clickSheet(page, { x: 120, y: 100 });
    expect(await page.evaluate(() => window.state.quickLineStart)).toEqual({ x: 120, y: 100 });

    await press(page, 'm');
    expect(await page.evaluate(() => ({ tool: window.state.tool, start: window.state.quickLineStart, kept: window.state.parkedLineStart })))
      .toEqual({ tool: T.NONE, start: null, kept: { pt: { x: 120, y: 100 }, pageIdx: 0, lineTypeId: 'gas' } });
    await expect(page.locator('#statusMode')).toContainText('Line start kept');
    // Move is Move: a drag slides the sheet, and the kept start rides the sheet.
    const r = await wrapRect(page);
    await page.mouse.move(r.left + 500, r.top + 400);
    await page.mouse.down();
    await page.mouse.move(r.left + 440, r.top + 330, { steps: 4 });
    await page.mouse.up();
    expect((await view(page)).x).toBeCloseTo(0, 3);
    // M again keeps what M kept.
    await press(page, 'm');
    expect(await page.evaluate(() => window.state.parkedLineStart.pt)).toEqual({ x: 120, y: 100 });

    await press(page, 'l');
    await expect(page.locator('#chooseLineTypeModal')).not.toHaveClass(/visible/);
    expect(await page.evaluate(() => ({ tool: window.state.tool, start: window.state.quickLineStart, kept: window.state.parkedLineStart })))
      .toEqual({ tool: T.LINE, start: { x: 120, y: 100 }, kept: null });
    await clickSheet(page, { x: 320, y: 100 });
    const lines = await page.evaluate(() => window.App.getActiveAnnotations(window.state.pages[0]).quickLines.map((l) => [l.x1, l.y1, l.x2, l.y2, l.lineTypeId]));
    expect(lines).toEqual([[120, 100, 320, 100, 'gas']]);
  });

  test('the kept start: Esc drops it, another line type does not inherit it, the Move button keeps it too', async ({ page }) => {
    const T = await TOOL(page);
    await armLine(page, 'gas');
    await clickSheet(page, { x: 120, y: 100 });
    await page.locator('#moveBtn').click();
    expect(await page.evaluate(() => window.state.parkedLineStart && window.state.parkedLineStart.pt)).toEqual({ x: 120, y: 100 });
    // The line type's own row (or quick key) picks it up as well.
    await armLine(page, 'gas');
    expect(await page.evaluate(() => [window.state.tool, window.state.quickLineStart])).toEqual([T.LINE, { x: 120, y: 100 }]);

    await press(page, 'm');
    await press(page, 'Escape');
    expect(await page.evaluate(() => [window.state.tool, window.state.parkedLineStart])).toEqual([T.NONE, null]);

    await armLine(page, 'gas');
    await clickSheet(page, { x: 140, y: 120 });
    await press(page, 'm');
    await armLine(page, 'cw');   // a different type: a fresh line, and the kept start is gone for good
    expect(await page.evaluate(() => [window.state.tool, window.state.quickLineStart, window.state.parkedLineStart])).toEqual([T.LINE, null, null]);
    await press(page, 'm');
    await armLine(page, 'gas');
    expect(await page.evaluate(() => window.state.quickLineStart)).toBe(null);
  });

  test('M keeps a polyline run: the points stay, P picks it back up, Enter still finishes it', async ({ page }) => {
    const T = await TOOL(page);
    await armLine(page, 'gas');
    await press(page, 'p');
    expect(await page.evaluate(() => window.state.tool)).toBe(T.POLYLINE);
    await clickSheet(page, { x: 100, y: 100 });
    await clickSheet(page, { x: 200, y: 100 });
    await press(page, 'm');
    expect(await page.evaluate(() => [window.state.tool, window.state.drawingPolyline.points.length])).toEqual([T.NONE, 2]);
    await expect(page.locator('#polylineFinishBar')).toHaveClass(/visible/);
    await expect(page.locator('#statusMode')).toContainText('Run kept');
    await press(page, 'p');
    expect(await page.evaluate(() => [window.state.tool, window.state.drawingPolyline.points.length])).toEqual([T.POLYLINE, 2]);
    await clickSheet(page, { x: 200, y: 200 });
    await press(page, 'm');
    await press(page, 'Enter');
    const runs = await page.evaluate(() => window.App.getActiveAnnotations(window.state.pages[0]).polylines.map((p) => p.points.length));
    expect(runs).toEqual([3]);
    expect(await page.evaluate(() => window.state.drawingPolyline)).toBe(null);
  });

  test('M keeps a duct trace in view; U picks it back up; Esc unwinds it from Move', async ({ page }) => {
    const T = await TOOL(page);
    await press(page, 'u');
    await expect(page.locator('#ductCreateModal')).toHaveClass(/visible/);
    await page.locator('#ductCreateW').fill('24');
    await page.locator('#ductCreateH').fill('12');
    await page.locator('#ductCreateStart').click();
    await page.waitForFunction(() => window.state.tool === window.App.TOOL.DUCT && !!window.state.drawingDuct);
    await clickSheet(page, { x: 100, y: 300 });
    await clickSheet(page, { x: 260, y: 300 });
    await press(page, 'm');
    expect(await page.evaluate(() => [window.state.tool, window.state.drawingDuct.vertices.length])).toEqual([T.NONE, 2]);
    await expect(page.locator('#statusMode')).toContainText('Duct run kept');
    await press(page, 'u');
    await expect(page.locator('#ductCreateModal')).not.toHaveClass(/visible/);
    expect(await page.evaluate(() => [window.state.tool, window.state.drawingDuct.vertices.length])).toEqual([T.DUCT, 2]);
    await press(page, 'm');
    await press(page, 'Escape');   // one vertex back, from Move
    expect(await page.evaluate(() => window.state.drawingDuct.vertices.length)).toBe(1);
    await press(page, 'Escape');
    await press(page, 'Escape');
    expect(await page.evaluate(() => [window.state.tool, window.state.drawingDuct])).toEqual([T.NONE, null]);
  });

  test('M still clears a rectangle corner and settles nothing else it did not before', async ({ page }) => {
    const T = await TOOL(page);
    await page.evaluate(() => document.getElementById('roomBtn').click());
    await clickSheet(page, { x: 100, y: 100 });
    expect(await page.evaluate(() => !!window.state.roomBoxStart)).toBe(true);
    await press(page, 'm');
    expect(await page.evaluate(() => [window.state.tool, window.state.roomBoxStart, window.state.parkedLineStart])).toEqual([T.NONE, null, null]);
  });
});

test.describe('TRACKPAD-NAV: the edge slide', () => {
  /** @type {ReturnType<typeof collectConsoleErrors>} */
  let errors;
  test.beforeEach(async ({ page }) => {
    errors = collectConsoleErrors(page);
    await boot(page);
    // Zoomed in: sheet hidden past every edge of the plan area.
    await page.evaluate(() => { window.state.zoom = 3; window.state.pan = { x: -300, y: -300 }; window.App.renderPdf(); window.App.updateUI(); });
  });
  test.afterEach(() => { errors.assertNoErrors(); });

  /** Rest the pointer `inset` px inside the bottom edge of the plan area for `ms`. */
  async function restAtBottom(page, ms, inset = 6) {
    const r = await wrapRect(page);
    await page.mouse.move(r.left + r.width / 2, r.top + r.height / 2);
    await page.mouse.move(r.left + r.width / 2, r.top + r.height - inset, { steps: 3 });
    await page.waitForTimeout(ms);
  }

  test('a line held at the bottom edge brings the sheet below into view, and stops when the pointer leaves the band', async ({ page }) => {
    await armLine(page, 'gas');
    const r = await wrapRect(page);
    await page.mouse.click(r.left + r.width / 2, r.top + r.height / 2);
    const start = await page.evaluate(() => window.state.quickLineStart);
    expect(start).toBeTruthy();
    const before = await view(page);
    await restAtBottom(page, 900);
    const slid = await view(page);
    expect(slid.zoom).toBe(before.zoom);
    expect(slid.x).toBe(before.x);
    expect(slid.y).toBeLessThan(before.y - 100);   // the sheet went up: what was below is in view
    // The band follows: its far end is the sheet point under the resting pointer.
    const m = await page.evaluate(() => window.state.mousePos);
    expect(m.y).toBeCloseTo((r.height - 6 - slid.y) / slid.zoom, 1);
    expect(await page.evaluate(() => window.state.quickLineStart)).toEqual(start);
    // Back in the middle: it holds still.
    await page.mouse.move(r.left + r.width / 2, r.top + r.height / 2, { steps: 3 });
    await frames(page, 4);
    const held = await view(page);
    await page.waitForTimeout(400);
    expect(await view(page)).toEqual(held);
  });

  test('a pointer only passing through the band moves nothing', async ({ page }) => {
    await armLine(page, 'gas');
    const r = await wrapRect(page);
    await page.mouse.click(r.left + r.width / 2, r.top + r.height / 2);
    const before = await view(page);
    await page.mouse.move(r.left + r.width / 2, r.top + r.height - 6, { steps: 2 });
    await page.mouse.move(r.left + r.width / 2, r.top + r.height / 2, { steps: 2 });   // gone again inside the rest time
    await page.waitForTimeout(500);
    expect(await view(page)).toEqual(before);
  });

  test('no line in progress, the switch off, or nothing hidden: the sheet stays put', async ({ page }) => {
    const before = await view(page);
    // Move, nothing in progress.
    await restAtBottom(page, 700);
    expect(await view(page)).toEqual(before);
    // The Line tool armed but no first point yet.
    await armLine(page, 'gas');
    await restAtBottom(page, 700);
    expect(await view(page)).toEqual(before);
    // A line in progress with the switch off.
    const r = await wrapRect(page);
    await page.mouse.click(r.left + r.width / 2, r.top + r.height / 2);
    await page.evaluate(() => { localStorage.setItem('zoomSettings', JSON.stringify({ wheelZoomSpeed: 1, scrollMode: 'auto', edgePan: false })); window.App.reloadZoomPrefs(); });
    await restAtBottom(page, 700);
    expect(await view(page)).toEqual(before);
    // Switched back on, but the whole sheet already in view (Fit): nothing to bring in.
    await page.evaluate(() => { localStorage.removeItem('zoomSettings'); window.App.reloadZoomPrefs(); });
    await press(page, 'Escape');
    await page.evaluate(() => document.getElementById('zoomFit').click());
    await frames(page, 4);
    await armLine(page, 'gas');   // toggles off (same type, armed) ...
    await armLine(page, 'gas');   // ... and on again, clean
    await page.mouse.click(r.left + r.width / 2, r.top + r.height / 2);
    expect(await page.evaluate(() => !!window.state.quickLineStart)).toBe(true);
    const fit = await view(page);
    await restAtBottom(page, 700);
    expect(await view(page)).toEqual(fit);
  });

  test('the slide stops at the sheet\'s own border', async ({ page }) => {
    await armLine(page, 'gas');
    const r = await wrapRect(page);
    await page.mouse.click(r.left + r.width / 2, r.top + r.height / 2);
    // Put the sheet's bottom border 60 px below the plan area, then rest at the edge.
    const sheetH = await page.evaluate(() => {
      const s = window.state;
      const vp = s.pages[0].pdfPage.getViewport({ scale: 1, rotation: s.pages[0].rotation || 0 });
      return vp.height * s.zoom;
    });
    await page.evaluate(({ y }) => { window.state.pan = { x: window.state.pan.x, y }; window.App.renderPdf(); }, { y: r.height - sheetH + 60 });
    await restAtBottom(page, 1200, 2);
    expect((await view(page)).y).toBeCloseTo(r.height - sheetH, 3);
  });
});

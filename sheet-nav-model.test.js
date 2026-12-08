// Node unit tests for sheet-nav-model.js — what a wheel event means on the sheet, the edge
// slide and the pan limits, as a pure model (TRACKPAD-NAV, 2026-11-30). npm run test:unit.
const test = require('node:test');
const assert = require('node:assert');
const m = require('./sheet-nav-model.js');

// One wheel event as each device reports it. wheelDeltaY is Chromium's legacy field: whole
// notches (multiples of 120) for a wheel, -3 x deltaY for a macOS precise scroll.
const macTrackpad = (dy, dx) => ({ deltaMode: 0, deltaX: dx || 0, deltaY: dy, wheelDeltaY: -3 * dy });
// A Mac wheel: tenths of a 40 px line, so fractional pixels, with the same -3 x legacy field.
const macWheel = (tenths) => ({ deltaMode: 0, deltaX: 0, deltaY: 4.000244140625 * tenths, wheelDeltaY: Math.round(-12 * tenths) });
const winWheel = (notches) => ({ deltaMode: 0, deltaX: 0, deltaY: 100 * notches, wheelDeltaY: -120 * notches });
const winTouchpad = (dy, dx) => ({ deltaMode: 0, deltaX: dx || 0, deltaY: dy, wheelDeltaY: Math.round(-1.2 * dy) });
const lineWheel = (lines) => ({ deltaMode: 1, deltaX: 0, deltaY: lines });
const pinch = (dy) => ({ deltaMode: 0, deltaX: 0, deltaY: dy, wheelDeltaY: Math.round(-3 * dy), ctrlKey: true });
const classify = (ev, opts) => m.classifyWheel(ev, Object.assign({ mode: 'auto', isMac: true, prev: null, now: 1000 }, opts));

test('Auto on macOS: a notched wheel zooms and a trackpad slides; off it, every scroll zooms', () => {
  assert.strictEqual(classify(macWheel(1)).intent, 'zoom');
  assert.strictEqual(classify(macWheel(-3)).intent, 'zoom');
  assert.strictEqual(classify(macWheel(10)).intent, 'zoom');   // a fast spin: 40.0024 px, -120
  assert.strictEqual(classify(macTrackpad(12)).intent, 'pan');
  assert.strictEqual(classify(macTrackpad(-1)).intent, 'pan');
  assert.strictEqual(classify(winWheel(1), { isMac: false }).intent, 'zoom');
  assert.strictEqual(classify(winWheel(-2), { isMac: false }).intent, 'zoom');
  // Off macOS Auto never reads a trackpad: a precision touchpad's pixels, a high-resolution
  // wheel's sub-notch pixels and an odd synthetic wheel all look alike there, so all zoom.
  assert.strictEqual(classify(winTouchpad(7), { isMac: false }).intent, 'zoom');
  assert.strictEqual(classify(winTouchpad(7, 3), { isMac: false }).intent, 'zoom');
  assert.strictEqual(classify(macTrackpad(12), { isMac: false }).intent, 'zoom');
  // zoom-edges.spec.js's wheel (deltaY 200, wheelDeltaY 200): a zoom on both.
  for (const isMac of [true, false]) assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: 200, wheelDeltaY: 200 }, { isMac }).intent, 'zoom');
  // A wheel reporting in lines or pages is a wheel anywhere (Firefox).
  assert.strictEqual(classify(lineWheel(3)).intent, 'zoom');
  assert.strictEqual(classify(lineWheel(-3), { isMac: false }).intent, 'zoom');
  assert.strictEqual(classify({ deltaMode: 2, deltaX: 0, deltaY: 1 }).intent, 'zoom');
});

test('the synthetic wheel the specs dispatch (deltaY ±120, wheelDeltaY ∓120) is a mouse wheel', () => {
  // new WheelEvent('wheel', { deltaY: 120 }) in Chromium carries wheelDeltaY -120.
  for (const isMac of [true, false]) {
    assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: 120, wheelDeltaY: -120 }, { isMac }).intent, 'zoom');
    assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: -120, wheelDeltaY: 120 }, { isMac }).intent, 'zoom');
  }
});

test('the rule is conservative: with nothing to read the device by, a scroll stays a zoom', () => {
  // No wheelDeltaY (an older or stricter browser) off a Mac: today's behavior.
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: 30 }, { isMac: false }).intent, 'zoom');
  // A Mac wheel's fractional pixels with no legacy field, or Safari's small one.
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: 4.000244140625 }).intent, 'zoom');
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: 4.000244140625, wheelDeltaY: -12 }).intent, 'zoom');
  // A whole-pixel Mac delta with no legacy field: nothing to read it by.
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: 12 }).intent, 'zoom');
  // macOS, a multiple of 20 px: a wheel's whole half-line or a trackpad's stride, the event
  // cannot say. Alone it stays a zoom (and -120 on 40 px is not read as a notch either way);
  // inside a trackpad burst it slides with the rest.
  assert.strictEqual(m.wheelIsNotched(macTrackpad(40)), false);
  for (const dy of [20, -40, 60]) assert.strictEqual(classify(macTrackpad(dy)).intent, 'zoom', String(dy));
  const burst = classify(macTrackpad(7), { now: 1000 }).burst;
  assert.strictEqual(classify(macTrackpad(40), { prev: burst, now: 1016 }).intent, 'pan');
  // What Playwright's page.mouse.wheel(0, -40) raises on a Mac (drop-peek.spec.js): a zoom.
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 0, deltaY: -40, wheelDeltaY: 120 }).intent, 'zoom');
});

test('on macOS a delta on both axes is two fingers; a sideways-only delta slides anywhere', () => {
  assert.strictEqual(classify(macTrackpad(5, 3)).intent, 'pan');
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 3, deltaY: 5 }).intent, 'pan');   // no legacy field, still two axes
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 3, deltaY: 5 }, { isMac: false }).intent, 'zoom');
  const side = classify({ deltaMode: 0, deltaX: 100, deltaY: 0, wheelDeltaY: 0, shiftKey: true }, { isMac: false, mode: 'zoom' });
  assert.deepStrictEqual([side.intent, side.dx, side.dy], ['pan', 100, 0]);   // Shift + wheel, even with "always zoom"
});

test('a pinch zooms in every mode, and a Ctrl-held notched wheel keeps the wheel\'s own direction', () => {
  for (const mode of m.SCROLL_MODES) {
    assert.strictEqual(classify(pinch(-2.5), { mode }).intent, 'pinch', mode);
    assert.strictEqual(classify(pinch(3), { mode, isMac: false }).intent, 'pinch', mode);
  }
  assert.strictEqual(classify(Object.assign(winWheel(1), { ctrlKey: true }), { isMac: false }).intent, 'zoom');
  assert.strictEqual(classify(Object.assign(lineWheel(3), { ctrlKey: true })).intent, 'zoom');
  // Cmd + a trackpad scroll zooms the pinch way.
  assert.strictEqual(classify(Object.assign(macTrackpad(10), { metaKey: true })).intent, 'pinch');
});

test('the Zoom Settings override: "zoom" and "pan" say it outright', () => {
  assert.strictEqual(classify(macTrackpad(12), { mode: 'zoom' }).intent, 'zoom');
  assert.strictEqual(classify(winTouchpad(7, 2), { mode: 'zoom', isMac: false }).intent, 'zoom');
  assert.strictEqual(classify(macWheel(1), { mode: 'pan' }).intent, 'pan');
  assert.strictEqual(classify(winWheel(1), { mode: 'pan', isMac: false }).intent, 'pan');
  // Lines become pixels for the slide.
  const lines = classify(lineWheel(3), { mode: 'pan' });
  assert.deepStrictEqual([lines.intent, lines.dx, lines.dy], ['pan', 0, 3 * m.WHEEL_LINE_PX]);
  // Shift + a vertical wheel slides sideways where the browser did not already turn it.
  const shifted = classify(Object.assign(winWheel(1), { shiftKey: true }), { mode: 'pan', isMac: false });
  assert.deepStrictEqual([shifted.intent, shifted.dx, shifted.dy], ['pan', 100, 0]);
  // An unknown stored value reads as Auto.
  assert.strictEqual(m.normalizeScrollMode('sideways'), 'auto');
  assert.strictEqual(m.normalizeScrollMode(undefined), 'auto');
  assert.strictEqual(classify(macTrackpad(12), { mode: 'nonsense' }).intent, 'pan');
});

test('one burst keeps its first verdict; a pause, or a wheel in lines, reads the device again', () => {
  const first = classify(macTrackpad(7), { now: 1000 });
  assert.deepStrictEqual(first.burst, { device: 'trackpad', ts: 1000 });
  // A mid-swipe event that alone would read as a wheel (fractional pixels) still slides.
  const mid = classify({ deltaMode: 0, deltaX: 0, deltaY: 6.5, wheelDeltaY: -19 }, { prev: first.burst, now: 1050 });
  assert.strictEqual(mid.intent, 'pan');
  assert.deepStrictEqual(mid.burst, { device: 'trackpad', ts: 1050 });
  // After the burst window the same event is read afresh.
  const later = classify({ deltaMode: 0, deltaX: 0, deltaY: 6.5, wheelDeltaY: -19 }, { prev: mid.burst, now: 1050 + m.WHEEL_BURST_MS });
  assert.strictEqual(later.intent, 'zoom');
  // Line units settle it even mid-burst.
  assert.strictEqual(classify(lineWheel(3), { prev: first.burst, now: 1010 }).intent, 'zoom');
  // A pinch and a sideways-only delta say nothing about the device: the burst is untouched.
  assert.strictEqual(classify(pinch(2), { prev: first.burst, now: 1010 }).burst, first.burst);
  assert.strictEqual(classify({ deltaMode: 0, deltaX: 9, deltaY: 0, wheelDeltaY: 0 }, { prev: first.burst, now: 1010 }).burst, first.burst);
  assert.strictEqual(classify(pinch(2)).burst, null);
});

test('SCROLL-KEY: scrollModeZooms says what a plain scroll does on this machine', () => {
  assert.strictEqual(m.scrollModeZooms('zoom', true), true);
  assert.strictEqual(m.scrollModeZooms('zoom', false), true);
  assert.strictEqual(m.scrollModeZooms('pan', true), false);
  assert.strictEqual(m.scrollModeZooms('pan', false), false);
  assert.strictEqual(m.scrollModeZooms('auto', true), false);    // a Mac's Auto slides under two fingers
  assert.strictEqual(m.scrollModeZooms('auto', false), true);    // elsewhere Auto is a zoom
  assert.strictEqual(m.scrollModeZooms('nonsense', true), false);   // reads as Auto
  assert.strictEqual(m.scrollModeZooms(undefined, false), true);
});

test('SCROLL-KEY: toggledScrollMode flips zoom and slide, and goes back where the device slid', () => {
  // A Mac: Auto <-> Zooms, so a mouse wheel keeps zooming in both.
  assert.strictEqual(m.toggledScrollMode('auto', true, null), 'zoom');
  assert.strictEqual(m.toggledScrollMode('zoom', true, null), 'auto');
  assert.strictEqual(m.toggledScrollMode('zoom', true, 'auto'), 'auto');
  // An estimator who chose Slides outright gets Slides back, not Auto.
  assert.strictEqual(m.toggledScrollMode('pan', true, null), 'zoom');
  assert.strictEqual(m.toggledScrollMode('zoom', true, 'pan'), 'pan');
  // Off a Mac Auto already zooms, so the first press is the one that slides.
  assert.strictEqual(m.toggledScrollMode('auto', false, null), 'pan');
  assert.strictEqual(m.toggledScrollMode('pan', false, null), 'zoom');
  assert.strictEqual(m.toggledScrollMode('zoom', false, null), 'pan');
  assert.strictEqual(m.toggledScrollMode('zoom', false, 'pan'), 'pan');
  // A remembered mode that would not slide here (Auto, carried to Windows; junk) is not used.
  assert.strictEqual(m.toggledScrollMode('zoom', false, 'auto'), 'pan');
  assert.strictEqual(m.toggledScrollMode('zoom', true, 'zoom'), 'auto');
  assert.strictEqual(m.toggledScrollMode('zoom', true, 'sideways'), 'auto');
  // Two presses always come home.
  for (const isMac of [true, false]) for (const mode of m.SCROLL_MODES) {
    const once = m.toggledScrollMode(mode, isMac, null);
    assert.notStrictEqual(m.scrollModeZooms(once, isMac), m.scrollModeZooms(mode, isMac), mode + ' ' + isMac);
    const twice = m.toggledScrollMode(once, isMac, m.scrollModeZooms(mode, isMac) ? null : mode);
    assert.strictEqual(m.scrollModeZooms(twice, isMac), m.scrollModeZooms(mode, isMac), mode + ' ' + isMac);
  }
});

test('isMacLikeNavigator prefers userAgentData and falls back to platform', () => {
  assert.strictEqual(m.isMacLikeNavigator({ userAgentData: { platform: 'macOS' }, platform: 'Win32' }), true);
  assert.strictEqual(m.isMacLikeNavigator({ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' }), false);
  assert.strictEqual(m.isMacLikeNavigator({ platform: 'MacIntel' }), true);
  assert.strictEqual(m.isMacLikeNavigator({ userAgentData: { platform: '' }, platform: 'Linux x86_64' }), false);
  assert.strictEqual(m.isMacLikeNavigator(null), false);
});

test('isMacLikePlatform reads the platform strings browsers give', () => {
  for (const p of ['MacIntel', 'macOS', 'iPad', 'iPhone']) assert.strictEqual(m.isMacLikePlatform(p), true, p);
  for (const p of ['Win32', 'Windows', 'Linux x86_64', 'Android', '', null, undefined]) assert.strictEqual(m.isMacLikePlatform(p), false, String(p));
});

test('edgePanVelocity: nothing in the middle, a push in the band, hardest at the very edge', () => {
  const W = 1000, H = 600, Z = m.EDGE_PAN_ZONE_PX, MAX = m.EDGE_PAN_MAX_PX_PER_S;
  assert.deepStrictEqual(m.edgePanVelocity(500, 300, W, H), { x: 0, y: 0 });
  assert.deepStrictEqual(m.edgePanVelocity(Z, H - Z, W, H), { x: 0, y: 0 });         // the band's inner line is still the middle
  assert.deepStrictEqual(m.edgePanVelocity(500, H, W, H), { x: 0, y: MAX });         // bottom edge: push down
  assert.deepStrictEqual(m.edgePanVelocity(500, 0, W, H), { x: 0, y: -MAX });        // top edge: push up
  assert.deepStrictEqual(m.edgePanVelocity(0, 300, W, H), { x: -MAX, y: 0 });
  assert.deepStrictEqual(m.edgePanVelocity(W, 300, W, H), { x: MAX, y: 0 });
  const half = m.edgePanVelocity(500, H - Z / 2, W, H).y;
  assert.ok(Math.abs(half - MAX / 4) < 1e-9, 'eases in with the square of the depth');
  const corner = m.edgePanVelocity(W - 1, H - 1, W, H);
  assert.ok(corner.x > 0 && corner.y > 0, 'a corner pushes both ways');
  // Off the plan area, or an area too small to have a middle: nothing.
  assert.deepStrictEqual(m.edgePanVelocity(-5, 300, W, H), { x: 0, y: 0 });
  assert.deepStrictEqual(m.edgePanVelocity(500, H + 5, W, H), { x: 0, y: 0 });
  assert.deepStrictEqual(m.edgePanVelocity(10, 10, 2 * Z, 2 * Z), { x: 0, y: 0 });
});

test('edgePanStep brings hidden sheet in and stops when the sheet\'s border reaches the edge', () => {
  const VW = 1000, VH = 600;
  // A 3000 x 2000 sheet with its corner at (-500, -400): hidden on every side.
  const pan = { x: -500, y: -400 };
  const down = m.edgePanStep(pan, { x: 0, y: 900 }, 0.1, 3000, 2000, VW, VH);
  assert.deepStrictEqual(down, { x: -500, y: -490 });                 // the sheet goes up: what was below comes in
  const up = m.edgePanStep(pan, { x: 0, y: -900 }, 0.1, 3000, 2000, VW, VH);
  assert.deepStrictEqual(up, { x: -500, y: -310 });
  // It stops with the sheet's bottom border at the bottom of the plan area...
  const stop = m.edgePanStep({ x: -500, y: VH - 2000 + 10 }, { x: 0, y: 900 }, 0.1, 3000, 2000, VW, VH);
  assert.strictEqual(stop.y, VH - 2000);
  // ...and a sheet whose border is already in does not move at all.
  const still = m.edgePanStep({ x: -500, y: VH - 2000 - 50 }, { x: 0, y: 900 }, 0.1, 3000, 2000, VW, VH);
  assert.strictEqual(still.y, VH - 2000 - 50);
  // The top / left border stops at the edge too.
  assert.strictEqual(m.edgePanStep({ x: -10, y: 0 }, { x: -900, y: 0 }, 0.1, 3000, 2000, VW, VH).x, 0);
  // At Fit nothing is hidden, so a line held at any edge moves nothing.
  for (const fit of [{ x: 150, y: 20 }, { x: 0, y: 0 }]) {
    for (const v of [{ x: 0, y: 900 }, { x: 0, y: -900 }, { x: 900, y: 0 }, { x: -900, y: 0 }]) {
      assert.deepStrictEqual(m.edgePanStep(fit, v, 0.1, 700, 560, VW, VH), fit);
    }
  }
  // No push or no time: no move.
  assert.deepStrictEqual(m.edgePanStep(pan, { x: 0, y: 0 }, 0.1, 3000, 2000, VW, VH), pan);
  assert.deepStrictEqual(m.edgePanStep(pan, { x: 900, y: 900 }, 0, 3000, 2000, VW, VH), pan);
});

test('clampPanToSheet keeps a corner of the sheet on screen and never snaps a sheet back', () => {
  const K = m.PAN_KEEP_VISIBLE_PX;
  // Inside the limits: untouched.
  assert.deepStrictEqual(m.clampPanToSheet({ x: -200, y: -100 }, 3000, 2000, 1000, 600), { x: -200, y: -100 });
  // A flick past them is held with K of the sheet still showing.
  assert.deepStrictEqual(m.clampPanToSheet({ x: -99999, y: 99999 }, 3000, 2000, 1000, 600), { x: K - 3000, y: 600 - K });
  assert.deepStrictEqual(m.clampPanToSheet({ x: 99999, y: -99999 }, 3000, 2000, 1000, 600), { x: 1000 - K, y: K - 2000 });
  // A sheet smaller than K keeps all of itself.
  assert.deepStrictEqual(m.clampPanToSheet({ x: -500, y: 0 }, 50, 40, 1000, 600), { x: 0, y: 0 });
  // Already past a limit (a free drag in Move put it there): it may come back, it may
  // not go further, and it is never yanked to the limit.
  const lo = K - 3000;
  assert.strictEqual(m.clampPanToSheet({ x: lo - 80, y: 0 }, 3000, 2000, 1000, 600, { x: lo - 100, y: 0 }).x, lo - 80);   // coming back
  assert.strictEqual(m.clampPanToSheet({ x: lo - 120, y: 0 }, 3000, 2000, 1000, 600, { x: lo - 100, y: 0 }).x, lo - 100);  // no further
  assert.strictEqual(m.clampPanToSheet({ x: lo + 30, y: 0 }, 3000, 2000, 1000, 600, { x: lo - 100, y: 0 }).x, lo + 30);    // back inside
});

test('wheelPixelDeltas turns lines and pages into pixels', () => {
  assert.deepStrictEqual(m.wheelPixelDeltas({ deltaMode: 0, deltaX: 2, deltaY: -7 }), { dx: 2, dy: -7 });
  assert.deepStrictEqual(m.wheelPixelDeltas({ deltaMode: 1, deltaX: 0, deltaY: 3 }), { dx: 0, dy: 3 * m.WHEEL_LINE_PX });
  assert.deepStrictEqual(m.wheelPixelDeltas({ deltaMode: 2, deltaX: 0, deltaY: -1 }), { dx: 0, dy: -m.WHEEL_PAGE_PX });
  assert.deepStrictEqual(m.wheelPixelDeltas({}), { dx: 0, dy: 0 });
});

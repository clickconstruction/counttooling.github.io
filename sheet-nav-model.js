// sheet-nav-model.js - how the sheet moves under a wheel, a trackpad and a line in
// progress, as a pure model (TRACKPAD-NAV, 2026-11-30).
//
// Until this file the canvas `wheel` handler read one number, deltaY, and always zoomed at
// the pointer. A mouse wheel wants exactly that. A trackpad does not: its two-finger
// scroll arrives as the same event, so a laptop estimator had no way to SLIDE the sheet
// while a line was in progress (zoom was the only gesture, and a zoom-out at the pointer
// can never show what lies past the edge the pointer sits on), and its pinch arrived with
// the sign a wheel does not use, so spreading two fingers zoomed OUT. Field report, wendi,
// 2026-11-30.
//
// Three questions, answered here with no state, no DOM and no App:
//
//   classifyWheel   what one wheel event means: 'zoom' (a mouse wheel: the app's own
//                   direction, kept), 'pinch' (a trackpad pinch, or a scroll with Ctrl /
//                   Cmd held: the direction every other tool uses) or 'pan'.
//   edgePanVelocity how fast the sheet slides when a line in progress is held against an
//   edgePanStep     edge of the plan area, and where that slide stops.
//   clampPanToSheet the pan a scroll or an edge slide may reach: a corner of the sheet
//                   always stays on screen, so a flick cannot lose the plan.
//
// TELLING A TRACKPAD FROM A WHEEL is a heuristic: both raise `wheel`, and no browser says
// which it was. The rule is deliberately conservative, because calling a mouse a trackpad
// costs an estimator the zoom they have always had, while the reverse only keeps today's
// behavior. The Zoom Settings dialog carries the override ('zoom' / 'pan') for the
// hardware the rule reads wrongly: a free-spinning or "smooth scrolling" wheel and a
// Magic Mouse both scroll in trackpad-style pixels, and so read as a trackpad.
//
//   - A delta in lines or pages (deltaMode 1 / 2) is a wheel.
//   - A sideways-only delta always slides the sheet: nothing else it could mean.
//   - OFF macOS, Auto never reads a trackpad: every other scroll is a wheel. Windows and
//     Linux touchpads have no signature this file can trust (a high-resolution wheel sends
//     the same sub-notch pixels, and so did this repo's own synthetic test wheel), so their
//     owners pick Slides in Zoom Settings. Extending Auto there is PUNCHLIST TRACKPAD-WALK.
//   - macOS: a delta on both axes at once is a two-finger scroll.
//   - macOS: `wheelDeltaY` in whole notches (a multiple of 120) is a wheel, unless it is
//     exactly -3 x deltaY on a whole-pixel delta, which is how a precise scroll reports.
//   - macOS: with no `wheelDeltaY` to read at all, a scroll stays a wheel.
//   - macOS: a trackpad scrolls in whole pixels; a notched wheel does not (4.000244...),
//     except on a whole half-line (a multiple of 20), which alone is left a wheel.
//   - Inside one burst (events under WHEEL_BURST_MS apart) the first verdict holds, so a
//     scroll never flips between sliding and zooming halfway through.

const SCROLL_MODES = ['auto', 'zoom', 'pan'];
const SCROLL_MODE_DEFAULT = 'auto';
// Wheel events closer together than this belong to one gesture.
const WHEEL_BURST_MS = 200;
// The pixels a wheel reporting in lines / pages stands for (the wheel-zoom path's own
// multipliers, moved here so the slide and the zoom agree).
const WHEEL_LINE_PX = 24;
const WHEEL_PAGE_PX = 240;
// A pinch step: zoom *= exp(-deltaY * PINCH_ZOOM_GAIN). Browsers report a trackpad pinch
// as a Ctrl-wheel of a few pixels per event; 0.01 is the gain the platform's own page
// zoom uses, so the sheet tracks the fingers.
const PINCH_ZOOM_GAIN = 0.01;
// Edge slide: the band along each edge of the plan area, the top speed at the very edge,
// and how long the pointer must rest in the band before the sheet moves (a pointer on
// its way to the sidebar or the footer crosses the band faster than this).
const EDGE_PAN_ZONE_PX = 48;
const EDGE_PAN_MAX_PX_PER_S = 900;
const EDGE_PAN_DWELL_MS = 250;
// What a scroll or an edge slide always leaves on screen of the sheet.
const PAN_KEEP_VISIBLE_PX = 96;

function normalizeScrollMode(mode) {
  return SCROLL_MODES.indexOf(mode) >= 0 ? mode : SCROLL_MODE_DEFAULT;
}

function isMacLikePlatform(platform) {
  return /mac|iphone|ipad|ipod/i.test(String(platform == null ? '' : platform));
}
// The same, read off a navigator (the newer userAgentData first). One reader, so the
// wheel handler and the Zoom Settings hint cannot disagree about the machine.
function isMacLikeNavigator(nav) {
  const n = nav || {};
  return isMacLikePlatform((n.userAgentData && n.userAgentData.platform) || n.platform);
}

// Does a plain scroll ZOOM in this mode on this machine? 'zoom' always; 'auto' wherever Auto
// cannot read a trackpad (off macOS), since every scroll is a wheel there. The footer button
// and the Z key (SCROLL-KEY, 2026-12-08) show and flip exactly this.
function scrollModeZooms(mode, isMac) {
  const m = normalizeScrollMode(mode);
  return m === 'zoom' || (m === 'auto' && !isMac);
}
// The mode the Z key flips to. From zooming it goes back to the mode this device last slid
// in (`slideMode`: an estimator who chose Slides outright gets Slides back, not Auto), else to
// the sliding mode that fits the machine: Auto on a Mac, where a mouse wheel then still
// zooms, Slides elsewhere. From sliding it goes to 'zoom'.
function toggledScrollMode(mode, isMac, slideMode) {
  if (!scrollModeZooms(mode, isMac)) return 'zoom';
  const back = normalizeScrollMode(slideMode);
  return scrollModeZooms(back, isMac) ? (isMac ? 'auto' : 'pan') : back;
}

// The event's deltas in pixels, whatever unit the device reported.
function wheelPixelDeltas(ev) {
  const unit = ev.deltaMode === 1 ? WHEEL_LINE_PX : ev.deltaMode === 2 ? WHEEL_PAGE_PX : 1;
  return { dx: (Number(ev.deltaX) || 0) * unit, dy: (Number(ev.deltaY) || 0) * unit };
}

// Whole wheel notches: line / page units, or a wheelDeltaY that is a multiple of 120 and
// is not the macOS precise-scroll signature (wheelDeltaY === -3 * a whole-pixel deltaY).
function wheelIsNotched(ev) {
  if (ev.deltaMode === 1 || ev.deltaMode === 2) return true;
  const wd = ev.wheelDeltaY;
  const dy = Number(ev.deltaY) || 0;
  if (typeof wd !== 'number' || !isFinite(wd) || wd === 0) return false;
  if (Math.abs(wd) % 120 !== 0) return false;
  return !(Number.isInteger(dy) && wd === -3 * dy);
}

// 'mouse' or 'trackpad' for one plain (no Ctrl / Cmd) wheel event. See the header.
function wheelDeviceOf(ev, isMac) {
  const dx = Number(ev.deltaX) || 0, dy = Number(ev.deltaY) || 0;
  if (ev.deltaMode === 1 || ev.deltaMode === 2) return 'mouse';
  if (!isMac) return 'mouse';                                    // no signature to trust off macOS
  if (dx !== 0 && dy !== 0) return 'trackpad';
  if (wheelIsNotched(ev)) return 'mouse';
  const wd = ev.wheelDeltaY;
  if (typeof wd !== 'number' || !isFinite(wd)) return 'mouse';   // nothing to read it by: today's behavior
  // A wheel's lines arrive as 40 px each in tenths of a line, so its deltas are fractional
  // (4.000244...) except on whole half-lines, the multiples of 20. Those could be either
  // device, so alone they stay a wheel; inside a burst the caller's verdict holds.
  return Number.isInteger(dy) && dy % 20 !== 0 ? 'trackpad' : 'mouse';
}

// What one wheel event means.
//   ev    { deltaMode, deltaX, deltaY, wheelDeltaY, ctrlKey, metaKey, shiftKey }
//   opts  { mode: 'auto' | 'zoom' | 'pan', isMac, prev: { device, ts } | null, now }
// Returns { intent: 'zoom' | 'pinch' | 'pan', dx, dy, burst } with dx / dy in pixels.
// `burst` is what the caller hands back as `prev` with the next event: the device this
// scroll was read as and when, or the same `prev` untouched for an event that says
// nothing about the device (a pinch, a sideways-only delta).
function classifyWheel(ev, opts) {
  const o = opts || {};
  const mode = normalizeScrollMode(o.mode);
  const px = wheelPixelDeltas(ev);
  const kept = o.prev || null;
  const out = (intent, burst, dx, dy) => ({ intent, dx: dx == null ? px.dx : dx, dy: dy == null ? px.dy : dy, burst });
  // Ctrl / Cmd held, or a trackpad pinch (which browsers report as a Ctrl-wheel): zoom.
  // A notched wheel keeps the app's own wheel direction, so Ctrl changes nothing for a
  // mouse; anything else zooms the way a pinch does.
  if (ev.ctrlKey || ev.metaKey) return out(wheelIsNotched(ev) ? 'zoom' : 'pinch', kept);
  // Sideways only: slide. (Shift + wheel arrives this way on most platforms.)
  if (px.dy === 0 && px.dx !== 0) return out('pan', kept);
  const live = kept && typeof o.now === 'number' && typeof kept.ts === 'number' && (o.now - kept.ts) < WHEEL_BURST_MS ? kept : null;
  const hard = ev.deltaMode === 1 || ev.deltaMode === 2;   // line / page units settle it, mid-burst too
  const device = hard ? 'mouse' : (live && live.device) ? live.device : wheelDeviceOf(ev, !!o.isMac);
  const burst = { device, ts: typeof o.now === 'number' ? o.now : 0 };
  if (mode === 'zoom') return out('zoom', burst);
  if (mode === 'pan' || device === 'trackpad') {
    // Shift + a vertical wheel, where the browser has not already turned it sideways.
    if (ev.shiftKey && px.dx === 0) return out('pan', burst, px.dy, 0);
    return out('pan', burst);
  }
  return out('zoom', burst);
}

// One axis of the edge slide: `pos` is the pointer's offset along the axis inside a plan
// area `size` long. Negative pushes toward the start edge (left / top), positive toward
// the end edge. The speed eases in with the square of how deep into the band it is.
function edgePanAxis(pos, size) {
  if (!(size > EDGE_PAN_ZONE_PX * 2)) return 0;   // too small an area to have a middle
  if (pos < 0 || pos > size) return 0;            // the pointer is off the plan area
  if (pos < EDGE_PAN_ZONE_PX) { const t = (EDGE_PAN_ZONE_PX - pos) / EDGE_PAN_ZONE_PX; return -EDGE_PAN_MAX_PX_PER_S * t * t; }
  if (pos > size - EDGE_PAN_ZONE_PX) { const t = (pos - (size - EDGE_PAN_ZONE_PX)) / EDGE_PAN_ZONE_PX; return EDGE_PAN_MAX_PX_PER_S * t * t; }
  return 0;
}

// The pointer's push, in px / s, for a pointer at (x, y) inside a plan area w x h. A push
// toward the right edge is +x: the caller slides the SHEET the other way (pan -= push * dt),
// which is what brings the plan beyond that edge into view.
function edgePanVelocity(x, y, w, h) {
  return { x: edgePanAxis(x, w), y: edgePanAxis(y, h) };
}

// One frame of the edge slide: the pan after `dt` seconds of push `vel` (edgePanVelocity).
// The slide only ever brings HIDDEN sheet into view: toward an edge it runs until the
// sheet's own border on that side reaches the edge of the plan area, and a sheet whose
// border is already in does not move. At Fit, where nothing is hidden, a line held at an
// edge moves nothing.
function edgePanStep(pan, vel, dt, sheetW, sheetH, viewW, viewH) {
  const axis = (cur, v, sheet, view) => {
    if (!v || !(dt > 0)) return cur;
    const next = cur - v * dt;
    if (v > 0) return Math.max(next, Math.min(cur, view - sheet));
    return Math.min(next, Math.max(cur, 0));
  };
  return { x: axis(pan.x, vel.x, sheetW, viewW), y: axis(pan.y, vel.y, sheetH, viewH) };
}

// Hold a pan so the sheet (sheetW x sheetH on screen, its corner at pan) keeps at least
// PAN_KEEP_VISIBLE_PX inside a viewW x viewH plan area on both axes. `from` is the pan the
// step started at: a sheet that is ALREADY past a limit (a drag in Move has none) is never
// snapped back, it just cannot go further out, and moves freely toward the plan area.
function clampPanToSheet(pan, sheetW, sheetH, viewW, viewH, from) {
  const keepX = Math.min(PAN_KEEP_VISIBLE_PX, sheetW, viewW);
  const keepY = Math.min(PAN_KEEP_VISIBLE_PX, sheetH, viewH);
  const hold = (next, lo, hi, cur) => {
    if (typeof cur !== 'number') return Math.max(lo, Math.min(hi, next));
    if (next < lo) return Math.max(next, Math.min(cur, lo));
    if (next > hi) return Math.min(next, Math.max(cur, hi));
    return next;
  };
  return {
    x: hold(pan.x, keepX - sheetW, viewW - keepX, from ? from.x : undefined),
    y: hold(pan.y, keepY - sheetH, viewH - keepY, from ? from.y : undefined),
  };
}

const SHEET_NAV_MODEL_API = {
  SCROLL_MODES, SCROLL_MODE_DEFAULT, WHEEL_BURST_MS, WHEEL_LINE_PX, WHEEL_PAGE_PX, PINCH_ZOOM_GAIN,
  EDGE_PAN_ZONE_PX, EDGE_PAN_MAX_PX_PER_S, EDGE_PAN_DWELL_MS, PAN_KEEP_VISIBLE_PX,
  normalizeScrollMode, scrollModeZooms, toggledScrollMode, isMacLikePlatform, isMacLikeNavigator, wheelPixelDeltas, wheelIsNotched, wheelDeviceOf, classifyWheel,
  edgePanVelocity, edgePanStep, clampPanToSheet,
};
if (typeof window !== 'undefined') window.SheetNavModel = SHEET_NAV_MODEL_API;
// Node test harness only: in a classic browser <script> `module` is undefined.
if (typeof module !== 'undefined' && module.exports) module.exports = SHEET_NAV_MODEL_API;

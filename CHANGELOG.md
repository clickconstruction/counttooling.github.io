# ClickCount — Implementation History

This file is the home for historical/implementation detail that used to live
inline in [AGENTS.md](AGENTS.md). For *current* behavior, read
[AGENTS.md](AGENTS.md) (conventions) and [ARCHITECTURE.md](ARCHITECTURE.md)
(feature catalog + code map). The base spec is [RECONSTITUTE.md](RECONSTITUTE.md).

The bulk below is the "Sync hardening" work — a series of PRs that made cloud
auto-save / manual-save / Turn In / checkout robust against flaky networks,
wedged `supabase-js` clients, clock skew, and multi-tab/multi-user hazards. PRs
are listed in numeric order (note: there is no separate PR 4 — the "Checkout
expired recovery UX" work occupies that slot).

---

## feat(nav): Z flips a scroll between zooming and sliding the sheet (SCROLL-KEY, 2026-12-08)

The estimator behind TRACKPAD-NAV, a week in: sliding with two fingers is right for carrying
a line across the sheet, but two fingers also zoomed a long way faster than a pinch does, and
the estimator wants that back on demand. "Please add a hot key to toggle between using two fingers to
zoom and to move."

- **Z** (a free letter; Ctrl / Cmd+Z stays undo) and a button in the footer beside Fit,
  `#scrollModeBtn`, flip what a scroll over the sheet does. It is the Zoom Settings choice,
  not a second setting: both write `zoomSettings.scrollMode` through one new writer,
  `App.saveZoomPrefs(patch)`, which merges, so the dialog's Done can no longer drop a field
  the key wrote, or the reverse.
- **Which modes.** sheet-nav-model.js `toggledScrollMode`: from sliding, to Zooms; from
  zooming, back to the mode the device last slid in (`zoomSettings.slideMode`), else Auto on a
  Mac, where a mouse wheel then zooms in both positions, and Slides elsewhere. Off macOS Auto
  already zooms, so the first press is the one that slides, a mouse wheel included.
- **Showing it.** The button's icon says what a scroll does: a magnifier while it zooms, four
  arrows while it slides. The button lights (`aria-pressed`, the accent fill the layers peek
  wears) while Z has switched the scroll away from the machine's default, zooming on a Mac and
  sliding elsewhere, so Z lights it and Z again puts it out, and it is never lit all day for
  someone at their default. Each flip also toasts what a scroll does now and that Z switches
  back, since a stray Z is one missed Ctrl away from an undo.
- **Edges.** Inert while the Zoom Settings dialog is open (its own choice is the control and
  its Done would overwrite a flip). Hidden on a phone. A pinch zooms in every position.

Tests: sheet-nav-model.test.js (two more, 15), trackpad-nav.spec.js (five more). Like the rest
of TRACKPAD-NAV, the scroll events are synthetic; the hardware walk is still PUNCHLIST
`TRACKPAD-WALK`.

---

## ci: the runner image is pinned to ubuntu-24.04 (2026-12-02)

Main's CI had been red since 2026-11-26 (#339's merge): all four e2e shards
failed at `npx playwright install --with-deps chromium` with "Playwright does not support
chromium on ubuntu26.04-x64". Nothing in the repo had changed. `runs-on: ubuntu-latest` had
moved from ubuntu-24.04 (the last green run, 2026-10-15) to ubuntu-26.04, and the locked
Playwright (1.58.2) has no Chromium build for it. The `check` job needs no browser and stayed
green, so the end-to-end suite did not run on #339 or on #340.

- `.github/workflows/ci.yml` (`check` and `e2e`) and `.github/workflows/regen-baselines.yml` say
  `runs-on: ubuntu-24.04`. Pinned, not bumped: a newer Playwright brings a newer Chromium, which
  moves render-pixels.spec.js's committed `*-chromium-linux.png` baselines; that is its own
  change, with the baselines regenerated on the new image in the same PR. The comment in ci.yml
  says so, and AGENTS.md's CI paragraph names the pin.

## fix(zoom): a deep zoom is sharp to the edges of the view, and first under the pointer (ZOOM-EDGES, 2026-12-02)

Reported by an estimator on a trackpad: "the change when the cursor is in the center of the
screen is noticable, but not towards the edges of the screen." The change is DEEP-ZOOM's. The
zoom itself was right at every position (the wheel handler holds the point under the pointer);
what lagged was the sharpening after it. Past the canvas budget the full-page base is soft and
pdf-tile-cache.js lays sharp 512 px cells over the view. Measured on the restaurant sheet at
about 3000%, Retina density: the centre was sharp 0.7 s after the zoom, a pointer at a corner
waited 1.6 to 2.9 s, and on a 1728 x 1117 window without `navigator.deviceMemory` (Safari,
Firefox) one corner never stayed sharp while the grid rastered 13 cells every 3 s for good.
The table is in journeys/plans/DEEP-ZOOM.md, "Follow-up: ZOOM-EDGES".

- **The cells fill outward from the pointer.** `ensureTileCoverage` ordered its missing cells by
  distance from the view's centre. It now starts at the pointer (`ctx.getFocusPoint`, app.js's
  `state.mousePos`, sheet points, which a wheel or pinch zoom leaves under the pointer), measured
  to each cell's nearest point so the cell under it is first; a pointer off the view is the
  centre, as before.
- **A landed cell asks for the next at once.** It went back through `scheduleCropTile`'s 200 ms
  settle, so twelve cells took 2.5 s on a sheet that rasters a cell in 20 ms. Still one raster in
  flight at a time, and a commit tile's pending chain still owns the canvas.
- **A cell on screen is never evicted.** `evictTileGridToBudget` dropped the cell farthest from
  the centre whenever the grid passed its budget (12 Mpx, or 32 Mpx at 8 GB), even when one
  screen of cells was the whole grid: the corner was evicted, wanted again, rastered again. The
  budget now bounds only what is kept off screen.
- **The commit's sharp window is kept.** A cold zoom commit rasters the visible window first and
  shows it over the stretched old base; when the new base painted, the tile was retired, which is
  right for a sharp base and wrong for a clamped one, where the whole view went soft and then
  sharpened from the middle. `rebaseCropTile` (called at renderPdf's two paint sites in place of
  the clear) re-authors the tile's box in the new base's container units when that base is soft,
  and `ensureTileCoverage` fills the grid behind it and composites only when the grid can replace
  all of it, or the view has moved off the tile. A sharp base still retires the tile
  (commit-tile.spec.js, unchanged).

After, same measurement: sharp everywhere about 0.3 s after the zoom on every window tried
(1512 x 982 to 2560 x 1300), the pointer's corner with the centre, and no raster once the view
is whole. `App.__tileGridStats()` gained `rasters`, `keys` and `budgetPx`. New
[zoom-edges.spec.js](zoom-edges.spec.js) (both tests fail on the code before this change); the
tile, zoom, loupe, pyramid and deep-zoom specs are green. render-pixels.spec.js's
`live-overlay-chromium-darwin.png` is one pixel off on this machine with or without the change
(the local macOS baseline; CI reads the linux one).

Not measured: the estimator's own machine. PUNCHLIST DEEP-ZOOM-CONFIRM already asks for her Save
Status export, whose `display` block says which window and density she is on.

## docs: the hand-kept lists caught up to main at 8d89619 (2026-12-02)

A read of the docs against the two PRs since the pass at ec29abc. #278 (the blank-sheet tour's
Move card in plain words, 2026-09-28) carried its own entry and its guide word. #339
(2026-11-26) changed the `manage-user` Edge Function and wrote nothing down:

- **`manage-user` gained `set_flags`, and `roster` sends two more flags.** `set_flags
  { ct_user_id, is_admin?, is_overseer?, is_lead? }` changes only the flags it is given and
  refuses (409) to switch off the last admin; `roster` now sends `is_overseer` and `is_lead`
  beside `is_admin` and `is_digital_twin`, so PipeTooling's People screens can show who holds
  which role and its person desk can set them. Behind the bridge secret like every verb there.
  Per the commit, nothing changes until the function is deployed, and PipeTooling's proxy does
  not forward `set_flags` yet. AGENTS.md's Edge Function list says so.
- **ARCHITECTURE.md's pdf-tile-cache.js row** still said the crop tile and the tile grid "stay in
  app.js for stage 2" and counted a 13-entry ctx; stage 2 moved both in long ago. Rewritten with
  the ZOOM-EDGES change above.

---

## feat(nav): the sheet works without a mouse wheel: slide, pinch, the edge slide, and M keeps the line (TRACKPAD-NAV, 2026-11-30)

A field report from an estimator on a laptop (wendi, with a screen recording): to carry a gas
line past the bottom of the screen she zoomed out with the pointer on the line's end, and
nothing below came into view; she had learned to carry the pointer to the top of the screen and
zoom out there. "Controls when not using a mouse are counterintuitive, slightly inverted."

**The root.** The canvas `wheel` handler read one number, `deltaY`, and always zoomed about the
pointer. That is right for a mouse wheel and wrong for a trackpad, which raises the same event
for three different gestures:

- its two-finger scroll zoomed, so there was no way to slide the sheet at all without Move or a
  middle button, and a zoom about the pointer can never reveal what lies past the edge the
  pointer is resting on (measured at 400%: three notches out with the pointer on the bottom
  edge showed 1 pt more sheet below and 58 above; with it on the top edge, 58 below);
- a sideways scroll did nothing;
- its pinch arrives as a Ctrl-wheel whose sign is the opposite of the app's wheel, so spreading
  two fingers zoomed OUT, at a hundredth of the speed.

And the two keyboard ways around it both cost the line: M dropped the draft in flight, and L
reopened the line type picker whenever the project had more than one type.

**What changed.**

1. **A wheel event is read by intent.** The new pure module sheet-nav-model.js `classifyWheel`
   answers `zoom` (a mouse wheel: the same step and direction as before, to the pixel), `pinch`
   (zoom the way the fingers move, about the pointer) or `pan` (slide the sheet). Which device
   it was is a heuristic, since no browser says, and Auto only makes the call ON macOS: there
   line or page units and whole `wheelDeltaY` notches are a wheel; a delta on both axes, or
   the precise-scroll signature, is a trackpad; one burst keeps its first verdict. Off macOS
   Auto always zooms (a sideways-only scroll still slides): a Windows touchpad, a
   high-resolution wheel and this repo's own synthetic test wheel (zoom-edges.spec.js,
   `deltaY: 200`) send the same sub-notch pixels, and a first cut that read those as a touchpad
   slid the sheet under that spec. A Windows touchpad's owner picks Slides. It is conservative
   on purpose: with nothing to read the device by, a scroll stays a zoom. Safari's gesture events are handled (it sends no
   Ctrl-wheel, and unhandled it zoomed the whole page). `deltaMode` is now read before the
   deltas, which makes Firefox report a wheel in lines rather than its pixel estimate.
2. **Zoom Settings** gained the device's override, Scrolling over the sheet: Auto / Zooms /
   Slides, and a switch for the edge slide. Both ride `zoomSettings` beside the wheel speed.
   The first time Auto slides the sheet it says so once, with where to change it: a
   free-spinning or "smooth scrolling" wheel and a Magic Mouse scroll in trackpad-style pixels
   and will be read as a trackpad.
3. **The edge slide.** While a band follows the pointer (a line, a run, a duct trace, a chain,
   a measure, a rectangle's first corner), resting a mouse or trackpad pointer in the 48 px
   band along an edge of the plan area for a quarter second slides the hidden sheet in, faster
   nearer the edge, until the sheet's own border arrives. Nothing moves at Fit, under a
   dialog, or for a finger (the loupe is its tool).
4. **L arms the last line type.** With a type still selected and the Line tool down, L (and
   the Line button) arm it with no dialog, as P has since T2-12. Pressed with the tool armed
   it opens the picker, so another type is one more press.
5. **M and the Move button keep the line in progress.** `resetToMove({ park: true })`: a
   polyline or duct draft is left as it is (P / U resume it; Enter and Esc act on it from
   Move; the duct trace, which used to outlive its tool unseen, is drawn in Move), and a Line
   tool's first point is parked as `state.parkedLineStart`, a ring on the sheet, which L, the
   type's quick key or its sidebar row pick back up. The status bar says what is waiting and
   the key for it. A parked start lives only in Move and is never saved. This reverses the
   MAP-RESETS note that M "drops the drafts in flight"; M still clears every rectangle corner
   and settles a pending note, and Esc is still how a draft is dropped.

**Not changed.** The mouse wheel's direction and step, the touch pinch and one-finger pan, the
drag pan in Move (still free: the new pan limit only holds a scroll and the edge slide).

**Tests.** sheet-nav-model.test.js (13), status-hint-model.test.js (the Move hints),
trackpad-nav.spec.js (19; its page is told it is a Mac, since the suite's browser reports
Windows, and one group runs as Windows). The suite's synthetic wheel events classify as a
mouse wheel on both platforms, so the zoom specs did not move; drop-peek.spec.js re-reads its
joint after its wheel.

**Not yet verified on hardware.** Every wheel, pinch and gesture test here replays synthetic
events in Chromium. The device rule has not met a real trackpad, a notched mouse, a
smooth-scrolling mouse, Firefox or Safari, and Auto does nothing for a Windows touchpad
until someone records what one sends: PUNCHLIST `TRACKPAD-WALK`.

---

## docs: the hand-kept lists caught up to main at ec29abc (2026-10-14)

A read of AGENTS.md, ARCHITECTURE.md, RECONSTITUTE.md, SUPABASE_SETUP.md, FEATURES.md,
FEATURE-CATALOG.md, PUNCHLIST.md, the guides and the DEEP-ZOOM plan against the code after the
three PRs since the pass at 655a023 (#335 the DEEP-ZOOM row and plan, #336 the feature, #337 its
live check). The feature wrote its CHANGELOG entry, its ARCHITECTURE rows and catalog bullet and
AGENTS.md's `maxZoom` field; what drifted was around them.

- **RECONSTITUTE.md.** The coordinate contract said `toCanvas` multiplies by `state.zoom *
  devicePixelRatio`; it has been the render zoom and the effective density since the rung blits,
  and DEEP-ZOOM gave it a third term, the overlay window's origin. Both bullets say so, and the
  rendering pipeline names the second overlay target.
- **ARCHITECTURE.md.** The zoom.spec row described one of its three tests and none of the
  DEEP-ZOOM change (the slider's max is the device's ceiling, not a literal 1200); the two zoom
  feature rows ran their DEEP-ZOOM sentence onto the previous one with no period; the Deep zoom
  catalog bullet said nothing of Zoom Settings or the rail's three new ticks; the grep table had
  no row for the overlay window or the ceiling; the registry's publish-only examples gain
  `getDeviceZoomCeiling`.
- **FEATURES.md and FEATURE-CATALOG.md.** A line and an entry for deep zoom (the feature wrote
  neither).
- **PUNCHLIST.md.** The DEEP-ZOOM row was closed on ship, but the plan's Decisions still read
  "Assumed, Will to confirm" for the two ceilings and its Tests still owe one run on Wendi's
  machine: row DEEP-ZOOM-CONFIRM, a ⚑ call, points at both. The plan's intro said "Nothing is
  built" above its own Built section; fixed, and Decisions names the row.
- features/zoom.js's header names the third publish-only dep it reads; sw.js restamped.
- Not touched: SUPABASE_SETUP.md (nothing under supabase/ changed), the guides (none names a
  zoom ceiling), JOURNEY-MAP.md, the deck, DECOMPOSITION_MAP.md (a dated reading at 65f712f; its
  line that `renderAnnotationsInner` is untouched and untested predates the `paintOverlay` split
  and deep-zoom.spec.js, and the next `build:projectmap` reading supersedes it). Pre-existing,
  not from these PRs: aim-loupe-desktop, aim-loupe-phase2, measure-loupe and zoom-canvas-cap
  have no ARCHITECTURE Files row.

## feat(zoom): zoom past 1200% with a sharp overlay window (DEEP-ZOOM, 2026-10-14)

Wendi wanted to zoom in past 1200%, and at depth her marks blurred while the sheet stayed crisp.
The plan (journeys/plans/DEEP-ZOOM.md, measured on main the same day) in three parts:

- **The overlay window** (part 1). Past the canvas budget `#annCanvas` is sized to the clamped
  `#pdfCanvas` buffer, so at 3000% the marks drew at a fifth of the screen's density. A third
  canvas, `#annWindowCanvas`, is now the visible area at full density: `renderAnnotationsInner`
  is split into the sizing and `paintOverlay(ctx, width, height, page)`, and
  `renderAnnotationWindow` runs that same body with `currentRenderZoom`, `currentEffDpr` and a
  new `overlayOffset` rebound around the call (restored in a finally), boxed by the crop tile's
  math in container units with the k factor, so a mid-gesture paint and a tile-first commit are
  screen-sharp too. Painted with every overlay paint (the window first, so the page pass leaves
  the overlays' DOM anchors in page units), re-cut at the four pan-end sites beside
  `scheduleCropTile` and at a cold zoom commit before its tile rasters; hidden while the page
  overlay is not meaningfully soft (the crop tile's 1.15 deficit) and when one screen of pixels
  would exceed the render budget. The page pass is byte-identical (render-pixels holds).
  Found on the first 3000% screenshot: the window is transparent, and under it the page overlay
  drew every mark fat and soft (raw buffer widths at a fifth of the density), haloing the crisp
  marks; so the page pass ends by clearing the window's box out of itself, under the window only
  the window shows, the soft overlay stands only in the strips a pan reveals, and a pan end or a
  cold commit repaints the whole overlay (`recutOverlayWindow`). The aim loupe samples the crop
  canvas and the window where they stand, so a tablet keeps sharp marks under the loupe at depth.
- **The ceiling** (part 2). `getMaxZoom()` is the project's own ceiling under
  `deviceZoomCeiling()`: 1200% where the canvas probe found under 32 Mpx (iOS Safari) or Chromium
  reports under 4 GB, else 5000%, then Firefox's layout wall as 16e6 over the sheet's longest
  side. The save blob and the project payload carry `getProjectMaxZoom()`, never the device's.
  Zoom Settings' slider runs to the device's ceiling, shows the project's own held to it with a
  hint where the device holds it, and writes only when moved. The rail gains 2000, 3000 and 5000.
- **The backdrop budget** (part 3). Past 4× `effectiveDpr` holds the full-page buffer to 24 Mpx,
  about half the peak memory at depth, since the tiles and the window carry the screen.
- app.js (`// SECTION: Deep-zoom overlay window`), app/index.html, styles.css, features/zoom.js,
  features/zoom-rail.js, deep-zoom.spec.js (new), zoom.spec.js (the slider's max is the device's
  ceiling), the ARCHITECTURE rows and catalog bullet, AGENTS.md's `maxZoom` field, the plan file's
  Built section, the PUNCHLIST row closed, sw.js, the TOC and the file map restamped.
- **Live check** (2026-10-14, after the Pages build of e7f80508): on counttooling.com, the
  restaurant sheet with two counters and two runs seeded, zoom set to 3000% on a 2× display: the
  device ceiling read 50, the overlay window cut at 804 × 641 CSS px with a 1608 × 1283 buffer
  (k = 1), the page overlay at 0.166 density with its box cleared under the window, the full-page
  buffer at 23,994,600 px, the tiles live, the ratchet at 0.5, a probe on the seeded run in the
  window its colour and clear one CSS px above it. Before the merge the same sheet at the old
  1200% ceiling drew the icons soft and the runs three pixels fat beside crisp plan text.

## docs: the hand-kept lists caught up to main at 655a023 (2026-10-13)

A read of AGENTS.md, ARCHITECTURE.md, RECONSTITUTE.md, SUPABASE_SETUP.md, FEATURES.md,
FEATURE-CATALOG.md, the Overseer guide and the BOARD-QUIET plan against the code after the seven
PRs since the pass at 5362f42 earlier today (#327 the measuring guide, #328 the BOARD-QUIET row,
#329 PEOPLE-TWINS, #330 REVIEW-BAR, #331 DROP-CARD-BUTTONS, #332 CLOUD-OFF-ICON, #333
STAMP-PICKUP). Each kept its CHANGELOG entry, its ARCHITECTURE rows and, for the board, the
guide; what drifted was the lists beside them, the product copy, and the lines LEAD-ROLE
(2026-10-02) had already left behind in the rows these PRs touched.

- **AGENTS.md.** The in-memory state list gains the ghost in hand (`state.placingGhost`,
  `placingGhostLast`, `placingGhostFromStamp`), since STAMP-PICKUP made it a cross-file contract
  that app.js's undo reads.
- **ARCHITECTURE.md.** The ghost.spec row said the ghost survives its own stamp for the next drop
  and listed neither the STAMP-PICKUP test nor the drag test; the bid-board row named overseers
  and admins where the sidebar button and the server have included leads since LEAD-ROLE, and
  its spec list lacked this week's three board tests; the review-flow row gave
  `setProjectReviewStatus` two arguments and a reviewer set without leads. The feature catalog
  ("Features Beyond Spec") had no bullet for the Ghost / Stamp tool (2026-08-20) or for the All
  Bids board and the review handoff (2026-08-28); both written.
- **FEATURES.md and FEATURE-CATALOG.md.** A line and an entry for the All Bids board with the
  review handoff (none of the four board PRs wrote one); a line and an entry for Ghost / Stamp,
  which had none since it shipped; and the catalog's Lead role entry, which FEATURES.md had and
  the catalog did not.
- **SUPABASE_SETUP.md.** The handoff bullet still had the overseer clicking Mark reviewed on the
  card.
- **The Overseer guide.** "Only an overseer or admin can mark it reviewed" and the admins aside
  under Granting the role, both from before leads; rebuilt. The board screenshot showed the old
  badges (the CLOUD-OFF-ICON entry said so): the generator's callout box still pointed at the
  removed `.bid-card-badge-warn`, now `.bid-card-cloud-off`, and `overseer-all-bids.png` is
  rebuilt from it (the overlay now right-aligns a callout label whose box sits at the frame's
  right edge, where "Cloud status" was clipped).
- **BOARD-QUIET.** The plan's Shipped list lacked CLOUD-OFF-ICON and its closing line still named
  the Fully cloud badge as a redundancy to remove; the PUNCHLIST row names the fourth step.
- Code comments the rows copy: features/review-flow.js's and features/bid-board.js's headers
  (leads), ghost.spec.js's old stamp test (the pure stamp leaves the ghost in its list). sw.js
  restamped for the two shell files.
- Not touched: RECONSTITUTE.md (no shape changed; a ghost in hand is state, not a payload),
  JOURNEY-MAP.md, the deck, the courses.

## feat(ghost): Stamp hands the ghost back to the cursor (STAMP-PICKUP, 2026-10-13)

Wendi: "i want the text and box to go away after using a ghost stamp." The box and the word
Typical are the ghost itself, which survived its own stamp by design so it could be dragged
to the next location and stamped again; clearing it meant right-click, Delete ghost, after
every stamp. The same next-stamp is served better by carrying the ghost than by leaving it.

- **Stamp** now lands the marks and hands the ghost back to the cursor, grabbed where the menu
  was opened, exactly as it rides between capture and the first drop. Nothing stays over the
  marks just stamped. The next click drops it on the next spot; Esc lets it go ("Ghost
  dropped. The stamped marks stay."); any other tool orphans it as before.
- **Undo** of a stamp takes the marks back and puts the ghost back on the sheet, so the copy in
  hand is dropped rather than doubled (`state.placingGhostFromStamp`, read by app.js's undo and
  redo through `dropGhostPickedUpByStamp`); a ghost in hand from a capture is untouched by an
  unrelated undo, since no step holds it. On touch nothing moves until the next tap, which is
  how placement already works there.
- features/ghost.js (the stamp branch, the grab point from the menu, Esc, the purge), app.js
  (the state field, clearToolStarts, undo/redo), ghost.spec.js (the new test: stamp, in hand
  with the grab point, the next drop, stamp again, Esc, undo and redo, a captured ghost's undo),
  the ARCHITECTURE row, sw.js and the TOC restamped.

## style(bid-board): the cloud says nothing unless it is missing (CLOUD-OFF-ICON, 2026-10-13)

Will, on the quieter cards: "when something is fully cloud I would like to see nothing; when
canvas only, a cloud with a line through it up in the corner, the note on hover; and the
estimator aligned right."

- The green ✓ Fully cloud badge is gone; the normal case is silent. A bid without its PDF in
  the cloud wears a crossed-out cloud (an inline stroke SVG, the accent yellow at 90%) in the
  card's top-right corner, over the title if the title runs that far, on a halo of the card's
  own background. Hover it (or focus the card) and a small note drops under it: "Canvas only.
  The markups are in the cloud, but the plan PDF was never uploaded and still lives on the
  estimator's device." The same note is its `aria-label`.
- The estimator's name sits right-aligned under the title.
- features/bid-board.js, styles.css (the badge rule out, the icon and its tooltip in; the card
  is `position: relative` for the corner), bid-board.spec.js (no cloud badges; one crossed-out
  cloud on the card without a PDF, labelled; none on the first), the Overseer guide's card
  bullet (rebuilt), the ARCHITECTURE row, sw.js restamped. The guide's board screenshot still
  shows the old badges until `npm run build:screenshots` is run.

## feat(bid-board): the cards carry no decision (DROP-CARD-BUTTONS, 2026-10-13)

Will's call on the before/after boards of the "All Bids, quieter" canvas: now that the review
bar in the opened bid carries Mark reviewed and Request changes…, the per-card copies go. A
reviewer who has not opened a bid cannot say what should change in it, and a Mark reviewed on
the card invited ticking off what was never looked at. A ready card drops from about 236px to
about 150px, so a lane of forty fits two screens instead of six, and a card is one control
again (no buttons inside a button, no stop-propagation).

- features/bid-board.js: the two rows and their handlers go from `bidCardHtml` and the render;
  the card click is the way to the decision. styles.css loses their rules. The board no longer
  calls `App.setProjectReviewStatus`; features/review-flow.js's header says so.
- bid-board.spec.js: the review-handoff test now pins that no card carries a button; the
  review-bar test already covers both decisions and Next ready. The Overseer guide's handoff
  section (rebuilt), the ARCHITECTURE rows for bid-board and review-flow, the plan file and the
  BOARD-QUIET row, sw.js restamped.

## feat(review): the review bar in the bid, and the Ready lane oldest waiting first (REVIEW-BAR, 2026-10-13)

BOARD-QUIET step 1, Will's two calls of 2026-10-13: the Ready lane sorts oldest waiting first,
and the decision moves to where the evidence is. A reviewer judged a bid from a card she had
not opened; now the board is for triage and the bid carries its own decision.

- **The bar.** While a bid that is ready for review is open by someone who can oversee it
  (admin, overseer, lead), a slim bar sits under the header in the app's flex column, so the
  sheet gives up its height rather than being covered: "Reviewing · waiting 11 days ·
  twin-estimator-1 · 70 counts", then Request changes… (the confirm dialog's one-line note, the
  server still refusing a blank one), one filled Mark reviewed, and Next ready, which opens the
  next bid in the board's lane. After a decision the bar says what happened and how many are
  left ("Reviewed ✓ · 40 more ready"), and Next ready walks on, so a morning of reviews is one
  loop instead of forty trips to the board. It hides when the open project is no longer the one
  it was shown for.
- **How it knows.** features/load-project.js ends a cloud load by calling
  `App.onCloudProjectRowLoaded(proj)` with the RPC row, which carries `review_status`; the
  board hands its Ready lane as rendered to `App.setReviewQueue` on every render, so Next
  ready walks the lane the reviewer sees, filters included. A decision writes the status onto
  the row the board holds, so its lane agrees without a refetch.
- **Oldest waiting first.** The lane sorts on `review_requested_at`, a row without a stamp
  last; the lane title says so in a dim hint.
- The board's per-card Mark reviewed and Request changes… stay beside the bar for a bid the
  reviewer does not need to open; whether they go is still Will's call (BOARD-QUIET).
- features/review-flow.js (the bar), features/bid-board.js (the sort, the queue),
  features/load-project.js (the hook), app.js (`updateUI` calls `App.refreshReviewBar`),
  app/index.html, styles.css, the Overseer guide's handoff section (rebuilt), sw.js restamped.
  bid-board.spec.js gains the review-bar test (the bar on the oldest ready card, Mark reviewed,
  Next ready walking to the twin's bid, Request changes through the dialog, the board agreeing,
  the bar gone with the project, no bar for a reviewed bid or a non-reviewer) and pins the
  lane's order.

## feat(bid-board): People · Twins · All, and an intro that says what the board does (PEOPLE-TWINS, 2026-10-13)

Wendi, a lead, opened All Bids on 41 cards, every one a digital twin's backtest, each wearing a
gold Ready badge and two gold buttons. The twins' bids are the fleet's work, not an estimator's,
and they outnumber the human bids many to one, so no restyling of the cards could quiet her
board. This is the first step of the "All Bids, quieter" mockups (the canvas of 2026-10-13); the
quiet list and the review bar in the bid are the follow-up, BOARD-QUIET in the punch list.

- **The switch.** A People · Twins · All `.radio-seg` beside the search (`#bidBoardKind`). The
  board opens on People for everyone but an admin, who opens on All, the view they had. A twin
  is told by the owner's email against the pattern twin-login enforces
  (`twin-estimator-N@twins.counttooling.local`, `TWIN_OWNER_RE`): the RPC carries no twin flag,
  and a twin account outside the pattern cannot sign in, so the pattern is the fleet. Under
  People a line under the list says how many twin bids are off, with a "show twins" link; the
  estimator filter lists only the owners the segment shows and keeps its pick when it survives
  the flip; the switch hides itself for a company with no twin bids. The choice is per open,
  not stored: the default is the role's.
- **The copy.** The intro said "Read-only, nothing can be changed by accident" above two buttons
  that change a bid's review status (written for the overseer's board before the handoff
  landed). Now: "Every bid in the company, newest first. Click one to open it read-only."
- features/bid-board.js, app/index.html, styles.css, the Overseer guide's board section (rebuilt),
  sw.js restamped. bid-board.spec.js gains the fifth test: People and the note for a non-admin,
  show twins, All with both ready bids in the lane and every owner listed, the admin's All, and
  the switch hidden when no bid is twin-owned; the existing four pass unchanged under the
  People default.

## docs(guides): the measuring article teaches Show Length and Move label (2026-10-13)

The measuring guide (content/guides/measuring-runs-lines-and-polylines.md) never taught the
on-sheet length label, so LABEL-SLIDE had nowhere to land in Help. A "Length labels on the
sheet" section, between Reading drops back and Keep lines clean: Show Length and Hide Length
from the line's right-click menu (long-press on touch), what the chip is (feet and inches at the
midpoint, turned along the line, a tick across each end), that it is markup and prints and
exports, unlike the drop chips, and where its size and orientation live (Line Type Settings:
Label size, Orient length with line direction); then Move label (the slide, the drop by click
or lift, a polyline's label crossing legs), Esc or a right-click to put it back, Reset label,
and the short-run limit. Text only, no screenshot; `updated` 2026-10-13; guides rebuilt.
Verified by guides.test.js and a read of the rendered page in the browser; guides.spec.js
could not launch on the dev machine (Playwright 1.58.2's headless Chromium build is missing
from the browser cache; `npx playwright install chromium` restores it), so CI's e2e job is the
browser check.

## docs: the hand-kept lists caught up to main at 5362f42 (2026-10-13)

A read of AGENTS.md, ARCHITECTURE.md, RECONSTITUTE.md, SUPABASE_SETUP.md, FEATURES.md and
FEATURE-CATALOG.md against the code after the two PRs since the 2026-10-12 pass (#324
RUBBER-BAND-CAPS, #325 LABEL-SLIDE). Both kept their CHANGELOG entries, their spec rows, the
catalog, RECONSTITUTE's line shapes and the fields rule; what drifted was the lists a row keeps
inside itself, and the two product-copy files neither PR touched.

- **AGENTS.md.** The in-memory state list gains `state.movingLabel` (the label in hand, one
  slide long); the Esc rule names the rung a label in hand takes, under the overlays and the
  popovers and before the tool's.
- **ARCHITECTURE.md.** The mark-context-menu row still counted nine row handlers and named
  neither `#ctxMoveLabel` nor `#ctxResetLabel`, said nothing new was published (app.js now
  publishes the three projection helpers for it, and it registers the three slide hooks), and
  listed no label-slide spec; the esc-ladder row's rung order skipped the label rung; the
  canvas-draw row's bare-name reads lacked `polylinePointAtFraction`, the seat walk.
- **FEATURES.md and FEATURE-CATALOG.md.** A line and an entry for the sliding length label:
  AUTO-PICK, ALT-GROUPS and LEAD-ROLE each wrote theirs, LABEL-SLIDE did not. The rubber-band
  caps are a polish of the preview, not a line a buyer reads, so no entry.
- Not touched: RECONSTITUTE.md (the `labelT` shape landed with the PR), SUPABASE_SETUP.md
  (nothing under supabase/ changed), PUNCHLIST.md (neither PR closed a row; both came from
  direct asks), the guides (the measuring article does not teach the length label at all, so
  there is nothing to bring up to date; a paragraph teaching Move label is a guide change for
  the guides' own pass, not drift).

## feat(line): a length label slides along its line (LABEL-SLIDE, 2026-10-12)

Wendi: "need ability to move length labels in CountTooling so they can be legible when they
overlap". Her screenshot: lines traced over the plan's own dimension lines, so each label sat
on the plan's dimension text. The label stays on its line, where a plan reader expects a
dimension, and it slides.

- **The gesture.** Right-click a line whose length shows: **Move label** puts the label in hand;
  it slides along the line under the pointer, projected onto the nearest point, so a polyline's
  label can cross onto another leg and turns with it; the next click (or the finger's lift) drops
  it; Esc or a right-click puts it back. **Reset label** sends a moved label home. Works from
  any tool and leaves the tool armed.
- **The field.** `line.labelT`, a fraction of the line's length, absent until a label is moved
  and deleted again by Reset, so an unmoved line keeps its shape; lines ride every payload
  wholesale, so save/load, export/import, the cloud and PDF export carry it with no new
  plumbing. canvas-draw.js walks the seat for the live overlay and every export (an arc's seat is
  the bezier parameter, its heading the tangent). One undo snapshot per move, at the first slide.
- **Where it lives.** features/mark-context-menu.js (the two rows, the slide, `App.slideMovingLabel`
  / `dropMovingLabel` / `cancelLabelMove`), app.js's mouse and touch handlers (`state.movingLabel`
  takes the pointer: mousedown starts no other drag, mousemove and touchmove slide, the click or
  lift drops, a right-click cancels), features/esc-ladder.js (the rung before any tool rung),
  geometry.js (`polylineFractionNearest`, `polylinePointAtFraction`, `quadraticBezierParamNearest`,
  node-tested).
- **A latent bug the walk fixed.** The old halfway walk for a CLOSED polyline let the closing-leg
  branch override the leg it had already found, so a closed run's label sat on its closing leg
  near the first vertex instead of halfway round (the pixel fixture's closed polyline showed it:
  seat (342, 81) where halfway is (439, 174)). The three pixel baselines are re-recorded on both
  platforms (darwin locally, linux in the official Playwright image, the config's recipe); the
  diffs are confined to that one label's two positions.
- **The limit.** A label never leaves its line, so a line shorter than its label stays covered
  wherever it slides; Hide Length is that case's answer.
- Pinned by label-slide.spec.js (the rows, the projected seat at three quarters, the white box at
  the new seat and gone from the midpoint, the drop, undo and redo, Reset label, Esc, a polyline's
  label crossing legs) and geometry.test.js.

## feat(line): the rubber band ends on a solid mark at both ends (RUBBER-BAND-CAPS, 2026-10-12)

Wendy, dragging a line: a dashed band with two bare ends says "somewhere around here". The
dash pattern was already anchored at the entry point (canvas starts it at the path's first
point), so the band grows out of its entry; what was missing was anything solid at either end.
The far end can stop a gap short of the cursor, and the entry point has nothing marking it once
the mouse has left it. Fitting the dashes to the length so the band always ends on a full dash
would make every dash crawl as the line grows, so that is not what this does.

- **app.js** (the live overlay's previews): the Quick Line, Chain and Polyline rubber bands end
  in a short solid tick across the line at both ends, in the band's colour and opacity, 8 CSS px
  long (three line widths when the line is thicker), round-capped; an arc line type's ticks
  follow the curve's tangents, and a polyline's sit at its first point and at the cursor. One
  helper, `drawBandCap`, beside the three blocks. The band's dash, which was 4 device pixels on
  and off, is `bandDash`, scaled by the device pixel ratio so it reads the same on every screen.
  Measure and Set Scale keep their own crosshair glyphs; committed lines are untouched
  (canvas-draw.js and the pixel baselines).
- Pinned by rubber-band-caps.spec.js: after one Quick Line click and a mouse move, the pixels
  3 CSS px either side of the line at the entry point and at the cursor carry the line's
  colour while the middle of the band does not (on the old app.js the end samples are blank:
  the band is two pixels wide and nothing crosses it); the same for a polyline's first point
  and cursor end; the second click still commits the line.

## docs: the hand-kept lists caught up to main at 576239a (2026-10-12)

A read of AGENTS.md, ARCHITECTURE.md, RECONSTITUTE.md and SUPABASE_SETUP.md against the code
after the 38 PRs since #284 (the demo track and the test drive, the pitch deck, the Lead role,
the stale lock, alternates, auto-pick, the flake fixes). The feature PRs kept their own entries,
their Files-table rows and most of AGENTS.md; what drifted was the lists nothing generates, plus
the thirteen deck PRs and the hero autoplay fix that never wrote an entry (added below, dated).

- **AGENTS.md.** The site layout named `/`, `/app/`, `/guides/` and `/rules/` but not the two
  static pages added since (`/test/`, the test drive, and `/deck/`, the generated pitch deck, both
  `noindex`, outside the sitemap and the service worker), nor the app doors they open
  (`?demo=<trade>:<moment>`, `?field=<trade>`). The teaching bullet gains the demo track (the
  engine, the three scripts, the sessionStorage keys, `npm run smoke:demo`) and the
  no-do-it-for-me rule names its one exemption. check-lesson-rules and check-courses read the
  demo files too. A group's `alternate` joins the fields-ride-existing-objects rule. Persisted
  settings gain `ct:notesDisplay` (written since 2026-08-30, never listed),
  `clickcount-pending-global-reload` and the two sessionStorage keys; the sign-out key list
  lives in features/project-settings.js, not app.js. Cloud state gains `state.isDigitalTwin`.
  The doc map names DEMO-TRACK.md, LEAD-ROLE.md and deck/README.md.
- **ARCHITECTURE.md.** Files rows for test/index.html, `deck/` with its two scripts, and
  scripts/smoke-demo.js. In the catalog: the Hotkeys line listed eleven keys of seventeen; the
  sitemap "lists just `/`" (it has held every guide and rule page since build:guides took it
  over); Groups gains the alternate, Counter Settings the Auto-pick switch, Sharing the lead
  role and the stale-lock reading, Admin the lead toggle.
- **SUPABASE_SETUP.md.** `invite-to-project` "still needs" its lead-role redeploy: it was
  redeployed the same evening (version 7; the deployed source read from prod on 2026-10-12
  carries the lead guard). An entry for `log_user_event_water`, the newest allowlist
  re-creation and the one the allowlist test reads, the stamps on both 2026-09-27 entries, and
  a note under migration naming on the two files renamed to prod's stamps.
- Not touched: RECONSTITUTE.md (the annotation shape, the tool enum and the payload fields
  all match the code), DECOMPOSITION_MAP.md (read at 65f712f; T01, T02, Q05, Q07 and Q08
  carry their landed notes), PUNCHLIST.md (read; every row still open, DEMO-TRACK's added by
  its PR), JOURNEY-MAP.md (the test drive and the demo track have no journey yet; a product
  call, not a docs one).

## chore(demo): a smoke walker for the demo track on the real site (2026-10-02)

`npm run smoke:demo` (scripts/smoke-demo.js): every demo moment of all three trades, each in a
fresh browser context against https://counttooling.com (or an origin given), walked by the
demo's own "Do it for me" seam to its last card. It prints each payoff sentence, the seconds to
the first payoff and to the end, and exits 1 on a moment that does not finish, a page or console
error, the quiet UI left on, or a first payoff over 60 s. Manual like build:screenshots, not in
`npm run check`. First run after phase 2: fifteen of fifteen, first payoff 4.3 to 6.3 s cold.

## fix(demo): the opening card never offers its button mid-open (DEMO-TRACK, 2026-10-02)

On a slow first load of a sample set the demo's opening card showed "Opening the sample plan…" and
the "Open the sample plan" button side by side for many seconds (by hand, on demo:electrical:gfci
and demo:plumbing:schedule, the four-sheet sets). The cause was openRun's patience, not the open:
its loop gave up 3 s after the lessons' door came back unless the set's name or Trim your set was up,
`opening` went null, and the card's `show: () => !opening` offered the button while the set was still
on its way. A press was guarded from a double open, but "Opening" beside "Open" read as stuck.

- **features/demo-track.js** tracks the open's true state. The set has ARRIVED once the door hands
  its file to `#pdfInput` (tutorial.js openPlanFile's change, heard on the input for the length of
  the call) or a Trim your set was already up for it to press. Arrived, the open holds until the run
  is seeded, under a 45 s ceiling (`OPEN_CEILING_MS`); a door that comes back without it kept the
  guest's own plan at Close project's question or its fetch failed, and the button is back at once
  (it was about 3 s). An open that ends without the set says so on the card's line: "The sample plan
  did not open." The button also stays away once the run is seeded and the sheet is still painting.
  A second press returns the same open, as before.
- **demo-hvac.spec.js**: the set's response held 5 s (read every 200 ms: the opening words, the
  progress line, never the button, then ✓ and the orientation); the app's read of the file held
  20 s, past the door's own 15 s wait for Trim your set, the window the old loop gave up in (this one
  fails on the old engine); and a guest's own plan kept at Close project, the button back within 4 s
  with the line saying it did not open.

## feat(demo): the electrical demo (DEMO-TRACK phase 2, 2026-10-02)

The electrical half of [the demo track](journeys/plans/DEMO-TRACK.md), built in the HVAC demo's shape
on its engine, which this change does not touch. Five moments on the electrical set, the test page's
five (`TRADES.electrical.moments`), two or three cards each, one action and one sentence of what it was
worth, every number read live.

- **features/demo-electrical.js**. `gfci`: E-101's ten drawn GFCIs counted, the guest clicks the
  kitchen outlet drawn plain ("That makes 11 GFCI outlets, not 10. This sample plan leaves one plain on
  purpose, and the code wants every kitchen outlet protected."), then clicks it again with Note armed
  and the demo writes the RFI and presses Done ("Caught before you bid, the people who drew it pay for
  it."). **That miss is the sample set's, staged**: scripts/sample-electrical.js draws it plain for the
  course's chapter 2, the app has no GFCI detector, and the card says so. `wire`: Chain opened with
  Duplex and the course's 0.75in EMT already picked, then four circles down the dining west wall
  ("That is 60.5 feet of conduit, the drops down to each box included. It holds 182 feet of #12 wire,
  and nobody typed a foot."). `circuit`: the homerun to LP-1 in four circles, then Bid Check's
  voltage-drop row warning at the app's 12 A ("loses 5.7% of its voltage, over the 3% the code advises.
  The app names the fix, #8 wire."), and a handsOff Use 6 amps, the panel schedule's load, turning it ✓.
  `fill`: the feeder in two circles, then its fill ("Those wires fill 33.4% of the conduit, and the
  code allows 40%."). `handoff`: the course's finished takeoff, Bid Check, a signed row, Show Report,
  and [[Learn]] once. Orientation: "A restaurant's wiring, in a few clicks".
- **What phase 1's hand walk taught, kept**: `jump` on every card (the engine's default), 30-point
  circles, a visibly right trace counting (feet within 10%, both ends in their circles) with Finish
  pressed for the guest, the Chain panel closed off the circles while the tool stays armed, the ☰
  wording on a narrow layout, and the app's toasts muted while it runs.
- **features/course-electrical.js** publishes `App.courseElectricalKit` at its foot (the set, the
  geometry `G`, the readers, `pick`, `scaleE101`, `chainWestWall`, `circuitOne`, `makeHomerun`,
  `makeFeeder`, `layEverything` and the rest); the course is otherwise unchanged.
- **Tooling**: teaching-labels.test.js, check-lesson-rules.js and score-courses.js read the file
  (entry `demo-electrical`, an empty first-use table; grade 2.4, no sentence over 25 words).
- **demo-electrical.spec.js**: every moment walked by `App.tutorialDoStep()` on real state; both
  doors and the orientation once a session; as a browser (`navigator.webdriver` false) the GFCI
  circle held still for 1.5 s and the guest's own clicks counting and flagging it, four clicks chaining
  the wall, a homerun whose corner missed its circle still counting, two clicks tracing the feeder and
  no toast after it; at 390 px the ☰ wording and Trim your set never painted; and the clock, goto to
  the first payoff card under 60 s (about 3.5 s headless).
## feat(demo): the plumbing demo (DEMO-TRACK phase 2, 2026-10-02)

The test drive's plumbing "Try it" buttons already pointed at `/app/?demo=plumbing:<moment>`; until
now those opened the plain app. This is the plumbing half of [the demo track](journeys/plans/DEMO-TRACK.md),
the HVAC demo's shape copied card for card: one orientation card ("A restaurant's plumbing, in a few
clicks"), then five moments of two or three cards, every card one action and one sentence of what it
was worth, every number read live, every on-sheet card a 30-point circle the sheet jumps to.

- **features/demo-plumbing.js**, on the lesson set. `schedule`: P-501 turned upright and the schedule
  box armed for the guest; a drag around the table opens the proposal, which stands 0.9 s and is then
  created for them ("That made 8 counters, WC-1, U-1, L-1, HS-1, 3CS-1, MS-1, FD-1, FS-1. Each is
  named the way the plan tags it, and nobody typed a name."; Create arms the last counter it made, which the demo puts down so a stray tap on the schedule places nothing), then the two toilets on P-101. `pipe`: the
  cold trunk in four circles with its hanger rule and Fittings from bends already on ("That is 95 feet
  of 1.5 inch copper. The app counted 10 hangers and 2 elbows by itself."), then the hot water return
  ("Most bids miss this line, because it looks like the hot supply."). `riser`: P-601's stack in two
  circles ("17 feet of 4 inch pipe, standing up. The floor plan shows it as one small circle.") and its
  cleanout. `scale`: P-101's scale cleared for the moment, Set Scale at 1/8", then the 31'-8" string
  measured ("You measured 31'-8", the same as the drawing."). `bid`: the course's whole takeoff,
  on which Bid Check catches the chained lavatory branch, 0.75in Copper CW, counting no hangers and no
  elbows. **That miss is the course's own, not staged**: "Finish the takeoff for me" chains the branch
  without a hanger rule. A handsOff Fix it turns both rows ✓, the fixture-units row is signed, and the
  last card points at [[Learn]] once. The demo presses Finish for the guest once a trace's last circle
  is in, and a visibly right trace counts with a corner outside its circle (length within 10%, both ends
  within a circle). The Measure proof allows 6 ft, two finger-wide clicks at 1/8", which still refuses
  a wrong scale (1/4" reads the string near 16 ft).
- **features/course-plumbing.js** publishes `App.coursePlumbingKit` at its foot (geometry, seeds,
  readers, `readSchedule`, `layEverything`, and `SET`, the lesson set the chapters run on, named
  because the demo engine reads a set's name). Publish only: no chapter changed.
- **No engine change.** demo-track.js, demo-hvac.js, tutorial.js and lessons.js are untouched (the
  electrical demo is built beside this one on the same base).
- **Tooling**: the file is on teaching-labels.test.js's floor, in check-lesson-rules.js's sources, and
  scored by score-courses.js as `demo-plumbing` (grade 1.9, no sentence over 25 words).
- **demo-plumbing.spec.js**: every moment walked by `App.tutorialDoStep()` on real state, the
  orientation first, the quiet UI on and off, the guest's search word put back; a moment door alone and
  the orientation once a session; as a browser (`navigator.webdriver` false), the trunk's circles held
  still 1.5 s, four taps tracing it with no toast after, a missed corner still counting, and a guest's
  own drag over the schedule; at 390 px the ☰ wording and Trim your set never painted; the clock, goto
  to the first payoff card, printed and under 60 s (about 3.9 s headless; 5.0 to 5.5 s with a real
  drag in a browser that glides, at 1280 and 390 px).

## feat(demo): the demo track, its engine and the HVAC demo (DEMO-TRACK phase 1, 2026-10-02)

Todd, after playing the test drive: its "Try it" opened course chapters, twelve minutes written for
a reader who will sit through nine of them, and it "took me a good amount of time to gain the
context, which made me not want to use the app". The demo track is the replacement, a separate
script per trade on the tour engine, every card one action and one sentence of what it was worth
(plan: [DEMO-TRACK](journeys/plans/DEMO-TRACK.md), the five decisions).

- **features/demo-track.js**, the shared engine. `App.registerDemo({ trade, set, orientation,
  moments })` registers `demo:<trade>:<moment>` per moment and `demo:<trade>` for all of them in
  order. ONE orientation card per trade per session (what the plan is, what the lists on the left
  are, how many clicks are coming; sessionStorage `clickcount-demo-oriented`), then every card is one
  action. "Do it for me" on every doing card (the engine's `alt` button; the demo is exempt from the
  lessons' no-do-it-for-me rule). The quiet UI: a sidebar section the card does not name shows its
  heading alone, a header tool it does not name is dimmed and still works, all of it classes the stop
  removes. The sheets open through the lessons' own doors, now on `App.lessonKit` (`openSheetsFor`,
  `seedIfReady`, `isSeeded`), and the guest's device is the lessons' snapshot, put back on stop.
  Doors: `/app/?demo=hvac` and `/app/?demo=hvac:<moment>`.
- **features/demo-hvac.js**, five moments on the mechanical set, 2 or 3 cards each: the Duct dialog
  reading 24x12 off M-101 and a three-circle trace whose elbow counts itself; the Duct Schedule's
  Bid weight ("1,499 pounds of sheet metal. Shops price duct by the pound.") and Copy Schedule;
  DINING 100 boxed (the demo fills the dialog from the plan) and filled with its eight diffusers until
  it reads served; Bid Check's Systems within capacity turning from ✓ to ⚠ when Addendum 3 raises the
  kitchen diffusers to 300 CFM ("more than its 3,000"). **That mistake is STAGED by the demo**: the
  sample set carries no native defect (RTU-1's 2,650 designed CFM fits its 3,000), so the card's
  handsOff "Apply addendum 3" button sets SD-3 to 300 CFM on the open sheets, and Bid Check catches
  the change; and Bid Check, a signed row and Show Report,
  whose card points at [[Learn]] once. Every number on a card is read live. Every seed and reader is
  the HVAC course's, published as `App.courseHvacKit` (its `layEverything` is synchronous now, so a
  seed lays it whole; the course is otherwise unchanged).
- **From the coordinator's hand walk at tablet and phone widths** (same PR): the sheet JUMPS onto a demo
  card's circles instead of gliding for 2.6 s under the guest's first tap (a step's new `jump` flag,
  one line in features/tutorial.js `glideView`, set on every demo card; no tour sets it); demo circles
  are 30 sheet points, twice the trade tours' 12 to 16; a trace that is visibly right counts and is
  finished for the guest even when a corner missed its circle (feet within 10% of the leg's, both ends
  within a circle); a card that sends the guest to the sidebar says "Tap ☰, then…" on a narrow layout
  (the stylesheet's 768 px), and the drawer's two button grids recede with the header's tools; Trim
  your set is never painted while a demo's set comes in (`body.demo-opening`) and its Open is pressed
  once it has stood a second, never per tick (a press per tick ran the async commit over itself); the
  orientation card waits until the sheet is PAINTED (pixels on #pdfCanvas, not just pages built) before
  it says "This is a plan", and says "the ☰ menu keeps its totals" where the sidebar is a drawer; and
  the app's own toasts are muted while a demo runs (`App.toastMuted`, one guard line at the top of
  app.js `showToast`), so the Duct tool's first-run "Groups are on. Assign this run to a system in
  Groups." no longer lands over the guest's finished trace.
- **Tooling**: teaching-labels.test.js finds `demo-*` files; check-lesson-rules.js reads both demo
  files; score-courses.js scores `demo-hvac` card by card with an empty first-use table (a demo card
  needs no glossed word; grade 1.8, no sentence over 25 words).
- **demo-hvac.spec.js**: every moment walked through `App.tutorialDoStep()` on real state, the
  orientation first and once a session (and only over a painted sheet), the quiet UI on and off, a
  dimmed tool still arming, the trace card's circles held still for 1.5 s with `navigator.webdriver`
  read as false (as a browser, so a glide would show), a guest's own three clicks tracing the leg, a
  missed corner still counting, the ☰ wording and Trim your set never painted at 390 px, both doors,
  and the clock: goto to the first payoff card, printed, under 60 s (about 4 s headless).
## feat(test-drive): the desk door opens the demo, the field door says where to tap (DEMO-TRACK phase 3, 2026-10-02)

Todd played the test drive and it took him too long to get the point. The desk door's "Try it"
opened twelve-minute course chapters; the field door opened a finished takeoff with nothing on
the screen saying what to do with it. This is the page half of [the demo track](journeys/plans/DEMO-TRACK.md):
the engine and the trade scripts (`features/demo-track.js`, `features/demo-<trade>.js`) land
on their own branch, so until they merge the new links open the plain app.

- **The desk door** (`test/index.html`): every moment carries a fixed `id` and its "Try it"
  opens `/app/?demo=<trade>:<id>`, the ids the plan names (HVAC `size` `pounds` `rooms`
  `mistake` `handoff`; plumbing `schedule` `pipe` `riser` `scale` `bid`; electrical `gfci`
  `wire` `circuit` `fill` `handoff`). The `ch` / `lesson` keys and the per-moment minutes are
  gone: each says "about a minute", the door says "Five one-minute demos", and the lede
  promises what a demo gives, one click at a time and the app does the rest.
- **The field door's first-tap prompt** (decision 3, second half; features/lessons.js beside
  `openFinished`): once `/app/?field=<trade>` has laid its takeoff, ONE line sits on the sheet,
  "Tap any mark to read it" (HVAC "Tap any diffuser"). It wears the Duct tool's hint card
  (`.duct-hint-card`: centred, takes no click), sits just under the sheet when a phone's
  fitted sheet leaves room below it (re-placed by a ResizeObserver as the raster lands), and
  goes on the first pointerdown anywhere, a tap that still reads the mark. A tab-session key,
  `sessionStorage` `clickcount-field-prompt-<trade>`, keeps it from coming back on the next
  visit. Not a `.modal-overlay`, so the restore offer and the Esc ladder never see it. It
  replaces the corner toast that said the same thing for five seconds.
- **The field questions, checked against the app at 375 px.** "Press D for Measure, or pick
  it from the ⋯ menu" named a key a phone does not have and a menu a phone does not show: now
  the ☰ menu's Measure, and the length reads in the status bar. HVAC's room answer promised a
  CFM tag and a ✓ on the sheet that only a plan-named room draws (the course's rooms carry
  their size there): it now sends the reader to the menu's ROOMS ("needs 1,200 · served
  1,200"). "Systems within capacity" sets the diffusers' designed air against the unit
  ("RTU-1 · 2,650 designed / 3,000 capacity"), not the rooms' need. Electrical's SUMMARY
  answer drops "the verticals counted in" for what the list shows, the wire pulled through
  each conduit; plumbing's adds the hangers and elbows it lists.
- **field-takeoff.spec.js**: each trade's prompt is up with its words when the takeoff lands,
  is not inside or a `.modal-overlay`, takes no click, reads whole, survives the restore-offer
  wait, goes on one tap, and is not back on the second visit; a 375 px case puts it just under
  the sheet, inside the screen.

## feat(roles): Lead, a role under admin and over user (LEAD-ROLE, 2026-10-02)

Will: Wendi (an estimator) should be able to take over projects, "a role less than admin
but more than user, allowing her a few more clean-up tools". Overseer (2026-08-28) is
read-only by design, a reviewer who must never touch a bid, so this is a fourth flag,
`profiles.is_lead`. A lead sees every project (Load Project, Bid Board) and its PDF, checks
out any project whose lock is free or expired, forces a live lock, adds and removes a
project's shares, hands ONE bid to another estimator, and requests or gives a review. Never
users, passwords, deletes, the global reload or others' activity; those stay admin.

- **Migration** `20261002210000_lead_role.sql` (applied to prod 2026-10-02): the lead arm
  beside the admin arm in every take-over right (`user_can_access_project`,
  `check_out_project`, `force_check_in_project`, `can_check_out` / `my_access_role`
  `'lead'` / WHERE in both `list_accessible_projects` and `get_project_permissions`, the
  three share RPCs, `set_project_review_status`), the two see-everything policies, and two
  new RPCs: `admin_set_lead` (the Manage Users toggle) and `reassign_project(project, to)`,
  the per-project hand-off (the bulk `admin-reassign-projects` stays for retiring an
  account): it moves the owner, renames the PDF under the new owner's storage folder,
  re-owns the view links, keeps the old owner as an editor share, releases the old owner's
  checkout and logs `project_reassigned`. `list_users_for_admin` gains `is_lead` and the
  label `Admin > Lead > Overseer > User`; `admin-list-users` redeployed; `invite-to-project` (its
  guard admits a lead; only Load Project's "Who has access" Add calls it) awaits its redeploy.
- **Two predicates, not a third flag read.** `App.canOversee()` (admin, overseer, lead:
  the every-project list, the owner filter, the Bid Board) and `App.canTakeOver()` (admin,
  lead: the force button, Check Out on any project, "Who has access", Hand to…, review).
  The `state.isAdmin` reads that meant "take over" switched to them; the ones that mean
  "manage accounts" did not. `state.isLead` loads beside `isOverseer` at the five profile
  reads and rides the save-logs envelope.
- **Hand to…** (features/hand-off.js): a Project Settings button for a lead or admin, a
  picker over `list_users_for_project_invite`, `reassign_project`, then the permissions
  re-read and a toast naming both estimators.
- **Manage Users** gets a lead toggle (a flag icon) beside the overseer eye. The force
  notice reads "An admin or lead turned this project in"; Manage Projects' button is
  "Force turn-in" (the "(admin)" went). Copy in the share and review RPC refusals names
  the lead.
- Pinned by lead-role.spec.js (the predicates and buttons follow the flag; Manage Users,
  Manage Projects and the global reload stay admin-only; the Hand to… dialog's list, call,
  refresh and toast; a refusal stays open and says why) and manage-projects.spec.js.

## fix(checkout): an expired lock reads as Available, never as "is editing" (STALE-LOCK, 2026-10-02)

Wendi's Save Status export: the Lone Star Market bid read "grace@clickplumbing.com is
editing" in the header, the status bar and Project Settings, with no Check Out and no force
button, while `checkedOutAt` was `2026-09-30T16:46Z`, 50.8 hours before the read. Grace had
done nothing wrong. The lock expires LAZILY: `check_out_project` takes a lock older than 30
minutes, the UPDATE policy stops honouring its holder, `can_edit` / `can_check_out` read it as
free, but nothing ever nulls `checked_out_by`, so the row keeps its last holder's name. Five
surfaces rendered `checked_out_email` without asking `checked_out_at`; Load Project tested
"Locked by" before "Available", so even the owner's own expired lock read as locked. A role
with no checkout arm (an overseer, a viewer share) never reaches the `canCheckOut` rung, so
for Wendi "Available" was unreachable on any project anyone had ever touched.

- **One predicate.** save-utils.js `checkoutLockIsLive(checkedOutAt, nowMs, windowMs)`, the
  SQL window in JavaScript (a missing or unreadable stamp is live, as the server treats it);
  features/turn-in.js wraps it with the server clock as `App.isCheckoutLockLive(at)` and
  writes the words once, `App.checkoutHolderText(email, at)`: live "grace is editing",
  expired "Available · last edited by grace, 2d ago".
- **Five surfaces ask it.** The header banner (grey "available" class when expired), the
  status bar, Project Settings (grey dot; the admin force still clears the row), Load
  Project (`can_edit` → `can_check_out` "Available" → live "Locked by" → expired
  "Available · last edited by…") and Manage Projects ("Lock expired · last held by…"; the
  force button stays).
- **The backstop.** `supabase/migrations/20261002200000_sweep_expired_checkouts.sql`:
  `sweep_expired_checkouts()` and the pg_cron job `sweep-expired-checkouts` every 15
  minutes, nulling locks older than the same 30 minutes, so the row itself says free and
  the realtime UPDATE repaints open tabs. The holder's own tab classifies that UPDATE as
  expiry (its last-known stamp is past the window), never as a force. 30 minutes stays.
- **Two migration files renamed to prod's stamps.** `log_user_event_water` and
  `get_project_permissions` were applied to prod on 2026-09-27 through the MCP, which
  recorded them as `20260927194932` and `20260927194936`; the repo's `20260923190000` /
  `20260927030000` names made every `db push` refuse. Renamed (AGENTS.md's rule: the repo
  takes prod's stamp, prod's history is never repaired), every mention updated.
- Pinned by save-utils.test.js (29 / 31 minutes, Wendi's stamp, the null and unreadable
  stamps) and stale-lock.spec.js (the three surfaces on a seeded state, Load Project and
  Manage Projects on stubbed lists, live and two days old side by side).
## fix(learn): the field door's counts are big enough to read on a phone (FIELD-TAKEOFF, 2026-10-02)

A counter's marker is a fixed size on screen (Counter Settings' Icon size, 22 by default), so on
a phone the field door's counts were specks beside the plan's own symbols (the owner, from the
test drive's phone frame). The door now draws them at 48 with their coloured rings on, in
memory only: `saveDisplaySettings` is never called, so the device's own Counter Settings are
as they were on its next load. field-takeoff.spec.js pins both halves.

## feat(learn): a finished takeoff behind the test drive's field door (FIELD-TAKEOFF, 2026-10-02)

The test drive's field door (`/test/#<trade>/field`) opened a course chapter, so a guest met a
teaching card before any answer. Now it opens `/app/?field=<trade>`: the course's sheets with
its finished takeoff on them, the same answer key chapter 8 lays with "Finish the takeoff for
me", and no card. It lives in features/lessons.js `registerCourse`, so each course gets it from
its own `whole` chapter with no change to the course files. Plumbing lands on 36 counts and
496 ft on P-101, electrical on 69 counts and 160.5 ft, HVAC on 11 SD-1 and the rest of the
diffusers, 7 duct runs, 10 fittings, 3 rooms and RTU-1 within capacity.

- **A second visit doubled the HVAC diffusers** (21 SD-1 for 11): the set reopened with the last
  visit's marks, and the lay places only what it cannot find at the plan's spots, while the
  diffusers it had slid onto their runs were no longer there. The door clears the sheets' marks
  and the room list before it lays. The course's own button was right (11): its sheets start clean.
- **"Your last session: sample-lessons"** came up over the electrical takeoff just laid.
  restore-last-session.js now drops a LOCAL offer whose project is a teaching set once a plan is
  open: those sheets are reset whenever they open. restore-last-session.spec.js's seeded backup
  was named `sample-plan` with no bearing on the case it tests, and is `my-takeoff` now.
- **The test page** loads the takeoff once per trade under a "Laying out a finished takeoff…"
  cover (lifted on `App.finishedTakeoffReady`), and its four questions say how to ask the phone,
  each answer checked against the takeoff (the find-this-counter ring and its "N on this page"
  chip, Measure, the room tag, the Bid Check and Summary rows).

field-takeoff.spec.js: each trade lands on its answer key with no tour and no dialog, and a
second visit lands on the same one.

## feat(site): the test drive at /test/, a prototype for the pitch (TEST-DRIVE, 2026-10-02)

A static page (`test/index.html`, `noindex`, not in the sitemap, outside the service worker's
`/app/` scope) for handing the app to someone after a pitch. Pick a trade (HVAC, plumbing,
electrical; the landing's trade marks), then a door: "I'm at my computer and I want to
generate estimates" or "I'm in the field on my phone and I need an answer". The desk door
lists five moments per trade, each with the trade's badge on its left and a Try it that opens
the real app on that course's chapter (`/app/?chapter=<trade>:<id>`, or `?lesson=scale`). The
field door runs the app inside a phone frame (an iframe at 390 px, so the app's own phone
layout renders); on a real phone it opens the app full screen. The hash is the state
(`#<trade>`, `#<trade>/desk`, `#<trade>/field`). Still a prototype: the field questions open
course chapters rather than a finished takeoff, and a tap on a duct run does not read out its
size yet.

## feat(counter): auto-pick from plan tags is a switch, off by default (AUTO-PICK, 2026-10-01)

wendi, an estimator, reported it: *"it is choosing what counter I can use instead of letting me
assign a counter, the suggestions get in the way of me seeing things on the plans."* Both halves
were the tag reader (S6, features/tag-reader.js). A click within 24 pt of a word on the plan that
looks like a tag landed on whatever counter carried that tag, silently, on every electrical
project and on any project with one tagged counter. A counter's NAME counted as its tag, so on
her plumbing bid, with 3IN FS1 / 4IN FS-1 armed, clicks beside the plan's FS-1 went to the bare
FS-1 counter. That is why her palette held seven floor-sink counters, most at 0. Since the
plumbing course (2026-09-21) the tag pattern also matches IN, TO, MEN and BAR. And its
"Plan says" label was drawn at 11 px times the zoom: at 400% it was a 44 px bar across the
sheet beside the cursor. Reproduced on the plumbing sample (3IN FD armed, two clicks, FD 2 and
3IN FD 0). Plan and real-app mockup, both passes of "is this the best we can do":
artifact `MHnbTcec1HgDrm4SxZPWJ2`. The owner's three picks: off for everyone, per device, the A key.

- **The switch.** `counterSettings.autoPick` (constants.js `COUNTER_SETTINGS_DEFAULTS`, per
  device through `App.saveDisplaySettings`, never the project), off by default. Three doors,
  Snap's pattern: the **Auto-pick** pill `#counterAutoPickBtn` beside the Counter button, shown
  only while the Counter tool is armed and never to a viewer (outlined when on, not filled,
  so it does not read as a second armed tool; icon only under 1100 px); the **A** key
  (hotkeys.js `toggleAutoPick` runner, Macros row regenerated); and a Counter Settings row
  (`#counterAutoPickBtnSetting`). One writer, `App.setAutoPick(on, { toast })`, with a toast
  that says which way it went.
- **Off,** the plan's text never moves a click. The status bar offers the switch, and only
  when another counter's tag is under the cursor ("Plan says CO · A turns on auto-pick").
  Nothing is drawn on the sheet.
- **On,** the tag's counter takes the click, except that a counter whose NAME says the tag
  keeps it: 3IN FD keeps FD, 4IN FS-1 keeps FS-1, hyphens ignored (tag-model.js
  `nameMentionsTag`, `tagPickAt`, node-tested). Among the other counters an explicit tag beats
  one read from a name. The sheet shows a cue only when the click will land somewhere other
  than the armed counter: a ring in that counter's colour and its own icon as a badge, a fixed
  size on screen at any zoom (`env.dpr`, never the zoom). A tag no counter carries gets a
  dashed ring and a plus, and Enter makes the counter ("Type X" on electrical, the bare tag
  elsewhere). The receiving counter's sidebar row flashes after a moved click, the cue a
  tablet gets with no hover. app.js's mousemove repaints only when the cue changes
  (`App.tagOverlayStale`), so a cue never lingers.
- **The duct tool's cursor chip** had the same zoom-times label; it keeps one screen size now
  (12 px at any zoom). The segment chips along the trace still label the plan at its scale.
- **Teaching.** The electrical course's chapter 3 "The plan says which" card turns it on
  (`[[Auto-pick]]`, or A) and its hint says so when it is off; the lesson kit snapshots the
  reader's setting with Snap's and gives it back when the lesson stops. The keyboard and
  electrical guides say how it works.
- **Telemetry.** `tag_suggestion_accepted` with route `auto-pick` fires only while the switch
  is on, so it counts accepted picks, not silent overrides.
- Not moved: marks already placed on the wrong counter. The app has no move-to-another-counter
  tool, so those are redone by hand.
- Tests: tag-model.test.js (the name rule, the pick); tag-reader.spec.js rewritten (off by
  default the click is the armed counter's; A, the pill and Counter Settings are one switch
  that survives a reload; on, the tag picks and the row flashes; the name rule; Enter; a
  viewer never sees the pill); course-electrical.spec.js (the by-hand E-201 test clicks the pill,
  and stopping the chapter gives the reader's setting back).

## feat(site): the pitch deck at /deck/ (2026-09-29 to 2026-10-02)

PRs #292, #294 to #304 and #307, none of which wrote an entry; recorded here from their
commits. A pitch deck at counttooling.com/deck/, `noindex` and outside the sitemap, reached by
its link. `deck/index.html` is built by `node scripts/build-deck.js` from `deck/deck.json` and
`deck/slides/<id>.html`, the Slides-artifact format the deck is edited in at claude.ai, so a
slide edited there pastes back whole; `/_blob` images map to `deck/assets/` and `/img/`, the
arrows become inline SVG, the viewer scales the 1920×1080 stage (arrows, click, swipe, `#n`;
N notes, F full screen), a video plays only on its slide, and the CountTooling slide plays the
plumbing hero film. Oswald and Public Sans are vendored as variable woff2. The arc settled at
ten beats and a backup section (cover, the problem, the answer, the robot, every plan set has
mistakes, every trade, what it means for an HVAC company, traction, revenue paths, the ask),
the cover was re-laid five times in a day to match the artifact, a revenue-paths slide got a
BLS-based model (`deck/model/revenue_paths.py`), and on 2026-10-02 the hand-off:
`node scripts/sync-deck.js <folder>` makes `deck/` match a saved copy of the artifact. The
rules for the next editor are in [deck/README.md](deck/README.md).

## fix(landing): the hero film plays on a phone that refuses autoplay (2026-09-30)

PR #293, no entry of its own. iOS Low Power Mode (and a data saver or a strict autoplay
policy) rejects the in-view start with NotAllowedError, so the still stayed and the clock sat
at 0:00. A refused start now shows a "Play the takeoff" pill over the frame; a tap on it or
on the frame is the user gesture those browsers honour, and `playing` takes the pill away. Any
other failure (a codec the browser lacks) keeps the still with no pill. hero-tap-to-play.spec.js
(+3); AGENTS.md's hero bullet was amended in the PR.

## feat(groups): the alternate's own water sizing block (ALT-GROUPS rung 2, 2026-09-30)

Copy to /Tooling and the email summary end with one `--- Alternate: <name> · Water sizing ---`
block per alternate that holds a water run — the alternate's runs serving the alternate's
fixtures — after the whole-plan `--- Water sizing ---` block (the bid WITH it). report.js
`annotationsInGroup(ann, gid)` narrows a page's annotations to one group: markers by their
group; a line outside the group keeps its INDEX (the water runs point at lines by index) but
loses its type, so it is no run and serves nothing. `summarizeToolingExport` reads the block
as `alternates[i].water = { rows, warnings }` (never `out.water`) and the Copied detail says
*1 water run, 1 ⚠*. **No per-alternate duct block**: a duct run belongs to no group (a group
is its SYSTEM, D4), so the duct schedule stays whole-plan until duct runs can join a group.
PipeTooling's paste parser reads the suffixed heading as the same alternate and skips the
schedule rows (v2.4208). Tests: report.test.js (the narrowing, the summarizer), a second case
in alternate-groups.spec.js.

## feat(groups): a group can be an alternate — bid it with and without (ALT-GROUPS, 2026-09-29)

The owner's ask: a customer's plan set sometimes carries a section they call an *alternate*
and want priced with and without. The estimator already counts such a section as a group;
now the group says so, and every export carries the fact, so PipeTooling and TakeoffTooling
can price the bid both ways. Mock-up (before / after, the owner's three picks):
artifact `KCEHH7Z6CoS67JzCrM9HtH`.

- **The flag.** `group.alternate === true`, set from one **Alternate** switch in the group
  dialog (`#groupModalAlternateBtn`, under Color, before the trade fields — a bidding fact,
  not a trade one). `applyAlternateTo` in features/groups.js sets it only when on and DELETES
  it when off (the D4 rule), so every existing group object keeps its shape. Groups ride the
  save payload, the canvas JSON, the cloud row and share links wholesale, so nothing else
  had to learn the field.
- **Order.** An alternate sorts after Untagged, alphabetical among alternates —
  `orderGroupIds(…, isAlternate)` in report.js (the fourth argument is optional; callers that
  pass none see the old order) and the same rule in features/summary-list.js — so the base
  bid reads as one block on every surface.
- **Sidebar.** The Groups row carries an `ALT` mark and the note *alternate · bid with and
  without*; the assign buttons read `Break room · ALT`. The Summary heads the block
  *Alternate: Break room* and ends with the two numbers the customer asked for: *Base · 5
  counts · 264.00 ft* and *+ Break room · 2 counts · 48.50 ft* (`.summary-alt-totals`; feet and
  px apart through `App.formatFeetPx`).
- **Copy to /Tooling.** Every row is exactly what it was, `[Group]` prefix and all. Alternate
  groups come after the base rows, each under `--- Alternate: <name> ---`
  (`ALTERNATE_COPY_HEADING_PREFIX`), a blank line before the heading. Both importers already
  treat a framed line as structure and never as a row, so an old PipeTooling or
  TakeoffTooling reads the new text as it read the old; a new importer reads the heading.
  `summarizeToolingExport` counts the alternate's rows in ea / ft / px as before (the two ends
  still reconcile) and adds `alternates[] = [{ name, ea, ft, px }]` only when the text carries
  one; `formatToolingExportSummary` appends *1 alternate: Break room (1 ea · 48.5 ft)*.
- **Open in TakeoffTooling.** `alternate: true` on every row of an alternate group, present
  only when true. The agent door (`import-takeoff`, takeoff.json v2 `groups[].alternate`)
  passes the flag through — **deploy `import-takeoff` after this merges.**
- **Show Report and Copy Summary.** The group heading reads *Alternate: <name>*; one sentence
  under the headline — *Base: 8 counts · 264.00 ft. Alternate Break room adds 2 counts ·
  48.50 ft.* (`alternateTotals` / `alternateTotalsSentence`, both exported for node).
- **Left out on purpose** (the owner's call): the canvas. Marks in an alternate draw as
  they did; Show group colors is unchanged.
- Tests: report.test.js (the order, the totals and sentence, the summary's alternate block),
  [alternate-groups.spec.js](alternate-groups.spec.js) (the dialog round trip, the marks, the
  Summary, both exports, the email, switching it back off deletes the key).

## fix(chooser): the Line Type chooser's search box no longer takes the caret from a name being typed (FLAKE-WATER-FIELD, 2026-09-28)

Punch row FLAKE-WATER-FIELD: water-runs.spec.js "the Water field on the four line-type surfaces"
failed now and then with the Cold radio unchecked, once on main's CI and once locally, never
alone. Reading found nothing deferred on the path from the name to the radio. The error context
CI keeps from a failed run (main run 36331260907, 2026-09-27) explained it: the page snapshot
showed the name the spec typed for the Create tab, "Domestic cold water 1in", sitting in the
dialog's search box, which was the active element. The name field never fired its input event,
so the radio it prefills stayed on "—".

- **Cause.** `showChooseLineTypeModal` hands the caret to the search box a beat after it opens
  (a frame, then a tick, so the dialog is painted first). The spec opened the chooser and
  switched to Create in one call, then typed; under CI load the beat fired between Playwright's
  focus of the name field and its text, and the search box took the text. A reader who opens
  the chooser, goes straight to Create or Quick and starts typing on a slow tablet meets the
  same beat.
- **The twin.** The Counter dialog never had it: B17 (2026-09-14) hides its search row off the
  Choose tab, since the search filters only that list, and a hidden box cannot take the caret.
  That fix reached one dialog of two, the map's commonest pattern.
- **Fix** (features/choose-create-line-type.js): the chooser's search row shows on Choose only,
  as the Counter dialog's does (the inert box on Create and Quick goes with it); and the deferred
  focus yields when another field of the dialog already holds the caret or Choose is no longer
  the tab showing, the rule counter.js's `focusCreateName` has had since 2026-09-12.
- **Pinned** by chooser-focus.spec.js: open, switch tab and focus a field in one evaluate so the
  beat fires after; on the old code the Create and Quick cases failed every time. A third case
  keeps the intended behaviour (alone, the search box does get the caret) and a fourth records
  the Counter dialog's row hiding and the chooser's parity. The water-field test itself passed
  40 of 40 at 4 workers before the fix, which is why the row waited for a trace: the ordering
  the flake needs comes from load, not from repeats.

## test(lessons): the undo card's click waits for the sheet to stand still (FLAKE-START-UNDO, 2026-09-28)

Punch row FLAKE-START-UNDO, explained by the 2026-09-28 map (T01) and closed here. The tour
engine focuses the sheet onto a step's circles on a 60 ms timer after the step opens
(features/tutorial.js `focusOnZones`; a jump under Playwright, still 60 ms late). The spec's
`circle()` read the circle's screen point as soon as one existed, which is true at step entry,
and clicked 60 px above it. When the timer fired between the read and the click, the click
landed at a stale point, placed no mark, and the line stayed on "Click outside the circle first",
the row's exact symptom.

- **Fix**: one helper in lessons.spec.js, `viewStill(page)` (the view's zoom and pan unchanged
  for 700 ms), read by `circle()` before it returns and by the Fixing lesson's right-click
  site, which already had the same wait inline.
- **Run**: the Start-here test 20 of 20 at 4 workers, the row's own reproduction. No app code
  changed. FLAKE-WATER-FIELD stays open: reading its path found nothing deferred, so it waits
  for a trace from a failing run.

## fix(measure): the dashed band follows the mouse after the first click (MEASURE-BAND, 2026-09-28)

Punch row MEASURE-BAND, the 2026-09-27 map's N08. On a desktop, Measure drew its dashed band from
the first point to `state.mousePos` but the mousemove handler's re-render gate (app.js, "Canvas
mouse, wheel & touch handlers") listed every drawing tool except Measure, so nothing repainted
between the first click and the second: the band appeared only once the measure was done. The
mobile loupe never had the fault (its aim path re-renders itself).

- **Fix**: one branch in the gate, `TOOL.MEASURE` with a first point and no second, so the band
  and the moving crosshair follow the mouse the way every other rubber band does. Map item T16's
  tool-input table derives this branch when it lands.
- **Pinned** by measure-band.spec.js: after one click and a mouse move, the middle third of the
  segment on `#annCanvas` carries the band's yellow; run against main's app.js first, it read
  zero yellow pixels there.

## fix(duct): a ring of duct has a root, and a branch belongs to its tree's system on every surface (DUCT-TAP-LOOP, DUCT-RUN-SYSTEM, 2026-09-28)

Map item T02, two confirmed defects with one home, `ductChildLinks` in duct-model.js. Both new
duct-model.test.js cases were run against the previous file first and every assertion was wrong
there; nothing outside the model changed.

- **The loop (DUCT-TAP-LOOP).** Two runs drawn head to tail, each starting on the other (a ring of
  duct, or a main and a return traced back to its start), were each the other's child: the system
  had no root, so RTU-1 read 0 designed CFM, its Static path was null and the fittings walk laid two
  taps. The DS-DINING-ATTACH guard covered only runs that LEAVE one point. `breakTapLoops` now walks
  up from every run and, on a loop of any length, drops the link of the run nearest the equipment
  (`opts.equipmentPos`, the anchor the accumulation already orients by), else of the run drawn
  first; that run is the root. Every walker reads these links, and `inferAutoDuctFittings` now lays
  its taps from them too instead of asking the per-run rule, so one tap where there were two. A
  plain continuation (B starts on A's end, A's start off B) was never a loop and is unchanged. One
  edge, by design: the fittings reconcile has no unit position, so a ring whose unit sits at the
  second-drawn run's start breaks by draw order there and by the unit elsewhere.
- **The system rule (DUCT-RUN-SYSTEM's code half).** Designed CFM and the static path keyed a tree
  by its ROOT's system; flex, the device system and the draft's scope read each run's own. A branch
  traced with no group lit off an RTU main counted in RTU's designed air while its flex drop filed
  under "No system" on the Duct Schedule and its device read no system. One rule now,
  `ductRunSystems(runs, opts)` (a Map) and `ductRunSystemId(runId, runs, opts)`: a run's system is
  its tree's root's, else its own, else null. `tallyFlexDrops`, `ductDeviceSystemId` and
  `ductDraftRemainingCfm`'s scope read it (the draft's network includes the draft, so a branch off
  the main being traced is in the main's scope). A branch with its own system under a root that has
  none keeps its own.
- **Not in this change.** The product half of DUCT-RUN-SYSTEM (how a run's system is set after the
  fact; the first-run toast still names an assignment no surface can make) stays on the punch list.
  The water model has the same loop and waits on the water tap decision (map T05).
- **Checked.** duct-model.test.js 138 of 138; the sixteen duct specs and course-hvac.spec.js, 135
  of 135; the HVAC tour and the duct lesson in tutorial.spec.js and lessons.spec.js. `npm run check`.

## docs(map): the decomposition map, read again at 65f712f (2026-09-28)

The 2026-09-27 map's first eight items landed inside a day (S02 to S08: the XSS sweep, CI on
main, specs from a worktree, the one bundle builder, the Esc stack, the tour restart, the one
mark predicate), so the map was read again at `65f712f`, the same way: `npm run build:projectmap`
for the skeleton, eight agents one per area, each re-resolving every file:line the old map cited
(they had all drifted in the churned files), refuting its own findings and listing what it
dropped. The orchestrator re-ran four things: the idb.js eviction (node, fake-indexeddb, three
shapes), the duct system rule and the head-to-tail tap loop (node), the water tap rule's
candidates against the plumbing tour's own geometry (node over a scratch copy), and the
spec-copy counts. About 1.6M subagent tokens, 266 tool calls, 7 to 14 minutes in parallel.

- **What changed.** Seven of 26 items landed. app.js's input sections had zero changed lines.
  The growth is the tour engine: of features/tutorial.js's +444, about 315 is engine and 129 is
  cards. Quick Keys grew a pure model the right way. The three areas with no commits (duct, save
  engine, rasters) still gave two confirmed defects the old map had carried as "read": the
  idb.js eviction and the duct system rule.
- **The shortlist** is 28 items, T01 to T28, defects first: the undo-card flake explained (a
  60 ms focus timer the spec reads ahead of), the duct loop and system rule (one home,
  `ductChildLinks`), the idb re-put, a quoted chip that lost its control on ten cards (the XSS
  sweep's ripple), then two decisions (the water tap rule, now a table of every candidate run
  against the tour; the trade resolver), the ratchets, the pins, the dedupes and the moves.
  Yields re-estimated at HEAD: tour-geometry.js is now about 250 pure lines, the spec migration
  about 850, the Bid Check gate about 65.
- **Defects** Q01 to Q24, five confirmed by running code, nine of the old map's fixed.
- **Punch list.** The four rows that pointed into the map (DUCT-RUN-SYSTEM, WATER-TAP,
  TRADE-DEFAULT, MAP-PERMS) point at the new anchors; DUCT-TAP-LOOP and FLAKE-START-UNDO gain
  theirs; ICON-STORE says "replaces", which is what the code does; MEASURE-BAND is the row the
  old map's N08 never had.
- **Blind spots** gained four: a registry name read by string (report.js's `appRollup` and
  `appBuild`) never enters the graph, so the skeleton called four live seams dead; dead exports
  of pure modules are invisible; styles.css is not read; the 8-line near-duplicate floor hides
  the one-line copies that drift fastest.

## docs: the hand-kept lists caught up to main at 79c06c1 (2026-09-28)

A read of AGENTS.md, ARCHITECTURE.md, RECONSTITUTE.md and SUPABASE_SETUP.md against the code
after the 67 PRs since #216 (the map refresh, the card pass, the tester dossiers, the Learn
work, the R-series splits). Every PR had kept its own entry and its Files-table row, so what
had drifted was the lists nobody owns: the ones `npm run check` does not generate.

- **AGENTS.md.** The pure-module load order named 19 of the 33 scripts before app.js, in an
  order the shell left behind (constants.js loads after the draw seams now); it is the tag
  order, every file named once, one clause each. `HOTKEYS` and `nextRecentColors` were still
  "in constants.js" in three places (split out to hotkeys.js and recent-colors.js on
  2026-07-30). The G (Ghost) key was missing from the hotkey list. app.js was "~8.6k lines"
  in three places (7,066 today). The unit-test list named 14 of the 44 files; it now says
  how the files are laid out and names only the ones with a dependency or a contract. The
  Edge Function list lacked `import-takeoff`. Seven device keys the code writes were not in
  Persisted settings (`clickcount-course-done`, `clickcount-tour-blank-step`,
  `clickcount-tour-done-blank`, `clickcount-save-error`, `clickcount-signout-broadcast`,
  `showScaleRefLine`, the legacy `takeoff-state`). The doc map gains TAKEOFF_IMPORT.md,
  JOURNEY-MAP.md, `journeys/plans/` and the four product-copy files, so an agent knows
  which are instructions and which are not.
- **ARCHITECTURE.md.** The same two line-count and two constants.js pointers.
- **RECONSTITUTE.md** (last touched 2026-07-17). The annotation shape gained `roomBoxes`,
  `ghosts`, `ductRuns` and `ductFittings` and now points at annotation-model.js, where
  `makeAnnotations` lives; a page carries `bakeFrame`; the tool enum's six newer tools are
  named; the app is three trades, not "plumbing/construction"; the palette's optional trade
  fields are named as a rule with the list left in AGENTS.md.
- **The Macros marker** in app/index.html and scripts/build-macros.js said "edit HOTKEYS in
  constants.js"; it says hotkeys.js. `npm run build:sw` restamped for the shell change.
- **SUPABASE_SETUP.md** deploy list gains `import-takeoff`.
- Not touched: DECOMPOSITION_MAP.md (read at 3eb45a9; S01 to S08 already carry their
  landed notes and nothing from S09 on has landed), PUNCHLIST.md (every row checked against
  the code, all still open).

## fix(tour): the ring follows the Create Line Type form, and the card keeps off the + Add it lights (2026-09-28)

wendi, on the blank-sheet tour's line type card: "have not named the line or picked a color but
create line type is already highlighted, making the rest greyed out. confusing". Two faults on one
card.

- **The ring was a step ahead.** The card's target was the Create Line Type button from the moment
  the dialog opened, so the Name field its second line asks for was dimmed with the rest. The
  tourKit has `lineTypeFormTargets(nameRe)`, the twin of `counterFormTargets`: Name until it reads
  what the card says to type, then the button, and + Add while the form is not up. Four cards used
  the fixed target and now use it: the blank tour's `linetype` (Pipe), the plumbing course's hot
  water return (HWR), the electrical course's `homerun` (HR) and `feeder` (2in EMT). The electrical
  tour's line type card already walked its form this way.
- **The card sat on the button it lit.** A step with circles on the sheet takes the first corner
  clear of them, and the lit control was only weighed against that corner when the step named
  OTHER controls on screen. With + Add the only one, the card took the bottom-left corner, over
  the sidebar and over + Add (1280 x 720, in a plain walk and after a jump). features/tutorial.js
  now weighs the lit control whenever the circles picked the corner; the card takes the corner
  that covers no control and the sheet pans its circles clear, as it already did elsewhere.

Pinned by tutorial.spec.js "the line type card lights + Add, then Name until it reads Pipe, then
Create Line Type", at 1280 x 720. The colour row stays dimmed while Name is lit, as the symbol and
colour do on the counter cards: picking one is optional, and the ring names the one thing that
moves the step on.
## fix(tour): a card lights a control where it shows, never under a dialog's Save row (2026-09-28)

Wendi, on the blank-sheet tour's close step: "this button doesn't exist where highlighted, have to
scroll down which is confusing". The card says to click Close project in Project Settings. The
ring was drawn over the left end of the Save row and the link itself was out of sight under it.

- **Cause.** Project Settings' Save row sticks to the foot of the dialog (`.settings-actions`,
  `position: sticky`). The engine's `seen()` asked only whether the control's centre was inside
  the scrolling box, which it was, so nothing scrolled. When it did scroll, it asked for the
  nearest edge, which is the edge the Save row covers.
- **Fix** (features/tutorial.js). `seen()` also asks what is on top at the control's centre
  (`underStickyRow`): a sticky row that does not hold the control means it does not show. And a
  scroll to the nearest edge that leaves the control unseen is followed by one to the middle of
  the panel. This is the engine, so every tour, lesson and course card gets it.
- **Pinned** by tutorial.spec.js, "the close step lights Close project where it shows, clear of
  the Save row", at 1280 x 720 and at Wendi's 1707 x 916: the link is the element on top, the
  ring is around it and above the Save row, and the click closes the sheet. Both fail on the old
  engine.

## fix(tour): the Room Sizer cards name the dialog's fields, top to bottom (2026-09-28)

A tester on the blank-sheet tour's Room Sizer card: "confusing as the fields are not named
'name' and 'ceiling', also better flow if they are in order". The card said "In Name, type
Office. In Ceiling, type 9." The dialog's fields are Ceiling height and Add new room, in that
order, and the card lit Apply the whole time the dialog was open.

- **The blank-sheet tour** (features/tour-blank.js `room`): one line per field, in the dialog's
  order and by its label, each a pointer that lights its field: Ceiling height, then Add new
  room, then Apply. The ring follows the reader: the first empty field, then Apply.
- **The HVAC tour** (features/tutorial.js `room`) had the same fault, on the owner's list with
  "reorder" recommended: it asked for Room type first, the dialog's last field. It reads Ceiling
  height, Deck height, Room type now, and the ring goes in that order.
- The HVAC course's room cards already named the fields in order. No check changed.

Walked on screen at 1280 x 720 in both tours: every chip live, neither card scrolls, and the
ring moved field by field to Apply as each was filled.

## fix(tour): the blank-sheet tour's Move card says what Move does, in plain words (2026-09-28)

Reported by an estimator on 2026-09-28: the card's language was confusing. It opened on a name
for the tool nobody uses ("the resting tool, the one that is on when no other is"), put a gloss
inside a clause inside a sentence ("it drags a mark, a thing you placed on the sheet, that sits
in the wrong place"), and ended "brings you back here from any tool", where "here" was the tool,
not the card or the place on the sheet.

- **What it does comes first.** "Move slides the sheet, so you can look at another part of it."
  Then the two steps, then one fact a line: the wheel zooms, Esc puts any tool down and gives
  Move back, Move also slides a mark. "Resting tool" is gone from the card and from the Learn
  guide's word list (the **Move** entry).
- **The tablet card** got the same opening and the same last line, and "Put one finger on the
  sheet and slide it a little" for "Drag the sheet a little with one finger".
- Wording only: the step's check, target and do-it-for-me action are unchanged. The card is
  413 px tall on a laptop (363 px on a tablet) and does not scroll. `mark` is still glossed on
  this card, so scripts/score-courses.js's `FIRST_USE` table is unchanged.


## fix(tour): the Move card holds for Next once the drag passes it (TOUR-MOVE-HOLD, 2026-09-28)

The follow-up TOUR-MOVE-GLIDE left open, taken the same day on the owner's go ("if you think you
can fix it now"). After the reader's drag the Move card moved on 0.9 seconds later, so the two
lines under its steps (the mouse wheel zooms; Esc brings you back from any tool) were gone
before they were read. The card is now `hold: true`, as the Measure card before it is: the
drag shows ✓ Done and lights Next, and the reader moves on.

- **Only this card.** The card pass left the blank tour's other closing tips under their steps
  on purpose (CARD-PASS.md "Still to do": an answer on each of 37 cards is about thirty clicks
  of Next). The Esc line is the one the rest of the tour leans on, so this card pays the click.
- **The same question stays open elsewhere**: the plumbing tour's `wsfu` card and the
  electrical course's `circuits/load` are rows on the owner's list (CARD-REVIEW-OWNERS-LIST.md).
- **Pinned** by the TOUR-MOVE-GLIDE tests in tutorial.spec.js, which now want the card still on
  Move two seconds after the drag, done, with the Esc line on it, until Next is clicked.

## feat(quick-keys): one armed key and one searched list, in place of ten dropdowns (QUICK-KEYS-PICK, 2026-09-28)

Reported by the owner on 2026-09-28 with a screenshot of the blank-sheet tour's quick keys card:
"this sucks". The dialog was ten rows, each a native dropdown of the whole palette in palette
order, under a search box that filtered the ten dropdowns unseen: typing changed nothing on
screen. The list had no colour, no symbol and no count, showed two counters named "Gate Valve" as
the same row twice, and did not say what was already on a key. Ten keys were ten trips through it.

Two mockups were drawn before the build. The first kept the ten rows and gave each its own
searchable list; it was set aside because ten keys were still thirty actions, the search word was
thrown away after each key, and a list dropped from row 9 ran off a laptop screen.

- **One armed key, one list.** The strip at the top is the number row, one key lit. Under the
  search is every counter and line type. A click on a row, or Enter, puts it on the lit key and
  the next empty key lights (wrapping past 0; with all ten held it stays put). The dialog opens on
  the first empty key. A click on a key lights it; on a key, ← → move and Delete clears.
- **The search word is kept**, selected so the next word replaces it, and the lit row moves to the
  first match not yet on a key: "sk", Enter, Enter, Enter puts SK-1, SK-2 and SK-3 on three keys.
- **Loose matching, ranked.** Every typed word must be in the name, read without case, spaces or
  hyphens ("wc1" finds WC-1, "valve ball" finds Ball Valve 1). A name that starts with what was
  typed comes first, then a name with a word that starts with it, then the rest; ties go to the
  more used item, then to palette order.
- **Rows that can be told apart.** The counter's own symbol in its colour (a colour bar for a line
  type), the sidebar's own number (a counter's total with repeats, a line type's footage), and
  the badge of the key it is on. With no search the items the project has placed come first, most
  used on top; the rest keep palette order. A held key wears its counter's symbol.
- **An item sits on one key.** Picking one that is already on another key moves it. (Two keys on
  one item was legal and pointless.)
- **The card never scrolls.** The list takes the height that is left and scrolls alone, so Done
  is on screen on a phone, where the strip wraps to two rows of five. A finger does not get the
  caret on open, so the on-screen keyboard does not cover the list.
- The order, the matching and the armed key are a pure module, **quick-keys-model.js**
  (`window.QuickKeysModel`), with quick-keys-model.test.js (14 cases).
- **The cards that teach it** say what is now on screen: "Click key 1 at the top, then click FD-1
  in the list" (the blank-sheet tour, the Counting lesson, the plumbing and electrical courses).
  They name the key to click because a signed-in reader's Artboard may already hold key 1, and
  then another key is the one lit. Their checks read the bindings and did not change.
- Specs: quick-keys.spec.js drives the rows and the keys (the dropdown test became the list test,
  plus placed-first order and the phone card); lessons.spec.js picks rows, and its wrong-pick case
  now ends with the reader's counter on key 2 and the next card saying "Press 2".
- The guide (working-faster-with-the-keyboard) describes the new dialog; its picture is re-shot.

## fix(tour): the Move card waits for the reader's own drag (TOUR-MOVE-GLIDE, 2026-09-28)

Reported by wendi on 2026-09-28, on the blank-sheet tour's card 4 of 37, Header: Move: it
"briefly showed this step and then moved to the next one without me clicking anything".
Reproduced with the mouse parked: the card opened, and 1.8 seconds later the tour was on the
counter card.

- **The cause.** The Move card passes when the view has changed from where the card found it.
  The Measure card before it zooms the sheet onto its two circles (2.7x at 1280 x 720), and
  since the card review (#270, rule 10, "it moves gently") the engine glides back out to the
  whole sheet over 2.6 seconds as the next card opens. The card took its starting view on its
  first check, before the glide's first frame, so the glide itself read as the drag; 0.9
  seconds after that the engine moved on. Before #270 the view jumped in one move, ahead of
  that first check.
- **Why no spec saw it.** The glide is off under `navigator.webdriver` (and for a device set
  to reduce motion): every Playwright run gets the jump.
- **The fix.** `App.tourKit.gliding()` (features/tutorial.js) says the engine is moving the
  sheet itself. The Move check (features/tour-blank.js) takes no starting view and passes
  nothing while it is; the Zoom check does the same. Both now take their starting view each
  time the card opens going forward (`onEnter`), not once per tour: on a monitor large enough
  that Measure needs no zoom, Back to Measure and Next again passed Move on the first visit's
  view.
- **No other card.** No lesson, course or trade-tour check reads the pan or the zoom.
- **Pinned** by two tests in tutorial.spec.js, "Every button, on a blank sheet". The first turns
  the glide on (it sets `navigator.webdriver` false), parks the mouse for 4.6 seconds and wants
  the card still there and not done, then drags and wants the counter card. The second walks
  the second visit at 2800 x 1700. Each was run with its own fix reverted alone and failed.
- **Left for the owner:** after a real drag the card still moves on 0.9 seconds later, so its
  two closing lines (the wheel, Esc) are barely read. Holding it for Next, as Measure does, is
  the same question the owner's list asks of `wsfu` and `circuits/load`.

## feat(settings): a project is renamed from Project Settings (PROJECT-RENAME, 2026-09-28)

Reported by an estimator on 2026-09-28: "I am not finding where to rename a project under
project settings". It was not there. The name was read-only text under the dialog's title, and
its one door was the Project name field inside the Save dialog, behind Save Changes, which
nothing on the card pointed at.

- **The name line is the control.** Under the title the name is followed by **Rename** (or
  **Name this project** while the bid is still Untitled). A click turns the name into a field in
  place, with **Save** beside it: Enter or a click away keeps the name, Esc puts the old one
  back and leaves the dialog open (the field stops the key before the Esc ladder sees it). No new
  row, so the card is no taller.
- **One writer**, `App.renameProject(name)` in features/project-settings.js: spaces folded and
  trimmed, 120 characters at most, an empty field keeps the old name. It sets
  `state.currentProjectName`, marks the project dirty and redraws, so the header bid chip, the
  status bar, the recent-bids list and the export file names follow at once, and the next
  autosave's update writes `name` to the project row. Nothing new talks to the cloud.
- **Who is not offered it:** nothing open (no name line), a view link, a viewer who cannot check
  out, and a sample plan. A viewer who can check out sees Rename and is told to check out first.
- **A sample plan's name is kept for it.** A tour or lesson finds its sheets by the project's name
  (tutorial.js `TEACHING_SETS`) and resets a project that carries one, so a project may not be
  renamed to `sample-plan`, `sample-lessons` and the rest; the card says so.
- **A second door:** the header bid menu lists **Rename this bid…** under the open bid
  (`App.openProjectRename`), which opens Project Settings with the name already a field.
- The Save dialog's name field is unchanged. The Learn cards do not teach renaming a project, so
  no card changed; the Preparing a plan set guide says where it is.

Spec: [project-rename.spec.js](project-rename.spec.js), nine tests (the rename and every place
the name is read, the autosave's PATCH carrying the name, Enter / Esc / a click away / Save, the Untitled wording, signed out, who may not, the kept names, the bid menu's door, a
phone). Not walked against the live cloud: this checkout has no test account configured.

## feat(learn): the card pass: the six fixes, then every card one at a time (2026-09-28)

The card review left six fixes and a list for Will. He said to make the six, then to go through
every card alone and ask of each whether it is the best we can do. The hand-off, with what was
done and what is left, is [CARD-PASS.md](journeys/plans/CARD-PASS.md).

- **The six.** The plumbing tour has a Bid Check card that reads its two warnings (the ×3 zone
  made the 1in branch too small; the tour drew no hot water). The electrical course's homerun and
  feeder steps want the run finished. Each course's Chapter 0 walks the screen one area per card,
  and its "how cards work" card is gone. A question card shows its own answer. Number-key cards
  are left out on a tablet. The HVAC tour no longer quotes a CFM the screen contradicts.
- **A card says what you made, once you have made it.** A step's `answer` takes the place of its
  task when the check passes, and the card waits for Next. Text that used to run on under the
  steps is the answer now, so a card is as long as the work in hand; text a reader needs to do
  the step (a gloss, how to read a row, why 8.5 ft) comes ahead of the steps. With `answerWaits`
  the answer waits for the step's dialog to close. An answered step stays done for the visit.
- **Long cards.** The plumbing tour's size card and the HVAC tour's duct card are three states
  each. A card past 700 characters is 470 px wide, past 1,200, 560 px. The electrical course's
  one-line card is two cards. Nothing scrolls at 1280 x 720.
- **Touch.** "Click" reads "Tap" in a card and its status line. A trace ends at Finish, a duct
  run at Finish Duct Run, a size opens from Size…; the key is the aside. A long press is named
  where a right-click was. Working faster sends a tablet to the gear beside a list.
- **What the card names is on screen.** Bid Check cards scroll their rows up the sidebar and light
  them. The sheet's ring is clipped to the sheet. The undo card keeps off Undo, the trace card
  off Finish, the layer card off the show-all button. Sheets' opening card is two states, and its
  own button goes once the Trim dialog is up.
- **Wrong, and fixed.** Three cards had the page badge backwards (a yellow number is a scale, a
  yellow outline is marks). No Set Scale card asks for the tab the dialog already opens on.
  Start here's sidebar card follows the sidebar's order.
- **For whoever goes on.** `node scripts/card-walk.js` walks any entry and prints each card with
  its chips, lit box and size; specs wait for a step with `stepTo(page, id)` (spec-helpers.js).

## feat(learn): the card review: ten rules, every card held to them, and the engine they needed (2026-09-27)

Will walked lesson 0 card by card and found the same kinds of fault on each. The rules he was
applying are written down ([CARD-REVIEW.md](journeys/plans/CARD-REVIEW.md)), and twelve agents
held every tour, lesson and course card to them, in the app. What they could not change without
changing what is taught is [the owner's list](journeys/plans/CARD-REVIEW-OWNERS-LIST.md), 106
lines, none of them done.

- **Start here, rewritten by hand.** Eight cards. The open card is "CountTooling is a takeoff
  tool." and its one button (outlined in the accent, filled on hover); no "Waiting for you…", no
  "click the button below". The header, sidebar and footer cards no longer repeat their titles.
  The click card teaches undo: a mark outside the circle, the reader's own undo key (or Undo on
  touch), then the mark that counts, with the undos left repeated on the card's line. The empty
  canvas card reads "What is CountTooling?".
- **A chip knows its control.** `[[Set Scale]]` wears the control's icon and a click lights the
  control. Among controls that share a name it takes the one the step lights, then one in the open
  dialog, then one in the same section. A control not on screen yet wears its icon and takes no
  click. `[[⋯]]` reads "••• More". A button's badge or parenthesis does not hide it from its chip.
  Next, Back, Show me where and Skip this step on a card are the card's own.
- **A sidebar section in capitals** (PAGES, BID CHECK…) is set in the sidebar heading's style and
  lights its heading. **A pointer**, `{{turns the pages|.page-nav}}`, is a chip with the card's own
  words that lights what the selector names. **`lightAll`** lights the box around every target.
- **The light glows as it lands** (a wash, a halo and a ripple, 2.3 s, once), and **the sheet
  glides** to a step's targets and back out (2.6 s, ended by the reader's own wheel or click; a
  spec and a reduce-motion device get the jump). The card drags by its whole top. ✓ Done sits in
  the Back / Next row. The card's body is written only when it changes.
- **`opener` / `openerTitle`** on a lesson or chapter: the open card's own text, in place of the
  intro the Learn row already shows. Every lesson and chapter has one.
- **The language check** reads a card's title and a chapter's opener, and a pointer as its words.
- **Faults on the live site, fixed on the cards:** the three tours' done cards sent the reader to
  an Upload PDF button that is hidden while a plan is open, and to a Help → Guides that does not
  exist; the electrical tour said the footer shows the drop (it is the status bar); the HVAC tour's
  "click Everything" cannot be done on a one-sheet set; the HVAC course said the Duct dialog
  "starts at 24x12 anyway" (it does not, and the step could become impossible); the Measuring
  lesson named a Snap button that shows only once a line tool is armed; "Press Enter" steps
  vanished on touch and left no way to finish a run.
- **features/zoom-rail.js:** a click on a lesson's card leaves the rail open (a chip's click closed
  it and un-did the Working faster lesson's step).
- No number, code citation or trade fact changed. One reading is written as the screen shows it
  (24.44 ft, where the blank-sheet tour said 24'-5"). sw.js restamped.

## revert(water): the sibling guard on water runs, which broke the plumbing tour (WATER-TAP, 2026-09-27)

## fix(model): one mark-presence predicate; a duct-only takeoff comes back (REAPPLY-DUCT, 2026-09-27)

A signed-out HVAC takeoff whose only marks were duct runs was not put back when the same PDF was
uploaded again: the re-apply check in features/pdf-intake.js kept its own list of what counts as
a mark, and duct runs were not on it (DECOMPOSITION_MAP S08, defect N12). Reproduced first in
pdf-upload.spec.js, both ways: trace one run, Close project, upload the PDF again; and a
data-only backup after a reload. Both came back with no runs.

- **One table.** annotation-model.js `ANNOTATION_KINDS` classifies every key `makeAnnotations()`
  returns once: a `mark` (it counts), a `placement` (the legend box, a ghost Typical) or
  `derived` (duct fittings, rebuilt from their runs). `countAnnotationMarks(ann, opts)` reads it,
  with `{ zones, ghosts, fittings }` for the callers that differ. `pageHasAnyAnnotations`,
  `projectHasAnyCanvasMarkup` and `countCanvasMarks` (moved out of app.js, still
  `App.countCanvasMarks`) all use it.
- **What each caller counts now.** The re-apply counts marks, zones and ghosts, on both sides:
  the backup it might put back, and the pages it must not overwrite. The pages badge, the hide
  unmarked sheets filter, Shift+arrow sheet jumps and every `projectHasAnyCanvasMarkup` gate are
  unchanged, except that a counter whose last marker was deleted no longer marks its sheet. The
  Clear Page confirm and the layer details dialog now count multiply and scale zones among the
  marks, since Clear Page removes them too.
- **The pin.** annotation-model.test.js walks `makeAnnotations()`'s keys and fails by name on
  one the table does not classify, so the next annotation kind is caught the day it is added.

## fix(tour): a tour that starts stops the one running (TOUR-RESTART, 2026-09-27)

Punch row TOUR-RESTART, [DECOMPOSITION_MAP.md](DECOMPOSITION_MAP.md) S07, defect N11. The tour
overlay takes no pointer events, so Learn's tour buttons and rows, Project Settings → Help and the
empty-canvas links stay reachable while a tour, lesson or course chapter runs. Starting one there
never stopped the one running, so its clean-up never ran. Reproduced first, in
[tour-restart.spec.js](tour-restart.spec.js), before the fix: mid-way through the Measuring lesson
with Snap turned on, the plumbing tour from Learn left Snap on until the next load; the Organizing
lesson's sidebar filter stayed on "this sheet" when a Learn row started another lesson; and no
`left` event was logged for the tour that was replaced.

- **features/tutorial.js `startTutorial`**: if a tour is running, it is stopped as left, not
  finished, before the new one starts (after the cloud-project refusal, so a refused start leaves
  the running tour alone). Its `onStop` runs: a lesson's `restoreDevice` puts Snap, the sidebar
  filter and the search words back; a tour types its search words back; the blank tour sweeps its
  palette and keeps its saved step. Its `tour_step` `left` event is logged. `stopTutorial` takes a
  `{ switching }` option for this stop, which skips `retryDeferredRestorePrompt`: a deferred
  "Project from Last Session" offer keeps waiting for the stop that really ends teaching.
  `App.stopTutorial` stays `(finished)`. Starting the same tour again starts it over at its first
  step.
- **features/lessons.js**: `beginTeaching` (the per-run flags and `rememberDevice`) moved from
  `startLesson` and the course runner's `start` into each lesson's and chapter's `onStart`. It used
  to run before `startTutorial`, so with the stop in place the order was remember (kept the old
  snapshot), stop (restored it and dropped it), and the new lesson ran with no snapshot at all:
  its Snap stayed on after it stopped. Now the order is stop, restore, remember, so the snapshot is
  always the reader's own. A start the engine refuses no longer leaves a snapshot behind.
- **Spec**: [tour-restart.spec.js](tour-restart.spec.js), three cases: a trade tour over a lesson
  (Snap back, the reader's search word held by the tour and typed back when it stops, the `left`
  event); a lesson over a lesson (the first one's filter back, and the second one's stop hands back
  the reader's Snap and filter); the same tour again from Project Settings (starts over, one `left`,
  one search snapshot).

## fix(xss): a colour, an icon path, a viewBox or a count from a project is text on every surface (XSS-COLOR, 2026-09-27)

The decomposition map's S02 / N02. MAP-XSS escaped nine surfaces and missed four: a group's
colour in the groups list, a line's colour in the Lines list, a counter's colour, icon path and
viewBox in the Counter chooser, and a room's colour and id in the room picker. Each goes through
`App.escapeHtml` now (`escapeHtmlText` in room-sizer.js), the helper MAP-XSS used.

Two passes had missed sites, so this one read every `innerHTML`, `outerHTML`,
`insertAdjacentHTML` and `document.write` in app.js, report.js, the root modules and
features/*.js, and every function that builds markup for them. It found more of the same class:

- **The printed report** (report.js, also the bundled PDF's report page): the line-type and room
  swatches wrote their colour raw, and each counter's icon went through `iconSvgHtml` raw.
- **A project's custom icons.** A loaded or imported project's `customIconPaths` join the user's
  own icons, and `iconVbFor` answers with their viewBox for any path they name. So a viewBox
  was attacker text in the header and sidebar counter buttons, the counters list, the chain
  palette, Manage Icons, the Quick Count panel, Palette Insights and every icon grid.
- **icon-render.js now escapes the path, viewBox, colour, title and set heading itself.** It
  uses format.js's `escapeHtml`, read by bare name at call time, so every picker grid and the
  report are covered in one place.
- **Zone multipliers.** Counts sum the multiplier, so a string multiplier became a string count
  in the counters list and chooser badges and in the report. `getMultiplyZoneForPoint/Line`
  (geometry.js) now read anything that is not a finite number ≥ 1 as 1, the rule
  `ductZoneMultiplier` already had. The badges and report cells are escaped as well.
- **A few more fields:**
  - a circuit group's load in the groups list and the report;
  - a line's drop units and its closed-area unit in the Lines list;
  - a ghost's label in its menu;
  - the chain palette's icon path;
  - Palette Insights' colour and icon (read from other saved projects);
  - the text of a load error.
- **A string drop no longer turns a length into a string** (`lineRealWorldLength` coerces it).
- **Tour card links.** tutorial.js's step-body escaper skipped quotes, and a lesson can put a
  project's counter name in a body whose `[label](/path)` link is copied into `href`. It uses
  the canonical escaper now.

Validation at the source was considered and not added. There is no single intake: two
hydrators, plus the artboard seed, Load saved artboard, Palette Insights and undo. And the app
keeps uploaded SVG path data verbatim and takes colours from several pickers, so a strict
grammar could rewrite or drop a legitimate saved icon or colour. The multiplier and drop
coercions are made where the value is read, not at load, and change nothing the app itself
writes.

Pinned by choose-create-line-type.spec.js. "XSS-COLOR" drives the four surfaces and the drop
unit with inert hostile values: an attribute that sets `data-xss`, or a `<b data-xss>`. It
asserts no such element exists on the page and each value reads back whole as its attribute.
Each surface's fix was reverted on its own and the test failed each time. "XSS-COLOR sweep"
does the same for a project custom icon, a junk multiplier, a circuit load and the parsed
printed report, and fails on main's code. icon-render.test.js and geometry.test.js pin the
builders and the multiplier rule in node.

## fix(water): two runs that leave one point are siblings, not each other's branch (WATER-TAP, 2026-09-27)

#262 gave `waterChildLinks` the guard duct's tap rule has: two runs that leave one point are
siblings, neither the other's branch. It fixed the double count it was written for and broke the
plumbing tour on main: four cases of tutorial.spec.js failed, in CI and on the next pull request.

- **Why.** The tour's size step traces the cold main from the riser at the first lavatory, the
  point the chained lavatory branch also starts at, and the card reads the branch's 4.5 WSFU on the
  main. Under the old rule the two runs were each other's child, and the main, which has no
  fixtures of its own, carried the branch's load. With the guard they are siblings, the main
  carries nothing, no size is suggested, and the step cannot be done.
- **What it shows.** The double count and the tour's reading come from the same link. Duct knows
  which end is upstream because a run starts at its unit; water has no source, so for two runs off
  one point the model cannot tell a feeder from a sibling. That is a decision before it is a fix.
- **The miss.** The fix was merged on the water specs and the node tests. tutorial.spec.js, which
  drives water sizing through the tour, was not run. WATER-TAP is open again and says so.

## chore(ci): main's CI finishes, e2e runs four ways, and specs run from a worktree (CI-MAIN, WORKTREE-SPECS, 2026-09-27)

On 2026-09-27 twenty CI runs on main were cancelled in a row, and 23 hand-written Playwright configs
were written so specs could run from a `.claude/worktrees/` copy. Both punch rows touch
`playwright.config.js`, so they landed together. [DECOMPOSITION_MAP.md](DECOMPOSITION_MAP.md) S03, S04.

- **Main is never cancelled.** `cancel-in-progress` was `true`, and every push to main shares one
  concurrency group, so each merge cancelled the run before it. It is now
  `${{ github.event_name == 'pull_request' }}`: a pull request's superseded run is still cancelled,
  main's run in progress finishes.
- **e2e in four shards.** A `--shard=N/4` matrix, `fail-fast: false`, one runner each with two
  workers, each shard with its own `config.local.js` stub, browser install and artifact name
  (`playwright-error-contexts-shard-N`). It was one job of 42 to 49 minutes. Shards split by FILE
  (`fullyParallel` is false), so the floor is the longest file, `tutorial.spec.js` at about 558 s,
  then `lessons.spec.js` at about 293 s; making those two parallel inside is a follow-up. Locally
  `--list` puts 251, 240, 242 and 241 of the 974 tests in the four shards; the workflow itself is
  unverified until its own first run.
- **One retry on CI** (was two): a failing 180 s course chapter ran three times.
- **Specs from a worktree.** `testIgnore: ['**/.claude/**']` matched a worktree's own path, so it
  found no specs. It is now a RegExp anchored to the config's own directory: the primary checkout
  still skips every sibling worktree, and a worktree finds its own specs. The port comes from
  `PW_PORT`, else 3456, else (inside `.claude/worktrees/`) a stable port hashed from the path, 3500
  to 3999, and a worktree never reuses a server already on its port. `BASE_URL` still wins.
  `playwright-config.test.js` (Node) compiles the config as if it lived in a primary checkout, a
  worktree and a path full of RegExp characters, and pins all of this and the retry count. From
  this PR's own worktree, plain `npx playwright test pdf-upload.spec.js` found and passed its 16
  tests; a copy of the config anchored to the primary checkout listed that checkout's 120 spec
  files and none of the 60 worktrees under its `.claude/`.
- **Deleted** `playwright.session.config.js` and `playwright.worktree.config.js`, committed by accident
  and headed "Temporary (untracked)". AGENTS.md gains "Specs from a worktree"; four plan-file lines
  that named the deleted config now say plain `npx playwright test`.

## fix(pdf-bundle): one bundle builder; notes and highlights pages on a one-sheet export (BUNDLE-ONE-SHEET, 2026-09-27)

Map item S05 (defects N03 and N10). Three defects in the notes and highlights bundles, all read in
code first. Each was pinned in [pdf-bundle.spec.js](pdf-bundle.spec.js) and seen to fail before
the fix.

- **One sheet, report off: the summary printed over the sheet.** The builders guessed whether
  they had a fresh document from `getNumberOfPages() > 1`, so an Export PDFs run with exactly one
  sheet drew the "Notes Summary" / "Highlights Summary" table on the sheet image. Both builders
  now take `doc = null` and make their own A4 page; a document they are given always gets a new
  page first. Each returns its doc.
- **A note or highlight on a layer that is not active opened a blank page.** The sidebar
  Highlight / Note Pages (PDF) buttons show when any layer has an item, but the bundles read the
  active layer only. The bundles now collect from **every layer**, to agree with the buttons and
  with the Summary (which has counted every layer since MAP-SUMMARY-LAYERS). Each crop is cut from
  its own layer's raster, so the item is in the picture.
- **The Highlights Summary ran off the page** past about 36 sheets. The one summary table,
  `addBundleSummary`, breaks onto a new A4 page for both kinds.
- **One builder.** [features/pdf-bundle.js](features/pdf-bundle.js) gains
  `collectBundleItems(kind, pageFilter)`, `cropSheetJpeg(sheetCanvas, rect, scale)` and
  `addBundleSummary(doc, title, countLabel, rows)`. Layouts are unchanged: notes fold under the
  summary on A4 pages, and each highlight gets a page sized to its crop.
- **The buttons left app.js.** The twin click handlers are gone from [app.js](app.js);
  [features/output.js](features/output.js) binds both buttons beside the code that shows them, to
  the new `App.openBundlePdf(kind)`. The toast text is unchanged.

---

## fix(esc): Esc closes the dialog on top, and a dialog opened over another paints over it (ESC-STACK, 2026-09-27)

The decomposition map's S06, with its defects N04 and N05, both read in code and not run until
now. Both reproduced in esc-ladder.spec.js before the fix:

- **N04.** With the colour picker open over its parent (the Counter dialog through the Quick Count
  swatch, Choose Line Type through its Quick tab swatch, the details dialog through its swatch),
  Esc closed the parent underneath and left the picker up. `handleEscape` found the top overlay,
  saw that it had a rung, and then walked `MODAL_RUNGS` in list order, where the parent came
  first.
- **N05.** The details dialog's "Custom Icons" label opened the tips dialog BEHIND it: both sat
  at z-index 200 and the tips come earlier in the page. `elementFromPoint` at the centre of the
  tips card found the details dialog.

The fix makes painted order the order dialogs were opened in. `showModal` gives an overlay opened
while another is up an inline z-index one above the highest visible overlay's, keeping the z it
was authored with (Save Status 210, the checkout recovery 220, the confirm 340, all inline) in
`data-stack-z`, and `hideModal` gives it back. A dialog already up is not raised again when it is
re-shown. The confirm is never counted, so it stays above everything. Only `.modal-overlay` takes
part: the toasts, the tour card and its overlay, the Chain, Drop and Highlights palettes and the
context menus keep their fixed z. The Modal Gallery's live open now goes through `showModal`, the
one place a dialog was shown by adding `visible` by hand.

`handleEscape` then dismisses the topmost overlay through its own closer. `MODAL_RUNGS` is gone:
its 36 plain-hide rows went (a plain hide is the default), and the 19 whose close does more than
hide (Save Status's Done, the restore offer's dismiss, the Scale dialog, the counter dialogs'
Cancels, the picker dropping its pending apply, the note, zone and room boxes, Line Properties,
auth, copy, prepare PDF, the view-link email, the layer details) joined the six in `CLOSERS`.

Pinned by five new cases in esc-ladder.spec.js: each of the three swatches, Esc closes the picker
and the parent stays; the tips paint on top of the details dialog and close first; and a dialog
raised over the picker gives back its authored z while a confirm opened over the stack paints
above it and takes the first Esc. esc-ladder.spec.js, esc-dialogs.spec.js, the modal and dialog
specs, mobile-touch, tutorial and lessons pass.

## docs(map): the decomposition map, read again at 3eb45a9 (2026-09-27)

The September 25 map's ranked list was empty: all 25 items had landed, and about 45 pull requests
had merged since. Eight agents, one per area, re-read the code against the measured skeleton
(`npm run build:projectmap`) and answered what is still open, what is new, and what to leave
alone. [DECOMPOSITION_MAP.md](DECOMPOSITION_MAP.md) is rewritten from their reports.

- **The refactors held.** `updateUIInner` is 314 lines (it was 592), the keydown handler 141,
  `app.js` 7,079 (it was 8,588). Nothing needs an emergency split.
- **A new ranked list, S01 to S26.** Defects first; then CI that finishes and specs that run from
  a worktree; then the pins; then the moves. The largest moves are the duct air layer (about
  1,180 lines), the trade tours out of the tour engine (about 770) and Learn's machinery out of
  lessons.js (about 390). The gesture core in app.js is still not ready, and the map says what it
  waits on.
- **Twenty-six defects**, two reproduced by running code and the rest read. Eight bugs have punch
  rows: WATER-TAP, XSS-COLOR, BUNDLE-ONE-SHEET, ESC-STACK, TOUR-RESTART, REAPPLY-DUCT, CI-MAIN,
  WORKTREE-SPECS. One new decision, TRADE-DEFAULT. DUCT-RUN-SYSTEM and MAP-PERMS gain what the
  agents found about them.
- No separate skeptic pass this time: each agent was told to refute its own findings. The map
  says which defects were run and which were only read.

## chore(visuals): the three films, the guide pictures and the spotlight frames, re-shot (2026-09-27)

A day of changes left every generated picture behind the app: the sheet legend's typeface, the
gears beside the sidebar titles, Start here and the Words search in Learn, the Summary counting
every layer, and the electrical tour's 2 #12 + G (EC-TOUR-WIRE, which this closes).

- **The films:** `npm run build:hero-video -- --film plumbing | electrical | hvac`, each with its
  poster, its chapters file and its two end-card images. The lengths are unchanged (47.0 s,
  79.1 s, 128.6 s), and each script's Bid Check guard passed.
- **The guide pictures:** `npm run build:screenshots`, all 51. The electrical Bid Check picture
  reads 2 #12 THHN + 1 #12 THHN G at 7.5%; the Learn menu shows Start here at row 0 and the search
  box.
- **The landing's spotlight frames:** `node scripts/build-screenshots.js --set spotlight`.
- Rendered with nothing else running on the machine, except the plumbing and HVAC films, which
  were rendered while one agent ran specs at one worker. Pictures are checked by eye, not by a
  test: the posters and a sample of the guide pictures were looked at.

## docs(rules): the seven lookups the dossiers left open, answered (2026-09-27)

The four dossiers left seven points open because nobody had read the source. They were looked
up the same day; what was read, and where, is in each file.

- **Table 604.5's manifold footnote: 50 ft and 35 psi**, read in the IPC 2021 as Colorado adopts
  it. The dossier had it right; the 60 ft remembered against it was wrong. In
  `plumb.water.fixture-supply-min`.
- **CPVC bores: the average bore**, like PEX: 0.469, 0.695, 0.901, 1.105, 1.309 and 1.716 in for
  1/2 to 2 in (they were the largest bore, 0.489 to 1.739). The outside diameters and minimum walls
  were read in Charlotte Pipe's FlowGuard Gold submittal; the wall tolerance in a secondary table of
  ASTM D2846. `water-model.js` `PIPE_ID_IN.cpvc` and `plumb.water.pipe-id` change together, so a
  CPVC run near the velocity cap may now be suggested one size larger.
- **IFGC 409.5, FDA Food Code 5-204.11, IPC 608:** the three citations the plumbing cards carry
  were confirmed (409.5 in the residential code's copy of it, G2420.5; 608.1 in the IPC 2021).
- **NEC 2023 700.12(C), Supply Duration:** the letter and title agree in two secondary sources;
  the paragraph itself is unread, and `elec.emergency.battery-duration` says so.
- **NFPA 96 10.4:** still unread in the standard. More secondary sources quote 10.4.1, 10.4.3,
  10.4.4 and 10.4.4.1 alike; the two hood rules stay `draft`, and RULEBOOK-SIGN is now only this.
- **Where the water rises (PC-REVIEW-9):** the card keeps its 4 ft as practice and an RFI, and adds
  that the service most often rises where it enters and runs above the ceiling, with a pipe down
  the wall at each fixture.
- **P-601's venting (PC-REVIEW-10):** the riser is a vertical wet vent (IPC 912.1.1): the water
  closet and the floor drain connect at the same level, the lavatory above, and the stack
  continues as the dry vent. Riser note 5 now names the method and says to verify it with the
  authority, since a public restroom is not plainly a bathroom group; the card says the same. The
  lesson set is regenerated, words only.
- **Punch list:** PC-TRADE and PT-TRADE are closed (the rules PR had done both), and so are
  PC-REVIEW and WATER-TABLES. `conduit-fill`'s example now reads 2 #12 THHN + 1 #12 G. sw.js
  restamped.

## fix(learn): Start here's open card says one thing: this is a sample, and nothing here touches your work (2026-09-27)

Will, 2026-09-27: the card repeated the line the reader had just read on the Learn row, and the rest
of it taught nothing about where things are. What the card is for is the promise that the lesson
runs on a sample plan and cannot affect anything else. So Start here's open card now reads: the
lesson runs on sample sheets, a small restaurant's plumbing plan, opened for you; nothing you do on
them touches your own projects; if a plan of yours is open, the app asks before it closes it; then
the one action. A lesson that gives an `opener` gets that card, with the generic closing paragraph
left out. The other lessons and the course chapters still open on their intro. sw.js restamped.

## docs(rules): one status for every settled rule, and the Measuring lesson's gas main (2026-09-27)

The three trades' dossiers were settled the same day by three hands, and they disagreed on what a
settled rule reads: the electrical ones turned `applied` with `used_by: [course]`, the plumbing and
HVAC ones stayed `draft` with the sign-off in their Verify paragraph.

- **One status.** The sixteen settled plumbing and HVAC rules a course card cites now read
  `applied`, `used_by: [course]`, the way the README defines a rule only a course teaches
  (`check-lesson-rules` holds the cards' numbers to them). Each keeps its sign-off sentence: settled
  by Claude on the owner's delegation, not checked against a printed book or a local amendment.
- **Still `draft`:** `plumb.gas.hood-shutoff` and `elec.hood.shunt-trip` (the NFPA 96 sub-section
  numbers, unread) and `plumb.hanger.steel` (settled, but no card teaches it, so nothing uses it).
  RULEBOOK-SIGN is rewritten to name only these.
- **The gas hanger card** no longer says its rule is a draft: Bid Check is quiet about the gas
  line because it does not read the gas hanger row yet.
- **The Measuring lesson** traced the whole gas main as "1-1/4in Gas", while P-101 prints two
  sizes along it and the plumbing course now traces each (PC-TRADE-4). The lesson's line type is
  now "Gas Pipe", and the trace card says the plan prints two sizes and a real bid traces each as
  its own line type. The trace, its feet (39.5) and its elbows are unchanged. sw.js restamped.

## fix(tour): one circuit's wire in the electrical tour, guide and film script (EC-TOUR-WIRE, 2026-09-27)

The electrical dossier settled R1 on 2026-09-27: a 120 V branch circuit is 2 #12 + 1 #12 G, the hot,
the neutral and the ground, not 3 #12 + G. The course took it that day. The five-minute tour, the
electrical takeoff guide, the landing's electrical film and its spotlight still taught three #12;
they teach two now. The figures the tour cards and the landing captions state were read off the
app with the new spec.

- **The tour** (features/tutorial.js, `ELECTRICAL_STEPS`). The `linetype` card has the reader type
  `2 #12 THHN + 1 #12 G` and reads it as two #12 wires, the live one and the neutral, and one
  ground. Its check wants two current-carrying #12 (written `2 #12` or `1 #12 + 1 #12 N`) and one
  #12 ground, so 3 #12 + G now holds the step with the hint "type 2 #12 THHN + 1 #12 G". The
  do-it-for-me action makes that type and its label reads 2 #12 + G. The `bidcheck` card's fill
  figure is 7.5%, the app's own number for 2 #12 + G in 3/4" EMT (it said 10%).
- **The guide** (content/guides/electrical-takeoff.md, rebuilt). The shorthand example is
  `2 #12 THHN + 1 #12 G` for one 120 V circuit, the illustrative roll-up is twice the green (314 ft
  of #12 against 157 ft of green), and the Bid Check picture's caption says 7.5%.
- **The film script** (scripts/build-hero-video.js, the electrical film). It types
  `2 #12 THHN + 1 #12 G` and the caption reads "List the wires one circuit carries: two #12
  conductors and a ground." The three circuits and their typed 6 A loads are unchanged. The
  `--chapters-only` pass passed the Bid Check guard (fill ok, voltage drop ok, every device
  reached) and rewrote img/hero-electrical.chapters.json and the two end-card images; the timings
  did not move.
- **The landing.** The spotlight seed (scripts/build-screenshots.js `electricalBase`) makes the
  same conduit, and the three electrical captions quote it: two #12 and a ground, three
  conductors a run; circuit 11's 59.49 ft of EMT carrying 118.98 ft of #12 THHN; fill 7.5%.
- **The conductor field's examples.** The Conductors placeholder (app/index.html) and the two
  hints under it (features/conductors.js) say `2 #12 THHN + 1 #12 G`.
- **Specs.** tutorial.spec.js pins the card's spec and its 7.5%, the line type's conductors, the
  Bid Check fill detail and the wire row at twice the green row; the PERSONA-PASS test holds a
  3 #12 + G type with the conductors hint.
- **Still to shoot** (PUNCHLIST EC-TOUR-WIRE): the electrical film's MP4 and poster, the guide's
  two electrical tour pictures and the three electrical spotlight frames. Also left: the conduit
  fill rule's own example in content/rules/electrical/conduit-fill.md, which another change was
  editing.

## docs(rules): the plumbing rules dossier settled (WATER-TABLES, RULEBOOK-SIGN plumbing, 2026-09-27)

Will delegated the plumbing rules dossier's questions to Claude. Every answer and its reason is in
the dossier's new "Settled 2026-09-27" log (journeys/plans/TESTER-DOSSIER-PLUMBING-RULES-2026-09-27.md).
Nobody opened a printed book: each rule signed says so in its Verify against your edition paragraph,
and the thirteen drafts stay `status: draft`, since `applied` means an app surface uses the rule.

- **Citations corrected.** The fixture supply minimums are IPC 604.5, Table 604.5 (604.4 is the flow
  rate table), in the rule, water-model.js, the two water feature comments, WATER-PLAN.md and the
  ARCHITECTURE.md row; WATER-PLAN's water service row now reads 603.1. The trap arm table is IPC
  909.1: both plumbing course cards and P-601's riser note 2 said Table 1002.2, the UPC's
  (samples/sample-lessons.pdf regenerated). Indirect waste cites 802.1.1 / 802.1.6 / 802.1.7 /
  802.3.1 (2021 numbering), the grease interceptor 1003.3.1, cleanouts 708.1.1 / .3 / .4, the vent
  terminal 903.1.1 / 903.1.2 (903.1 in 2018) and 903.5.
- **Values.** Drain slope gains its missing row: 1/4 in/ft upstream of a grease interceptor at any
  size (704.1). The building drain to sewer cleanout is "at the junction, or within 10 ft upstream"
  (708.1.3). Indirect waste gains the pot and dish sink, air gap or air break (802.1.7). The vent
  terminal's height above the roof is now the adopting jurisdiction's figure, not a number (the IPC
  prints a blank), with Colorado's 6 in as an amendment.
- **Gas hangers.** New draft rule `plumb.hanger.gas-steel`, IFGC Table 415.1 (6 / 8 / 10 ft by size,
  every floor vertical). The plumbing course's gas card names it and teaches 1 per 10 ft on the
  1-1/4 in black steel line (it taught 12 ft from IPC 308.5); its "do it for me" writes 10, and
  course-plumbing.spec.js pins it. `plumb.hanger.steel` is re-scoped to steel water and drainage
  pipe. SupportModel and Bid Check never read the steel rule, so no app behaviour changed.
- **Words.** The velocity rule says the IPC prints no limit and the UPC caps copper at the same
  8 / 5 fps (610.12, 2021), and tells the estimator to lower the hot cap above 140 °F. The demand
  curve says the app interpolates, not the code. PEX bores are named as Uponor's. The vent card's
  reveal says a foot above the roof is this job's number, from riser note 3.
- **Still open** (PUNCHLIST WATER-TABLES and RULEBOOK-SIGN): the CPVC bores (the tolerance-allowing
  basis is decided, the figures unread), Table 604.5's manifold footnote limits, and the NFPA 96
  sub-section numbers under 10.4.

## docs(course-electrical): the electrical dossier settled (EC-REVIEW, EC-TRADE, RULEBOOK-SIGN electrical, 2026-09-27)

Will delegated the electrical tester dossier's questions ("go through and answer all these
questions"). Claude decided them from the dossier's research and the model code text, applied them,
and logged each one in the dossier's new "Settled 2026-09-27" section. Nobody opened a printed code
book or a local amendment, and every signed rule says so.

- **One edition.** The course speaks NEC 2023 (the app's own default), IECC 2021 and IBC 2021, and
  `sheet:schedule` says so. The GFCI card cites the 2023 numbers: the kitchen by 210.8(B)(2), the bar
  and the mop room by their sinks, (B)(7).
- **The receptacle story (T2).** The engineer's missed kitchen receptacle is counted once, as a
  GFCI. The `duplex` step wants the GFCI mark on it and ten plain duplex, and refuses a Duplex mark
  there. The reference is 10 duplex and 11 GFCI, still sixty-nine marks. The RFI asks which circuit
  too (R12).
- **The feeder (T4).** Up 5 ft from the main into the 10 ft ceiling and down 3.5 ft into LP-1's top:
  8.5 ft of vertical (`FEEDER_RISE_FT`). E-601 calls the feeder 16 ft, an E-101 keynote gives the
  route, the reference is 15.83 ft, and the `rise` step now checks the 8.5 (a 5 ft drop holds with a
  hint saying what it reads).
- **The cards.** The dishwasher's row is asked for by its 30 A two-pole breaker (T1); every 20 A
  circuit is #12; EF-1 takes two poles too; the clearance is measured from the panel's face (T5);
  branch circuits are 2 #12 + G (R1); the dishwasher's breaker is GFCI since 2020 (R2); circuit 21
  has a lock-on (R3); the dining room gets a time switch and the hall and mop room want sensors under
  IECC 2021, taught as an RFI (R4); the roof's service receptacle (R6); a caution on the 720 VA
  voltage-drop load (R7); the 30 A breaker explained (R8); the meter base (R11).
- **The sheets** (`npm run build:sample-electrical`), words only, no device moved: E-101's branch
  keynote 2 #12 + G and a feeder-route keynote; E-201's circuit 21 lock-on and the dining time
  switch; E-501's dishwasher GFCI breaker, row 21's lock-on, note 6 "protected at 20 A max" (R10) and
  note 7; E-601's note 2 names RTU-1 alone (T3), the lateral carries no ground and reads THHN/THWN-2
  (R9), the feeder 16 ft, and the branch labels no longer overlap.
- **The rulebook.** Fourteen of the fifteen electrical drafts are signed: `status: applied`,
  `used_by: [course]`, a new surface in `USED_BY_LABEL` (the courses' cards, whose numbers
  check-lesson-rules holds to the rule), each with the dossier's corrections (per-edition section
  letters, the 2017 table name, 1008.3.4, C405.2.2, 220.88, the 440.14 wording) and the sign-off
  line. elec.hood.shunt-trip stays a draft: NFPA 96 itself was not opened.
- **Words.** lock-on, time switch and meter base join the course's first-use table and the Learn
  guide's word list.
- **The list.** EC-REVIEW and EC-TRADE are closed; RULEBOOK-SIGN names the one electrical rule and
  the one 2023 letter still open. EC-TOUR-WIRE is new: the five-minute tour, the landing film and the
  electrical guide still teach 3 #12 + G on one circuit.
- **Specs.** course-electrical.spec.js pins 10 duplex and 11 GFCI, the refused Duplex mark on the
  flagged receptacle, the circuit question, 2 #12 + G, the 8.5 ft drop and 15.83 ft, and a new test
  for the 5 ft drop the rise step now holds on.

## docs(hvac): the HVAC dossier settled: the sheets, the course and the four drafts (DOSSIER-HVAC, 2026-09-27)

Will delegated the tester dossiers' questions ("a lot of these you can just decide"). This settles
journeys/plans/TESTER-DOSSIER-HVAC-2026-09-27.md: punch rows HC-REVIEW and HC-TRADE, the
PP-DUCT-SUGGEST entries and the HVAC four of RULEBOOK-SIGN, from the dossier's research and the model
code text. Nobody opened a printed code book; local amendments still govern. The decision log, one
line per entry, is the dossier's new "Settled 2026-09-27" section: 25 applied, 7 already done
(P1, T4, A1, A2, A4, A5 all but `main:trace`, A6: PR #231 and the day's merges), 1 left open (A3).

- **The sheets** (scripts/sample-hvac.js, samples/sample-hvac.pdf regenerated). M-101: the air
  balance keynote balances outside air (RTU-1 OA 1,300 + make-up 2,000 in, exhaust 2,400 + 270 out,
  building positive), never supply (R1); the mop room gets its own grille, EG-2 at 120 CFM (1.0 CFM
  a sq ft), so EF-2 is 270 (R4); the main is drawn a stretch per size with a line across the duct
  at each change and the size printed there, not 5 ft downstream (T3); MAU-1's drop is drawn, and
  moved 22 px east off RTU-1's back-rooms run it sat on (T5); MA-1 is a 24x48 perforated register,
  not a four-way diffuser (R7); the keynotes say flex the size of the neck (R6), a listed wrap on
  the grease duct above the ceiling (R11) and IMC 607.5 (R13). M-501: an OA CFM column (R1), the
  EG-2 row and MOP 104 at 120 (R4), transfer air cited to IMC 403.2.2 (R5), a ventless dishwasher
  note (R16). M-601: the wrap note cites IECC C403 without a subsection (R15).
- **The course** (features/course-hvac.js). Chapter 1's balance card reads outside air; chapter 2's
  `rooms:why` says the cooling load sets the supply and ventilation how much of it is outside air
  (R2), and names the outdoor-air rule; chapter 3 reads seven counters off the schedule, counts
  EG-1 ×2 and EG-2 ×1, and its neck card drops "whistles" and the 400 to 600 band (T1); chapter 5
  says "where the size changes" (T3) and that this engineer sized the main tighter than the
  ductulator's 0.08, so the SUGGESTED row reads bigger and the drawing is what you bid (P2, R8);
  chapter 7 cites 607.5 with a line on the sprinkler exception (R13, R14), lays its exhaust and
  make-up runs on no system and lets RTU-1 go, so RTU-1 reads 2,350 there, not 4,575 of 3,000
  (T2), and cites 508.1.1 for the tempering (S1); chapter 8's reference reads eight device types
  and the 20x16 grows to 23.8 ft, and its lay card says to let RTU-1 go before the exhausts;
  chapter 9's OA tick reads RTU-1's 1,300 (S4).
- **The rules** (content/rules/hvac): the four drafts are signed in their Verify paragraphs and
  stay `draft`, because the rulebook's `applied` means the app applies a rule and it applies none
  of these. Hood make-up air: interlock 508.1, temperature 508.1.1 (10°F, Minnesota's amendment
  listed), the balance building-wide. Neck velocity: rewritten on the makers' selection data and a
  ceiling of about 1,000 fpm; the neck table's first two rows pinned to duct-model.js. Fire damper:
  607.5 with its three subsections and their exceptions. Outdoor air: the dining room's 7.5 and
  0.18, and the 62.1 note.
- **Left open**: A3, how the app gives a NEW duct run its system (a new run joins the lit group
  whatever its unit). A product call, PUNCHLIST DUCT-RUN-SYSTEM. HC-REVIEW and HC-TRADE are
  deleted; RULEBOOK-SIGN keeps its plumbing and electrical wording and says the HVAC four are done.
- **Tests**: sample-hvac.test.js (new, Node) pins the sheets' settled numbers (the balance, EF-2 as
  its three rooms, the citations, each size within 27 plan px of its change, MAU-1's drop off the
  back-rooms run); course-hvac.spec.js pins the seven counters, EG-2, RTU-1 at 2,350 with nothing of
  chapter 7 on it, and the callout read at each change vertex.

## fix(learn): the plumbing course dossier settled: the gas main in two sizes, six cleanouts, the fixture units and the reasons on the cards (PC-REVIEW, PC-TRADE, PT-TRADE, 2026-09-27)

Will delegated the plumbing course dossier's questions ("a lot of these you can just decide").
Claude settled them from the dossier's research and the model code text it quotes; nobody opened a
printed code book, so every settled line says so in the dossier's new
[Settled 2026-09-27](journeys/plans/TESTER-DOSSIER-PLUMBING-COURSE-2026-09-27.md#settled-2026-09-27)
log, one line per entry. PC-TRADE-2 (the trap-arm table) and PC-TRADE-3 (gas hanger spacing) are
the plumbing rules PR's and were not touched.

- **The sheets** (scripts/sample-plan-candidates.js; both PDFs regenerated, nothing moved). P-101's
  slope note gives 1/4" per foot to all grease waste (IPC 704.1, upstream of an interceptor); its
  cleanout note reads "each upstream end and first turn", and two cleanouts are drawn at the grease
  lines' first corners (IPC 708.1.4), six in all. P-501: U-1 is 2 DFU (a urinal of 1 gpf or less,
  Table 709.1), so WC-1 is the only 4; FS-1 is 5 (a 3" trap, Table 709.2 through 709.4), so note 4
  reads 51 DFU.
- **Chapter 6, the gas main in two sizes.** The course makes 1.5in BI and 1.25in BI and traces the
  1-1/2" from the meter to the storage/kitchen wall (13.5 ft) and the 1-1/4" on to the range
  (22.0 ft); the card says no reducer is drawn, so the change is read at the wall. `RUNS`, the
  reference takeoff, splits the same way; `RE.gas` now names the 1-1/4" type (the corner, the drops
  and the hanger row sit on it) and `RE.gas15` the 1-1/2".
- **Chapter 4.** The cleanout question wants six (the upstream ends the engineer's, the first turns
  the code's); the grease line's card teaches 1/4" per foot ahead of the interceptor; the layer card
  cites IPC 1003.2 and says a hand sink goes to the GI because the red note says ALL KITCHEN WASTE,
  and the wrong-note hint says the same instead of "that fixture carries grease".
- **Chapters 1, 2, 3, 7 and 9, words.** The WC's 4" waste is the engineer's choice over the code's
  3" floor; the wet wall is read water closet to water closet, the rooms repeating; the cook line's
  hand sink is the one on its own wall; the Food Code sentence lists the hand sinks P-101 draws; the
  dishwasher may drain through an air break; one primer valve can feed several drains; the RPZ card
  names the water utility, the relief drain and the yearly test; the loop is there because the mop
  sink is about 80 ft of pipe from the heater (IPC 607.2's 50 ft) and the 2022 Food Code's hand sink
  is 85°F; the trunk's riser is said to be practice and an RFI; P-401's mismatch with P-101 is taught
  as an RFI and four stations are bid; the gas is "in front of the cook line"; 47 DFU is 51.
- **The plumbing tour's `size` card**: 8 fps is design practice under the IPC and code under the
  UPC for copper; 3/4in holds just under the limit, a careful bid stays at 1in, and the reader takes
  3/4in only to see S work.
- **Left open** (PUNCHLIST PC-REVIEW, PC-TRADE, PT-TRADE rewritten to name them): where the water
  rises and how far; P-601's venting; the sources nobody opened (IFGC 409.5, NFPA 96 10.4, Food Code
  5-204.11, IPC 608); the rulebook sentences that follow these rulings (content/rules/ is outside
  this change: plumb.drain.slope, plumb.drain.cleanouts, plumb.waste.grease-interceptor,
  plumb.waste.indirect, plumb.drain.dfu-capacity, plumb.water.velocity).
- **Specs**: course-plumbing.spec.js pins six cleanouts, the two gas runs (13.5 and 22.0 ft), the
  reference's 1.5in BI and 36 marks, and the new hints; tutorial.spec.js re-takes the `size` card.

## fix(status-bar): one line on a phone, and the tool hint reads in full (MAP-PHONE-BAR, 2026-09-27)

Signed in on a phone, the bottom bar was two rows: the save words ("Canvas", "PDF Synced with
Cloud"), the pointer numbers and the email link needed about 500 px of the 351 at 375 px wide, so
the email fell to a second row and the tool hint got about 35 px ("Tap…" of "Tap start point").
Will accepted the brief's recommended option: slim the phone bar. Laptops are unchanged.

- **The save words** (`.status-indicator-label`) hide on phones (768px and under). The dot and the
  square stay and keep their colour; the detail stays under Save Status in the phone menu.
- **The pointer numbers** (`#statusCoords`) hide on phones; they mean nothing to a finger.
- **The email link** reads "Account" on phones. app.js `updateUI` fills `#statusBarAuth` with two
  spans, `.status-auth-full` (the email) and `.status-auth-short` ("Account"), and CSS shows one.
  The email stays in the link's `title` and its accessible name ("Account: <email>"). It opens My
  Settings, where sign-out is, as before. Signed out it still reads "Sign In".
- **The dead phone rule** (`.status-bar { flex-wrap: nowrap }`, overridden by the base rule below
  it) is gone, and the stale "phones never wrap" comment in features/status-bar.js `composeMode`
  now says what holds. The bar keeps `wrap` as its fallback, so a bar that still can't fit (a long
  Measure chip) takes a row instead of running off the screen.
- **Measured** (chromium, signed in, one line, 26 px): the hint gets 210 px at 375 and 249 px at
  414 for an estimator, 150 / 189 px for an admin with the "all bids" link ("Tap start point"
  needs about 87).
- **Pinned** by footer-hint.spec.js: a new test at 414 and 375, estimator and admin, idle and
  uploading, asserts one line, "Tap start point" unclipped, the words and pointer numbers hidden,
  the dot and square shown, "Account" with the email in title and aria-label, the words back on a
  laptop, and "Sign In" signed out. The laptop-to-phone sweep now also asserts the bare phone bar
  is one line.

## fix(summary): the Summary counts every layer, and the by-page window shows the split (MAP-SUMMARY-LAYERS, 2026-09-27)

Punch row MAP-SUMMARY-LAYERS (DECOMPOSITION_MAP D37); Will accepted the brief's recommended option.
On a sheet with two or more layers the Summary counted only the layer each sheet was last left on,
while the counter and line-type badges, the Counter window's pick list and the footer total counted
every layer. One screen could read 12 on a badge and [9] in the Summary for the same fixture, and
the Summary total moved when someone switched a layer on a sheet they were not looking at.

- **The Summary** (features/summary-list.js): both the grouped and the flat paths tally each sheet's
  merged layers (`App.getMergedAnnotationsForPage`, merged once per render), the badges' and the
  footer's arithmetic. The child-count and wire / cable lines follow: `renderSummary` passes the same
  getter to `App.getChildCountTotals` / `App.getConductorTotals` through their existing
  `getAnnotations` option (their defaults are unchanged, so report.js, the exports and Bid Check
  read exactly what they read before).
- **Fixture units** (features/water-fixtures.js `getWsfuTotals`): the Summary's WSFU line counts
  every layer too.
- **The by-page window** (features/summary-detail.js): each sheet's number counts every layer. A
  sheet with more than one layer adds its split under the sheet name, *Main 9 · Alternate 3*, or
  *Main 1 (12.00 ft) · Alternate 1 (6.00 ft)* for a line type (`.summary-count-detail-layers`;
  layers that do not hold the item are left out). Each share reads the merged sheet's multiply and
  scale zones, so the split always sums to the row. The thumbnail draws every layer, keeping the
  active layer's legend placement.
- **Unchanged:** Show Report and its **Every sheet (active layer)** choice (the way to read a base
  bid alone), Copy to /Tooling and every export, the `window.*` report.js contract, and Bid Check,
  which still reads the layer showing on each sheet.
- **Words:** the Canvas layers guide no longer says the sidebar totals stay on the active layer, and
  says an alternate on its own layer is in the Summary total with the split one click away; Reports
  and exports says the same beside Count detail; the Learning glossary's *Layer*, the Busy-sheet
  lesson's layer card, the blank-sheet tour's layers card and the plumbing course's Waste-layer card
  say the sidebar totals count every layer (they said each layer had "its own totals").
- **Pinned** by the new summary-layers.spec.js: two layers on one sheet plus a one-layer sheet; the
  badge, the Summary row, the line row, a child count and the Fixture units line all count every
  layer and do not move when the sheet's active layer changes; the by-page window shows the split
  only on the multi-layer sheet and hands the thumbnail every layer's marks. The single-layer comment
  in sidebar-lists.spec.js now points there.

Not built (the brief's other options): leave it; keep the Summary on the showing layer and label
it; or move the badges and the footer to the showing layer as well.

## chore(water, save): the water events on for everyone, the lean permissions read live (WATER-TELEM, MAP-PERMS, 2026-09-27)

On 2026-09-27 the owner had two migrations applied to the production database, and both were
verified there: `supabase/migrations/20260927194932_log_user_event_water.sql` (`log_user_event`
accepts `water_run` and `wsfu_prefill`) and `supabase/migrations/20260927194936_get_project_permissions.sql`
(`public.get_project_permissions(uuid)` exists). This change is code and docs only; it touches no
database. Nothing on screen changes.

- **WATER-TELEM, closed.** The `water-telemetry` feature flag is gone: its line in the app.js
  Feature flags list, and its reads in features/water-size.js `onPolylineCommitted` (the
  `water_run` event: side, size, material, segments, fixture units and gpm at the head,
  `suggestionTaken`) and features/water-fixtures.js `applyFieldToCounter` (the `wsfu_prefill`
  event: the table's reading, the value kept, `accepted`). Both events now fire for every
  signed-in session; as with every `logUserEvent`, a signed-out or Supabase-disabled session logs
  nothing. [WATER-PLAN.md](journeys/plans/WATER-PLAN.md#8-telemetry-the-day-7-line-again) §8 and
  its rung 6 status say so, and the ARCHITECTURE.md rows of both files name the events.
- **Pinned** by water-size.spec.js (with no flag set, Enter on a cold 3/4 in PEX draft logs one
  `water_run` with its side, size, material and one segment; a plain polyline logs none) and
  water-fixtures.spec.js (with no flag set, a counter created at its prefill logs `wsfu_prefill`
  accepted, one typed over logs it not accepted). Both new tests fail against the flag-gated code.
- **MAP-PERMS, updated, not closed.** The permissions refresh now meets the one-project RPC on
  prod, so it stops downloading every visible project's takeoff. The list fallback in
  save-engine.js `refreshProjectPermissions` (the `permissionsRpcMissing` latch, the PGRST202
  check, the client-recycle reset) **stays** as a safety net: the owner took "turn it on now,
  clean up later". The PUNCHLIST row now says the migration is applied and that what is left is
  deleting the fallback on or after 2026-10-04, after a week of normal use; its Who is now
  `agent`. The save-engine.js comment, the save-engine.test.js stub comment, AGENTS.md and
  SUPABASE_SETUP.md no longer call the function unapplied.

## fix(turn-in): checking out again ends the quiet period; your own open project turns in, not forces (R1-WINDOW + R1-ADMIN, 2026-09-27)

Two calls Will made on the self-release fix (R1), built together because they touch the same
turn-in code. Both ride the `?ff=self-release` flag, which stays off for everyone until
R1-TEST is signed and R1-FLIP ships. Detail in
[_TODO.md](journeys/plans/_TODO.md#r1--review-our-own-turn-in-was-reported-as-an-admin-force).

- **R1-WINDOW: the 15 s window ends on re-checkout.** After your own Turn In, the app treats
  losing edit rights on that project as your own doing for 15 s. The R1 notes said a longer
  window cost nothing ("we are already a viewer"); that was wrong. A demotion only reaches you
  inside the window if you checked the project out again inside it, and then a real force by
  an admin, or by your other device, passed with no notice and no yellow bell. Now the window
  ends the moment you check out again: save-engine.js `clearSelfRelease()`, called by
  `reCheckOutAfterExpiry` and, through `App.clearSelfRelease`, by features/turn-in.js
  `doCheckoutCurrentProject`. A permissions read already in flight across the re-checkout
  started inside the window and describes the lock you gave up, so it is dropped
  (`self_release_refresh_superseded`), not applied. Flag off: no change at all.
- **R1-ADMIN: Manage Projects offers Turn in on your own open project.** Its "Force turn-in
  (admin)" showed on every checked-out row, the admin's own open project included. Forcing
  that row released without saving and brought up the "turned in while you had it checked
  out" notice every time. That row (the project open here, held by this tab, checked out to
  you on the server) now reads **Turn in** and runs the header's Turn In (`App.tryTurnIn`):
  save first, then release, "Project turned in.". Other rows keep the force. Project
  Settings' own force button is unchanged: it only shows when someone else holds the lock.
  With the flag off, that Turn In behaves like the header's today (edits saved, then the
  known false notice); with it on, quiet.
- **Pinned** by four save-engine.test.js cases (three RED on the old engine; the fourth pins
  flag off) and an always-run manage-projects.spec.js case (routed list, stubbed RPCs). The
  cloud behavior is not walked here: R1-TEST gains Walk B2 (re-checkout, then a release from
  the other browser, shows the notice) and Walk D (admins: the row's Turn in).
- **Docs:** the admin handbook guide, the AGENTS.md save/sync bullet, the ARCHITECTURE rows,
  and the R1 notes and R1-FLIP steps in _TODO.md.

## feat(legend): the sheet legend is set in Barlow Condensed (LEGEND-FACE, 2026-09-27)

The sheet legend an electrical or HVAC project draws on the plan (the compact and full block:
title, symbol column, caps descriptions, the mount or neck · CFM column, the count) was set in
DM Sans, a wide face in capitals, so the block came out wider than the mock it was built from
and covered more of the drawing. The owner chose the recommended option: a condensed drafting
face for the legend only. The block now reads like a printed E-sheet or M-sheet legend and is
about a sixth narrower at the same text size (the spec's electrical block: 128 pt against 154
in DM Sans, the same height). The plumbing tally and the rest of the app are unchanged.

- **The face:** Barlow Condensed (SIL Open Font License 1.1), vendored as the four latin woff2
  weights the block draws (400, 500, 600, 700; about 15 KB each, 59 KB in all) from the files
  Google's css2 API names, `vendor/fonts/barlowcondensed-v13-<w>-normal-latin.woff2`, with its
  licence `vendor/fonts/OFL-BarlowCondensed.txt` beside them and four `@font-face` rules in
  `vendor/fonts/fonts.css`. build-sw derives the precache from fonts.css, so the list went from
  174 to 178 files and the face works offline. build-sw.test.js's every-font-file check now reads
  the font files and fonts.css in that folder, not the licence text.
- **Loaded before it is drawn:** a canvas falls back silently until a web face has loaded, and
  the block is sized from `measureText`, so a draw in the fallback would come out at the wrong
  width and then change. canvas-legend.js `createLegendFaceLoader` asks `document.fonts` for the
  four weights once; app.js starts it at boot. A block drawn before the face arrived is redrawn
  once when it does (`deps.onLegendFaceLoaded`, `renderAnnotations`). Export PDFs and Download
  (features/pdf-bundle.js `rasterPageCanvas`) and the Summary detail thumbnails
  (features/summary-detail.js) await `App.legendFaceReady()` before they draw the marks. It
  never rejects and gives up after 4 s, so an export cannot hang on a face that cannot arrive;
  the block then draws in DM Sans.
- **Pinned:** canvas-legend.test.js (every block font is the condensed face at a weight the
  loader fetches; the tally asks for none; one load and one redraw; `ready()` resolves false on a
  failed load, an empty match, no FontFaceSet and a timeout), legend-sheet.spec.js (the four
  weights load at boot, the block is under nine tenths of its DM Sans width at the same height,
  the export canvas draws the face, the plumbing tally never does) and pwa.spec.js (the face
  loads offline from the precache).
- **Unchanged:** the render-pixels baselines draw the tally legend, not the block, so none moved.
  Guide screenshots and landing films that show an electrical or HVAC legend will look different
  on their next re-render.

## feat(sidebar): every title folds its list; settings move to a small gear (HEADING-CLICK, 2026-09-27)

The persona calibration ([PERSONA-PLAN.md](journeys/plans/PERSONA-PLAN.md#calibration-results-2026-09-25),
C23) caught the sidebar keeping two opposite rules. A click on PAGES, COUNTERS, LINE TYPES or
SUMMARY opened that section's settings, and only the small arrow folded the list. A click on
Lines, Groups, Duct, Bid Check or Rooms folded the list. Every new reader expected a title to fold,
and the tours had to steer around the trap. Will took the recommended option: one rule for all nine.

- **Every title folds.** A click on any sidebar section title folds or opens its list; the arrow
  still does the same (features/sidebar-lists.js `bindCollapse` now always binds the title, and an
  arrow outside its title forwards to it). The four titles read *"Click to fold or open the list"*.
- **Settings behind a gear.** PAGES, COUNTERS, LINE TYPES and SUMMARY each carry a small gear
  beside the title (`#pagesSettingsBtn`, `#countersSettingsBtn`, `#lineTypesSettingsBtn`,
  `#summarySettingsBtn`, class `.section-gear-btn`) that opens the same dialog the title used to:
  Page Settings, Counter Settings, Line Type Settings, Summary Legend. The four settings files bind
  the gear instead of the title. The gear stays when the list is folded, and on a coarse pointer
  (tablet, phone) it is a 40 px target, since Page Settings has no other entrance.
- **Right-click stays.** The Counter, Quick Line, Polyline and legend buttons' right-click menus
  still open their settings (features/tool-context-menu.js, unchanged).
- **Teaching.** The plumbing and electrical courses and the Check lesson say *"click the gear
  beside the SUMMARY heading"* and light `#summarySettingsBtn`; the HVAC tour's legend card does
  the same (its dead `#legendSettingsBtn` target is gone). The plumbing tour's proof card and the
  electrical tour's summary card name the gear for the legend. The proof step lights the SUMMARY
  heading when the list is folded and its hint says *"click it to open the list"*; the shared
  PAGES-folded hint says the same. The blank-sheet tour's phone snap step and its summary card
  name the LINE TYPES and SUMMARY gears. The counting lesson's tablet line taps the COUNTERS gear.
  The HVAC course's *"click the heading to open it if it is folded"* is now simply true.
- **Guides.** Organizing a busy sheet, Preparing a plan set, Electrical takeoff and the Learn
  guide's *Gear* entry name the gears.
- **Specs.** New [heading-click.spec.js](heading-click.spec.js): each title and arrow folds and opens
  no dialog, each gear opens its dialog, the right-click routes stay, every gear is a 40 px tap
  target that opens its dialog on a tablet and a phone, and no teaching card sends the reader to a
  heading for settings. tutorial.spec.js C23 and legend-proof.spec.js J8 pin the new clicks.

## fix(courses): a skipped whole takeoff is said so on the cards (PP-WHOLE-SKIP, 2026-09-27)

The persona pass ([PERSONA-PASS-2026-09-26.md](journeys/plans/PERSONA-PASS-2026-09-26.md#calls))
caught chapter 8 of the three trade courses reading as if the work were done after **Skip this
step** on "Finish the takeoff". Will took the proposal's option: Skip still leaves the sheets as
they are, and the cards that follow say so.

- **The compare card** (all three courses): with no mark on the sheets (`takeoffSkipped`, the
  same `!App.projectHasAnyCanvasMarkup()` the plumbing `pdfs` step already passed on), it reads
  *"You skipped the takeoff, so … there is nothing to compare yet"* and sends the reader Back to
  **Finish the takeoff for me**, in place of every run listed short (plumbing), a schedule line that
  was not there (electrical), or 0.0 ft and a 0 lb bid weight (HVAC).
- **The electrical report card**: after a Skip it says there is no report yet and that
  **Show Report** shows once the sheets carry marks, then still says what the circuit schedule
  holds. With marks it names Show Report plainly; the bracketed hedge is gone.
- **Finish the takeoff for me is now a button.** The brief took it for one already, but a step's
  `action` is only the engine's spec seam (`App.tutorialDoStep`) and draws a button only on a
  `handsOff` step. Each course's `lay` step now also carries it as `alt`, the second card button
  the blank-sheet tour's welcome uses, and its card says what it does. The HVAC schedule step's
  hint names it too.
- **Keep every card on screen** was built first in #244 (the card is clamped to the window and a
  tall one scrolls with Back / Next pinned). course-plumbing.spec.js now pins the row's own case:
  a takeoff begun then skipped, the long compare card at 1280 x 720, Next inside the card and the
  window.
- **Guide:** learning-the-app.md says what chapter 8's two buttons do. Specs: one skip case per
  course in course-plumbing.spec.js, course-electrical.spec.js and course-hvac.spec.js.

## fix(duct): the hint card says what S does (PP-DUCT-CHIP, 2026-09-27)

The persona pass ([PERSONA-PASS-2026-09-26.md](journeys/plans/PERSONA-PASS-2026-09-26.md#calls))
caught the duct hint card promising more than the key does. It read *"Plan says 20×12 here · S
accepts"*, but S opens the Duct size box and the size is a click there. The ductulator line and the
water card said the same. Behavior is unchanged; the words now match it.

- **Plan size:** *"Plan says 20×12 here · S to pick it"* (features/duct-callouts.js `chipText`).
- **Ductulator:** *"450 CFM downstream · suggests 12"Ø or 16×8 @ 0.08″/100′ · S to choose"*
  (features/duct-suggest.js). It offers two sizes, round and rectangular, so one key could not take
  both anyway.
- **Water:** *"3/4″ suggested · 6 WSFU downstream · 5.1 fps · S to choose"* (features/water-size.js).
- **The keycap:** duct-tool.js `syncDuctHintCard` and water-size.js `syncWaterHintCard` put the
  keycap on the new tails.
- **Teaching:** the HVAC course's main-trace step and the HVAC tour's duct step quote the new line
  and name where it sits (the hint at the bottom of the sheet, since DUCT-HINT moved it off the
  cursor). The duct guide says the same.
- **Pinned** by duct-callouts.spec.js (the card reads "Plan says 20×12 here · S to pick it"),
  duct-suggest.spec.js and water-size.spec.js (the cards read "· S to choose", never "accepts").

Built as a proposal for Will: the other options were leaving it, S taking the plan's size at once,
and a second S taking it. The PUNCHLIST row stays open until he picks.

## fix(prepare): one name for the upload dialog, "Trim your set" (PP-TRIM-TITLE, 2026-09-27)

A proposal for punch row PP-TRIM-TITLE ([PERSONA-PASS-2026-09-26.md](journeys/plans/PERSONA-PASS-2026-09-26.md)
"Calls"); the row stays open until Will accepts. The dialog that trims and turns an uploaded set
had three names: "Trim your set" signed out and in the lessons, "Prepare PDF for Cloud" signed in,
and "Prepare PDF" in Help. A signed-in learner in the Sheets lesson read one name and saw another,
with a brighter Save & open beside the Open the card lit, which saves the sample as a real project.

- **The title** is "Trim your set" signed in and signed out (features/prepare-pdf.js; the static
  `#preparePdfTitle` in app/index.html matches). Append mode keeps "Add pages to ...". Save &
  open still shows only signed in; its own label carries the cloud step.
- **The Sheets lesson** (features/lessons.js): the opening card says the dialog opens for three
  sheets or more (it said "more than one", true for neither case) and adds one line: signed in,
  click Open, not Save & open, so the sample stays out of your saved projects. The closing
  "prepare" card gets the same count fix plus "Signed in, every new set opens there."
- **Help**: preparing-a-plan-set and how-to-do-a-pdf-takeoff call it "Trim your set", say when it
  opens signed in vs out, and describe Open with Save & open as the signed-in extra.
- **Specs**: prepare-pdf.spec.js now pins "Trim your set" with a session too (Save & open still
  visible there, hidden signed out).

Not built (the brief's other options): leave the three names; also hide Save & open while a
lesson or tour opens its own sample sheets; or a new neutral name such as "Prepare your set".

## feat(learn): the glossed words are tap targets on the cards (LEARN-TAPS, 2026-09-27)

The last step of [LEARN-START-HERE.md](journeys/plans/LEARN-START-HERE.md). A card says what a word
means the first time its course uses it. Twenty cards later the reader has forgotten, and the
card no longer says.

- **The underline.** A word an earlier card explained wears a dotted underline on a later card.
  A tap (or Enter on it) shows its entry from the guide's glossary under the card's text; a second
  tap, the ×, the next card or leaving closes it. The inline gloss stays: the first card that uses
  a word never underlines it. features/learn-taps.js; the list is the Words search's,
  `guides/words.json`.
- **Which card is later** is read off the tours themselves, in the language check's order: a
  course is its chapters in order, the lessons are one run in the Learn menu's order, each tour
  stands alone. So a reader who takes lesson 10 first still gets the words lessons 1 to 9 glossed.
- **Restraint.** Underlining every glossary word came to seven a card and up to twenty-three, with
  "A" (the amp) on every article. So: four words a card at most, the ones the course uses least
  first; a word once a card; an acronym in its own case; no name under three letters; and a list of
  words left alone, the everyday ones that are also verbs (set, run, count, check, mark) and the
  parts of the screen every card names (sheet, header, sidebar, counter). That is about two words
  a card, a quarter of the cards with none. All of them stay in the Words search.
- **The engine** (features/tutorial.js) runs the plain text between the chips and the links
  through the card's decorator, publishes `App.tutorialBodies(id)`, tells the feature when the
  step changes, and writes the card's body only when its HTML changed (it rewrote it every 400 ms:
  a word under the finger or holding the keyboard's focus was replaced mid-tap). A card's text is
  unchanged; a control's label and a link are never underlined.
- **Tests.** learn-taps.test.js (the names, the picks, the HTML, and the real glossary over the
  real cards: never over the cap, about two a card) and learn-taps.spec.js. sw.js restamped.

## feat(learn): a Words search at the top of Learn (LEARN-WORDS, 2026-09-27)

The second half of [LEARN-START-HERE.md](journeys/plans/LEARN-START-HERE.md): the Learn guide's
glossary, searchable inside the app.

- **The guide stays the one list.** `npm run build:guides` now also writes `guides/words.json`
  from the guide's "Words the cards use" section (scripts/lib/guide-words.js): 278 entries in the
  guide's eight groups, each `{ term, text }`, the text plain. It is one more generated output, so
  `build:guides --check` fails when the guide changed and the JSON did not. A word is added or
  reworded in content/guides/learning-the-app.md and nowhere else.
- **The box** (features/learn-words.js, `#learnWordsInput` at the top of `#learnModal`). Type a
  word and its meaning comes up, with the group it belongs to. While the box holds a query the
  matches take the place of the tours, the lessons and the courses; emptied (the ×, Esc, or Learn
  opened again) the menu is back. Best match first: the term itself, a term that starts with the
  query, a word inside the term, the term anywhere, then the meaning. Twelve show at most, with the
  count and "type more to narrow it". A word that is not there says so and links the guide, and so
  does a list that could not be loaded.
- **Offline.** `/guides/words.json` is in scripts/build-sw.js `PRECACHE_EXTRA`, fetched the first
  time the box is used.
- **Esc** empties a box that holds a query before it closes Learn.
- Lesson 0's The words card and the guide's glossary intro both name the box.
- **Tests.** learn-words.test.js (the extractor, the committed JSON against the guide, the
  ranking) and learn-words.spec.js (the matches in place of the menu, the three ways back, no
  match, a list that cannot load, hotkey letters typed in the box arm no tool).
- **Not built**, as planned: the glossed words as tap targets on the cards. It stays in the plan
  as the later, separate step. sw.js restamped.

## feat(learn): lesson 0, Start here, and the one card a new device sees (LEARN-START, 2026-09-27)

Todd's ask, planned in [LEARN-START-HERE.md](journeys/plans/LEARN-START-HERE.md): the Learn guide
as a lesson of its own, with a door of its own, and one real click in it.

- **The lesson** (features/lessons.js, `start`, row 0 of `LESSONS`): four minutes on the lesson
  set. After the usual open step: What this is (a takeoff, and sample sheets that touch nothing
  real); three Where things are cards, one per part of the screen, so Next moves the light (the
  header, the sidebar, then the footer and the status bar; the plan's single card would have lit
  one of them); How a card teaches, the one doing card; Pick your path (the tours, the thirteen
  lessons, a course, and where Learn lives); and The words (the guide's list). It glosses the
  fourteen words the screen cards need first, so scripts/score-courses.js's `lessons` table moves
  them to `start` (takeoff, header, sidebar, counter, line type, summary, bid, Bid Check, export,
  footer, status bar, armed, mark, title block). Lesson 0 reads at grade 3.3.
- **The one click.** The lesson seeds a `Title block` counter and arms it as the card opens; one
  orange circle sits on P-101's title block, on its sheet cell (1140, 748 in sheet points). A mark
  outside turns the line beside Show me where red (outside-zone), a click inside the circle with
  the counter put down names that (not-armed, read off the engine's last sheet click, now
  `tourKit.lastSheetClick()`), and a click inside ticks ✓ Done and holds for Next. The step names
  the Title block row in COUNTERS as a second target, so the card keeps off the row its not-armed
  line sends the reader to (found by the new spec: the corner the engine picked sat on it).
- **Row 0 in Learn.** `renderRows` gets the lessons' `number` accessor (position), so Start here
  shows 0 and the thirteen keep 1 to 13 and "N of 13 done". The suggested row is the first not
  done, and Start here only for a reader who has done none of the thirteen. Finishing it hands
  back to Learn with Sheets lit.
- **The empty canvas.** A device that has finished nothing (no lesson, no course chapter, no tour
  with a done key: `App.anyTourDone`, features/tutorial.js) shows one card under Drop a plan here,
  "New here? Start here, 4 min", and a quiet "or see every tour, lesson and course" that opens
  Learn, in place of the line of tour, lesson and course links (`#canvasEmptyHint.is-fresh`,
  styles.css). The first thing finished brings the line back: `syncStartHere` runs after a lesson
  or chapter is ticked and from the tour engine's `syncEntryPoints`. The card is `hidden` until a
  device is fresh, so a stylesheet a deploy behind still shows the links.
- **The guide.** "How a lesson works" opens with Start here and a Do this in the app link
  (`/app/?lesson=start`); the lessons section names it at the top of the list. The existing
  `?lesson=<id>` route needed nothing new.
- **Specs.** lessons.spec.js walks `start` like every lesson, pins row 0 in the doors test (14
  rows, "1 of 13 done"), and adds two: the fresh card, the three lines of the one click by hand,
  and the links back once it is done; and a finished tour or course chapter ending the fresh card
  where a tour left part way does not. The specs that click a link on the empty canvas
  (tutorial, advanced-sample-plan, the three course door tests, turn-in-self-release) now start as
  a returning device through spec-helpers.js `pastStartHere(page)`. The guide's Learn menu
  screenshot (guides/img/learn-menu.png) predates row 0; it is regenerated with
  `npm run build:screenshots`, which stays manual. sw.js restamped.

## feat(learn): one glossary, and a check that holds the courses, tours and lessons to it (2026-09-27)

Wave 2 of COURSE-LANGUAGE option C (journeys/plans/COURSE-LANGUAGE-2026-09-27.md, "What to hold
once it lands"). Wave 1 rewrote the courses, the tours and the lessons for a reader who has never
seen a drawing; this keeps them that way.

- **The one glossary.** The Learn guide's "Words the cards use" (content/guides/learning-the-app.md)
  holds every word a course, tour or lesson card stops to explain: 278 entries in eight groups (the
  set and the sheet, the estimator's words, codes and standards, the building, plumbing,
  electrical, HVAC, the app), alphabetical in each, one line per word. Where two cards glossed a
  word differently, one gloss fits both: a takeoff, a bid (the price, and one job you are pricing),
  a change order, a keynote, gauge (wire and sheet metal), a drop, a branch, the main, a terminal,
  the header (the app's tools, and the beam over a door), the gear, the hanger (a support, often a
  strap), the legend (the engineer's key, and the app's own on the sheet), the palette (your
  counters, and a tool's small panel), the leader, flex, a highlight, THHN, voltage drop, and
  others. The groups are `####` headings inside the one section; marketing.css gains a `.prose h4`
  rule for them.
- **`scripts/score-courses.js`**, step fourteen of `npm run check` (`check-courses`; alone,
  `npm run check:courses`). espree reads the cards (body, reveal, and each chapter's done text)
  the way check-lesson-rules reads its steps, in eight entries: the three courses chapter by
  chapter; the plumbing, electrical and HVAC tours and the blank-sheet tour card by card, each tour
  standing alone (the shared scale and measure cards read in place in each); the thirteen lessons
  lesson by lesson in the Learn menu's order. A plain run prints per entry and chapter the cards,
  words, Flesch-Kincaid grade, average sentence, sentences over 25 words, and the words first used
  there. `--check` fails a sentence over 25 words, an entry above grade 6, a word in the
  `FIRST_USE` table (632 rows) used before the chapter or card that glosses it, and a `FIRST_USE`
  word with no bold entry in the guide's list. `EARLY` holds only the other-sense uses (the verb
  "run", "set the scale", the Chain panel); a row that stops matching fails as stale. Pinned by
  score-courses.test.js.
- **Glosses added where a tour or lesson used a word first.** The three tour welcomes say what a
  scale is; the tours' counter cards say the tool is armed; the plumbing tour glosses the Drop size
  palette, the Summary and an export on the hangers card (tutorial.spec.js's `CARD_BEFORE` pin
  moves with it) and the chip; the electrical tour glosses Chain and the vertical on its counter
  card and the export options on its summary card; the HVAC tour glosses the engineer, the main,
  the totals tag, the chip, tracing and the SUMMARY heading. The blank-sheet tour glosses a mark,
  a duct, the number row, a PDF and the export options, the clipboard and a multiply zone, and its
  snap card says "level, upright or at 45°". The lessons gloss a PDF and a set on the opening step,
  the sidebar, a detail, line types, a polyline, tracing, the gas main, the riser, a hanger, the
  next lesson's chain and child counts, and a takeoff. Ids, targets, zones, checks, control labels
  and numbers are unchanged; sw.js restamped.

## feat(learn): the thirteen lessons, written for anyone at all (2026-09-27)

Wave 2 of option C in the language memo (journeys/plans/COURSE-LANGUAGE-2026-09-27.md): the reader is
anyone at all, and the three courses were rewritten for that reader first. This is the same pass on
the thirteen lessons in features/lessons.js, their intros, step bodies and done lines.

- **Every trade and app word glossed at its first use in each lesson**, since a lesson stands alone:
  a bid set, the drawings a job is priced from; a takeoff, the count and the feet a price is built
  on; the scale, how many feet of building one inch of paper stands for; the title block, the
  fixture schedule, a dimension, a detail and TYP. OF 4; a counter, armed, the number row, the
  Artboard; a line type, a run, a fitting, an elbow, a riser, a drop; a branch, a hanger, a child
  count, the rulebook and the jurisdiction; a scale zone and a multiply zone; a group, a layer, an
  alternate, an addendum, scope; an RFI and the GC; the legend, a thumbnail, decimal feet; and the
  fixtures themselves, a floor drain, a lavatory, a hand sink, a mop sink, a water closet, a carrier,
  a grease interceptor, PEX. Where the screen is (the header, the footer, the status bar, the More
  button) is said once per lesson.
- **A doing step leads with its numbered steps**, at most two sentences of orientation before step 1
  and the why after; a line that asked for two or three actions is two or three lines (the chain,
  the group assign, the layer, the undo).
- **No sentence over 25 words**: 13 before, 0 after (the Trim your set line in the Sheets lesson's
  opening step, a runner string only that lesson uses, is two sentences now too).

What did not change: every step's id, kind, targets, zones, check, hint, action and `rules:`; every
number; every `[[Control]]` label; the two lines lessons.spec.js pins ("choose Floor Drain 2", "and
click Done"). Scored with the memo's method on intro, bodies and done lines: 3,325 words at grades
3.1 to 6.4 before, 4,255 words at 2.8 to 5.2 after. Every card, measured open at 1280 × 720, keeps
Next on screen (the tallest, Chain the top wall, is 563 px).

## feat(learn): the four tours, written for anyone at all (2026-09-27)

Wave 2 of the COURSE-LANGUAGE-2026-09-27 memo's option C: the reader is anyone at all, someone who
has never read a construction drawing and has never estimated. The three five-minute tours
(features/tutorial.js) and the blank-sheet tour (features/tour-blank.js) are rewritten card by card
for that reader, the way wave 1 rewrote the three courses.

- **Every trade and app word glossed at its first use in each tour**, in the same sentence or the
  next: a takeoff, the count and the feet a price is built on; the bid, the price you send; the
  scale, the header, the left sidebar, the footer, the title block, a dimension, a counter, armed,
  a tally, a line type, a run, the set. The electrical tour adds a receptacle and a duplex, a
  device, a mount height, conduit, EMT, a raceway, conductors, a ground, gauge, THHN, the box,
  make-up, a circuit, a breaker, the panel, fill, voltage drop, the homerun and TakeoffTooling's
  labor. The plumbing tour adds a water closet, a lavatory, a lav battery, a fixture, a branch, the
  main, PEX, the slab, the riser, plan view, footage, a hanger, a child count, the IPC, a fixture
  unit and WSFU, fps, a leader, a typical floor, a multiply zone, the ADA, an RFI and the GC. The
  HVAC tour adds HVAC, design-build, a diffuser, CFM, the main, fittings, the deck, an RTU, a
  system, the friction rate, elbows and a transition, gauge, lb/ft, SMACNA, seam & waste, the curb,
  flex and an M-sheet. The blank tour glosses each tool as it presses it (Move, a polyline, a
  fitting, Chain, the vertical, a duct, a typical, a detail, a ghost, a note, a layer, an alternate,
  an addendum, the base bid, the cloud, read-only) beside the trade words it meets.
- **A doing step leads with its steps.** At most two sentences of orientation come before step 1;
  the teaching follows. The HVAC sign-off card, which opened with three sentences of verdicts, now
  opens with Bid Check and its two steps.
- **No sentence over 25 words**, and the grade stays under 6. The HVAC welcome's 44-word sentence
  is four; the duct schedule's 39-word list is three lines.

What did not change: every step's id, kind, targets, zones, check, hint, action and `rules:`;
every number, code section and rule citation (check-lesson-rules agrees on all of them); every
`[[Control]]` chip; every title. No step gained a button. The plumbing size card was already past a
720 px window (726 px) and is now 665 px; every card of the four tours was measured at 1280 × 720
with Next on screen; the next tallest is the HVAC duct card at 622 px.

Scored with the memo's method (the scratchpad `score.js`, pointed at the tours' step arrays; a
tablet/desktop branch scores both texts):

| Tour | Cards | Words | Grade | Over 25 words |
|---|---:|---:|---:|---:|
| Electrical | 14 | 732 → 1,213 | 4.1 → 3.4 | 3 → 0 |
| Plumbing | 17 | 1,293 → 1,632 | 4.3 → 3.8 | 9 → 0 |
| HVAC | 14 | 848 → 1,300 | 3.7 → 3.3 | 4 → 0 |
| Blank sheet | 37 | 2,529 → 2,986 | 3.8 → 3.5 | 7 → 0 |

tutorial.spec.js's `CARD_BEFORE` (the six plumbing cards the persona seams pin, to prove the hint
codes change no character) is re-taken from the new text; every other pin (the IPC spelled out on the
hangers card, the Chain panel and Drop palette "that opens at the top left", the counter card's
numbered lists, the size card's 1, 3, 5, the tablet doors) holds as it was.

## feat(learn): the HVAC course, written for anyone at all (2026-09-27)

Todd read the language memo (journeys/plans/COURSE-LANGUAGE-2026-09-27.md) and chose option C: the
reader is anyone at all, a salesperson, a student, a spouse, someone who has never seen a
construction drawing. This is the HVAC course's half; the plumbing and electrical courses get the
same pass on their own branches.

- **Chapter 0, Before you count** (`before`), five read cards ahead of the nine chapters and not
  counted among them: what a set of drawings is and what an M-sheet carries (the plan, the
  schedules, the section, the title block, the legend, the keynotes); what an estimator does with
  it (count what is drawn, measure what is run, weigh the duct, price it: the takeoff); the app's
  four verbs, count, trace, box a room, check; the header, the sidebar and the footer; and how a
  card works, down to the line beside Show me where. It registers through `registerCourse` like
  the others, so `?chapter=hvac:before` and the Learn menu's row come for free; `readOnly` marks
  the row "· read".
- **Every trade and app word glossed where it first appears**, two to six words in the same
  sentence or the next: CFM, cubic feet per minute, how much air moves; ESP, external static
  pressure, the push the unit has to spare for the duct; a plenum, the space above the ceiling the
  air comes back through; make-up air, outside air brought in to replace what the hood throws out;
  the RFI, the GC, UL, OA and the tags (SD, RG, EG, MA, VD, EF, RTU, MAU); and the parts
  themselves, a diffuser, a grille, a register, the hood, a curb, a neck, flex, wrap and liner, a
  tap, a branch, a transition, an elbow, a volume damper, a fire damper and its fusible link, a
  duct's gauge. The HVAC words stay; each is explained, never replaced.
- **A doing card leads with its numbered steps.** The previous question's answer sits above them
  as "Answer:" (the unit, the depth), and the reasoning that used to come first follows the steps;
  a line that asked for three actions is three lines.
- **No card sentence over 25 words.** The static-path card's 62-word sentence is four; the grease
  duct's reveal is paragraphs of short sentences.
- **The estimator idioms stay, each with its plain twin once**: a callback, a trip back to fix it,
  unpaid; the third addendum, the third round of changes before the bid is due; the most expensive
  discovery on a job, found on site and fixed at the contractor's cost; a count you can defend, one
  you can show your work for.

What did not change: every card's id, kind, targets, zones, check, hint, action, onEnter and
`rules:`; every number, code section and rule citation; and the trade claims the tester dossier
holds open (the neck-velocity band, the make-up air keynote, "the corner" on the main). The
course spec walks chapter 0 in its chapter loop (read cards only, nothing made) and counts ten
rows in the Learn menu. Re-scored with the memo's method: 35 sentences over 25 words to 0.

## feat(learn): the electrical course, written for anyone at all (2026-09-27)

Todd read the language memo (journeys/plans/COURSE-LANGUAGE-2026-09-27.md) and chose option C: the
reader is anyone at all, a salesperson, a student, someone who has never seen a construction
drawing. features/course-electrical.js is rewritten card by card for that reader. Every card keeps
its id, kind, targets, zones, check, hint, action and `rules:`; the numbers, the code sections and
the trade claims are exactly as they were (EC-TRADE and RULEBOOK-SIGN still hold them).

- **An opener, Before you count** (`before`, five read cards, no zones, no rules). What a set and an
  E-sheet are and what each of the four sheets carries; what an estimator does with them (count
  what is drawn, measure what runs, price it: the count and the feet are the takeoff); the four
  verbs, count, trace, chain, check; where the header, the left sidebar and the status bar are; the
  line beside Show me where; how a question card teaches. It registers through `registerCourse`
  like every chapter, so `/app/?chapter=electrical:before` and the Learn menu reach it, and it
  stands ahead of the nine chapters without being counted among them (its intro says so).
- **Every trade and app word glossed where the course first uses it**, two to six words in the same
  sentence or the next: the title block, a dimension, a homerun, conduit, a panel, a breaker, a
  circuit, a load, VA, a pole, a conductor, ampacity, 208Y/120 V and its phases and neutral, the
  NEC, a change order, a receptacle and a duplex, a GFCI, an RFI, the GC, a J-box, the ADA, the
  rulebook, make-up, a keynote, THHN, EMT, a raceway, fill, a strap, a child count, voltage drop, a
  branch circuit, three phase, an RTU, a disconnect, a shunt trip, the hood suppression, NFPA 96, a
  callback, the service lateral, the feeder, 3/0, kVA, MDP, HVAC, a pull point, an exclusion.
- **A doing card leads with its steps.** The last question's answer sits above them under one
  word, "Answer:", and at most two sentences of orientation come before step 1; the teaching that
  used to open the hood card (the shunt trip, the interlock, NFPA 96) moved under the steps.
- **No sentence over 25 words** on a body, a reveal or an intro: the mount-heights reveal's list of
  sections is one line per source now, the one-line's reveal one fact per line.
- **The idioms stay, each with its plain twin once**: the bid carries it as a GFCI (priced as the
  more expensive one), the hand never leaves the plan (no trips back to the sidebar), a kitchen that
  calls the electrician (a callback), nobody sizes to today's load (sized with room to grow).

Scored with the memo's method (the scratchpad `score.js`): 3,398 words and 49 cards at grade 5.8
with 34 sentences over 25 words before; 4,990 words and 54 cards at grade 4.9 with none after. The longer cards were walked at the
spec's viewport: the first draft of the manual-rows card, revealed, pushed Next off the screen, and
its glosses now ride inside the row list.
course-electrical.spec.js walks the opener like any chapter (`before`, no reveals, nothing counted)
and reads the section's row count from `courseElectricalIds()` and the plumbing count from
`courseChapterIds()`, so the other two courses' openers cannot break it.

Left for the parent, because the files are shared by the three course branches: the "nine
chapters" copy in app/index.html (the three Project Settings links' titles and the Learn ledes)
and content/guides/learning-the-app.md; the Learn menu's row numbers (features/lessons.js
`renderRows` numbers rows by position, so the opener reads 1 and Chapter 1 reads 2) and its
progress line ("0 of 10 done"); course-hvac.spec.js's pin of nine electrical rows.

## feat(learn): the plumbing course, written for anyone at all (2026-09-27)

Todd read the COURSE-LANGUAGE-2026-09-27 memo and chose option C: the reader is anyone at all,
a salesperson, a student, a spouse, someone who has never seen a construction drawing. The
prose already read at grade 4; what made the course feel advanced was the trade and app words
it used before it said what they meant, the answers that came before the instructions, and
thirty-six sentences past 25 words. features/course-plumbing.js now carries the reader in.

- **Chapter 0, "Before you count"** (id `before`): five reading cards ahead of chapter 1. What
  a set of drawings is and what a P-sheet shows; what an estimator does (count what is drawn,
  measure what is run, price it) and that the count and the feet are the takeoff; the four
  verbs, count, trace, chain and check; where the sidebar, the header and the footer are; and
  how a card works, down to the line beside Show me where. It registers through
  `registerCourse` like the rest, so the Learn menu lists it first and lights it for a new
  reader, and `/app/?chapter=plumbing:before` opens it. Its title carries no "Chapter N:", so
  the course stays nine chapters; the menu's row numbers and its "0 of 10 done" are the
  shared copy's to settle (below).
- **Every word glossed the first time the course uses it**, in the same sentence or the next,
  and kept: a takeoff, the bid, the title block, a keynote, the schedule, WSFU and DFU, the
  IPC, an RFI, the GC, a lavatory (a bathroom sink), a water closet (a toilet), a floor sink, a
  trap and its primer, a cleanout, a vent stack and its VTR, the RPZ backflow preventer, the
  hot water return and its pump, SS, GW, the GI, PVC DWV, BI, BTU per hour, TYP. The idioms
  keep their plain twin: the change order you eat is the extra the owner pays when the drawing
  was wrong, paid by you.
- **A doing card leads with its steps.** The previous question's answer sits above them under
  "Answer:", in a sentence or two; the reasoning that used to stand between the reader and step
  1 (the hot water return's pump and valves, the trench priced by length and depth, the air gap
  under the prep sink) now follows the steps. One action per numbered line: a line that did two
  became two.
- **No card sentence runs past 25 words** (36 before, 0 now; the score script's count over
  body, reveal and done). Numbers, code sections and rule citations are as they were:
  check-lesson-rules still agrees on all five named numbers. Ids, kinds, targets, zones,
  checks, hints, actions and `rules:` did not change.

The score (the memo's script over body, reveal and done; words, Flesch-Kincaid grade, sentences
over 25 words, before → after):

| Chapter | Words | Grade | Over 25 |
|---|---|---|---|
| before (new) | 528 | 3.1 | 0 |
| 1 sheet | 541 → 730 | 5.2 → 4.0 | 4 → 0 |
| 2 fixtures | 576 → 725 | 3.6 → 3.4 | 4 → 0 |
| 3 water | 783 → 916 | 4.5 → 4.2 | 8 → 0 |
| 4 waste | 652 → 735 | 4.4 → 3.8 | 4 → 0 |
| 5 riser | 401 → 439 | 4.7 → 3.4 | 5 → 0 |
| 6 gas | 449 → 526 | 4.0 → 3.3 | 6 → 0 |
| 7 details | 302 → 349 | 3.7 → 3.3 | 2 → 0 |
| 8 whole | 206 → 215 | 6.3 → 4.4 | 1 → 0 |
| 9 bid | 362 → 407 | 5.0 → 4.4 | 2 → 0 |
| The course | 4,272 → 5,570 | 4.4 → 3.7 | 36 → 0 |

The glosses cost words, and a card grew: chapter 3's "Why the trunk climbs" card, with its
answer shown, now stands 652 px tall at a 720 px window (it was 673); each card was measured
with its reveal open so none pushes Next off the screen.

course-plumbing.spec.js walks chapter 0 (five reading steps, nothing laid) and pins the menu at
ten rows with the opener first; the reveal test reads chapter 1's new question. tutorial.spec.js's
manifest case counts each course's chapters from its own id list (nine, plus the opener where a
course has one). The shared copy that says "nine chapters" (the app shell's Project Settings
link titles and the Learn lede, the empty-canvas hint's title, the Learn guide) is left for one
edit after the three course branches merge.

## fix(learn): the HVAC course's trace hint no longer deletes the reader's committed main (2026-09-27)

Found by the DS-DUCT-DOWNSTREAM agent while proving the Duct tool never drops a run: chapter 5's
`trace` step read the last committed run to name its sizes with `ductRuns(M101).pop()`, and
`ductRuns` returns the live annotations array, so every read of the hint deleted the reader's last
run. A main committed at the wrong sizes vanished as soon as the hint that describes it showed;
three pushed runs were gone within three seconds. The hint reads the last entry now and touches
nothing. Pinned by course-hvac.spec.js: three committed runs at the trace step survive the hint
being read for three seconds; red on the old line (two of three left).

## fix(duct): the size suggestion reads the air that really passes a vertex (DS-DUCT-DOWNSTREAM, 2026-09-27)

The Duct size box's SUGGESTED row sizes the air still downstream of the trace's tip
(duct-model.js `ductDraftRemainingCfm`, read by features/duct-suggest.js
`getDuctDraftSuggestion`). It counted every device on no run as downstream, wherever it sat, and
every device on a committed run of the system as served, wherever that run tapped. The HVAC
course traces its main in chapter 5 before it hangs the diffusers, so every corner of the main
read the whole building less the one diffuser on the line: 22"Ø or 26×16 from 2,550 CFM, where
the sheet prints 20x12 (TESTER-DOSSIER-HVAC-2026-09-27.md P1 and A4). Traced the other way, the
branches first, the 20x12 change read 1,200 where 1,500 flows, because the bar branch that taps
the main further on counted as served.

The rule now follows the taps. Each device's air leaves the draft at one point, and it is still
to come when that point is at or past the tip:

- a device on the draft: its own point (one at the tip is still ahead, as before);
- a device on a branch that taps the draft, or on anything tapped off that branch: the branch's
  tap, so a branch traced before its main counts until the main passes it;
- a device on the network the draft taps off: served another way, as before;
- a stray, or a branch not connected to anything yet: its foot on the draft, the nearest point
  that is not behind the draft's first vertex (the new `ductDraftFoot`). A stray nearer a
  committed run than the draft belongs to that run. One behind the start stays ahead.

A draft of one vertex has no direction yet, so everything unplaced is ahead of it, and the
friction rate and velocity cap (0.08" per 100 ft, 1,200 fpm) are unchanged.

Chapter 5's main, before and after: the RTU drop and the hall corner 2,650 both times; the 20x12
change 2,550 then 1,500 (18"Ø or 20×14, the dossier's true air); the 16x10 2,550 then 1,200
(16"Ø or 16×14); the 12x10 2,550 then 750 (14"Ø or 14×12, the same size as the plan's 900: the
bar diffuser at x=330 hangs from its perpendicular until the bar branch at 260 is traced); the
far end, no suggestion. With the branches traced first and the diffusers hung, the 20x12 reads
1,500 and the 16x10 1,200, and `ductDownstreamCfm` agrees on the committed main.

A6, arming Duct never drops a committed run: pinned by a new duct-suggest.spec.js case (three
runs pushed in with no undo snapshot survive the dialog and a re-press). The run the dossier saw
vanish was not the tool: chapter 5's `trace` step hint in features/course-hvac.js reads
`ductRuns(M101).pop()`, which removes the last run from the live annotations each time the hint
is read with no draft and no finished main. Left for the course's owner, outside this change.

Tests: duct-model.test.js pins the M-101 numbers in both orders and a branch drafted off the
committed main; duct-suggest.spec.js traces chapter 5's main on the real sheet and reads the
SUGGESTED row (red before: 22"Ø or 26×16 from 2,550).

## fix(duct): a diffuser attaches to the run its flex leaves from, and the HVAC course's finished takeoff reads finished (DS-DINING-ATTACH, 2026-09-27)

The HVAC dossier's A1 and A2 (journeys/plans/TESTER-DOSSIER-HVAC-2026-09-27.md, "Not trade: for
an agent"). From chapter 5 on, DINING read "needs 1,200 · served 1,050 ⚠" against chapter 3's
promised ✓, and after chapter 8's Finish the takeoff for me RTU-1 read 0 designed of 3,000 with
its Static path on the restroom exhaust.

- **The attach, the room rule** (duct-model.js `ductNearestRunPoint`, fed by features/duct-suggest.js
  `strayDeviceAttachTarget`, which the right-click Attach to nearest run, the tour and the course's
  attach seam all read). Distance alone moved the south-east dining SD-1 at plan (520,350) onto
  the kitchen branch 52 px away, across the dining room's east wall and out of its box, where the
  flex on the plan runs 68 px straight to the main. A flex drop goes up to the duct over the room
  the diffuser sits in, never through a wall, and the Room Sizer's boxes are the walls the app
  knows. So a point on a run that keeps the device in its own room (a box of the same room; for a
  device in no room, no box) now wins over a nearer one that does not, including the part of a run
  that crosses the room when its nearest point lies past the wall. With no such run in reach the
  nearest point overall still wins, so the rescue never goes quiet; with no rooms drawn nothing
  changes. Airside and system could not decide it (both runs are RTU-1 supply), and a tighter
  search could not either (both are inside the 6'-0" flex). DINING now reads 1,200 ✓ from chapter
  5 through 9; RTU-1 still reads 2,350 in chapter 5.
- **Two runs leaving one point are both roots** (duct-model.js `ductTapParentOf`, the one tap rule
  `ductChildLinks` and `inferAutoDuctFittings` now share). On M-101 the main goes north from the
  RTU-1 drop and the back-rooms run south from it; each first vertex lies on the other run, so
  each was the other's child, RTU-1 had no root run, its designed air read 0 and its Static path
  fell to the only roots on it, the exhaust runs. A candidate parent whose own first vertex sits
  within the tap snap of the child's is now a sibling, and neither gets a tap fitting there. A
  hand-traced chapter 8 hit the same.
- **Finish the takeoff for me** (features/course-hvac.js `layEverything`): lays every run but the
  bar, attaches, then the bar and attaches again, so each device sits on the run the plan draws to
  it (the dish and storage diffusers on the back rooms, MA-1 on the make-up run, the EG-1 grilles
  on the restroom exhaust; before, an attach ran after the main and kitchen branch and pulled them
  all onto those). The make-up air and both exhausts go on no system, and the make-up run is laid
  from its register to MAU-1 (the back-rooms run passes over MAU-1's drop on the sheet, so traced
  from the drop it tapped RTU-1's back rooms). The finished takeoff reads RTU-1 · 2,650 designed /
  3,000 capacity ✓, three rooms served, and a Static path from RTU-1 down the supply main.
- **Left alone**: how the app gives a NEW run its system (A3): a hand-traced exhaust or make-up run
  still takes the active group, so chapter 7 still reads 4,575 on RTU-1 (the dossier's T2, a
  product call for the tester).
- **Tests**: duct-model.test.js (the room rule, the in-room part of a run, the no-room case, the
  fallback; two runs off one point as roots with no tap, the designed air and a static path);
  course-hvac.spec.js (chapter 5's attach hangs both east dining diffusers on the main and DINING
  reads ✓; chapter 8's Finish reads 2,650 and walks the supply main, the dish diffuser on the back
  rooms).

## fix(learn): the wording, counts and one loose check the tester dossiers found beside the trade questions (DS-AGENT-NITS, 2026-09-27)

The four tester dossiers (journeys/plans/TESTER-DOSSIER-*-2026-09-27.md) each ended with a "Not
trade: for an agent" list: things wrong on a card or in a plan that need no one with the trade to
say which side is right. This does those, one entry per dossier; the items that follow a tester's
ruling stay in the lists with that note.

- **Plumbing course.** `riser:traparm` passed on ANY 4 ft reading on P-601, so the floor drain's
  2" arm, dimensioned 4'-0" under the slab, passed too. The step now takes the kit's measure proof
  (the same one the Prove it steps use): a circle at each end of the lavatory's arm, r 18 so the
  dimension 15 pt under the pipe counts, and the reading only counts with a click in each; a
  4'-0" read anywhere else says "but not at the lavatory". The 14'-0" left standing from Prove it
  draws no hint on entry (the HVAC `depth` step's pattern). New spec case in
  course-plumbing.spec.js, red on the old check. Words: `fixtures:keys` no longer promises "ten
  little 1/2" lines" (only the primer row is added), `waste:layer` counts the red note's words as
  seven, and chapter 2's done text has the 22 fixtures under seven schedule tags (U-1 is not on
  P-101).
- **The plumbing tour.** The `wsfu` card says the 2 typed is hot and cold together and the cold
  pipe carries 1.5 of it per lavatory; the `size` card says the water card reads 4.5 WSFU, not 6,
  for the three lavatories. Checked against the live card ("1″ holds · 4.5 WSFU downstream ·
  4.8 fps ✓ · 3/4″ would do"). It answers PT-TRADE's question before it is asked.
- **WATER-PLAN.md §7.** The worked example read 4.5 WSFU as about 4 gpm and a public flush-tank
  water closet as 2.5 WSFU; the tables (water-model.js, water-model.test.js) say 8.7 gpm and 5.
  Every number after them is recomputed from the model: 3/4″ cold at 7.9 fps, 1″ hot at 4.8,
  19.5 WSFU and 1-1/4″ once the closets join. Documentation only.
- **Electrical course.** `sheet:panel` and `circuits:homerun` described the homerun arrows by
  their aim, which is drafting: the arrows are sideways stubs, and LP-1-9's points away from the
  panel. The cards now read them by their tags (every tag names LP-1; the LP-1-1 arrow sits beside
  the west wall's receptacles and does not show the path). `devices:gfci` counts twenty-one
  receptacles. ELECTRICAL-COURSE.md drops the "same string" finding (T7: the card no longer says
  it). **The Bid Check fill row** printed the feeder "4 3/0 THHN + 1 #6 THHN G":
  `formatConductorSpec` (conductor-model.js) now writes an aught size with its #, "4 #3/0 THHN",
  while the stored gauge stays bare ('3/0', the key the fill and voltage-drop tables read); the
  spec still round-trips through the parser. Pinned in conductor-model.test.js.
- **HVAC course.** `sheet:what` has the legend's counts the right way round (four kinds of duct,
  three of grille); `diffusers:rest` and chapter 3's done text no longer promise a ✓ the Rooms row
  never draws (it reads "needs 1,200 · served 1,200" and the ⚠ goes); `exhaust:makeup` opens with
  what the sheet shows, MAU-1 dropping in at the east wall and a 20x16 duct to MA-1, not the
  restroom step's leftover spiral line. `main:trace`'s "the corner" waits on T3.

## feat(save): a lean permissions read, behind a fallback until its RPC is applied (MAP-PERMS, 2026-09-27)

`refreshProjectPermissions` (save-engine.js) runs on every checkout-channel UPDATE, subscribe,
tab return, turn-in and recovery, and it read `list_accessible_projects` to keep one row's
`can_edit`, `can_check_out` and `checked_out_*` fields: every project the user can see, each
with its whole takeoff (`data`). For an admin or overseer that is the whole projects table per
refresh, on the connection the autosave shares (DECOMPOSITION_MAP.md D28).

- **The RPC, drafted, NOT applied**: `supabase/migrations/20260927194936_get_project_permissions.sql`
  creates `get_project_permissions(p_project_id uuid)`, one row: the list's columns in the list's
  order minus `data`, `pdf_path` and `pdf_hash`, every expression copied from the list's latest
  definition (20260831100000), the list's access rule (owner, any share, admin, overseer) plus
  `p.id = p_project_id`. No row when the caller cannot see the project, which the client reads
  as "no longer have access", the verdict the list's missing row gave. Same security model:
  SECURITY DEFINER, `search_path = public, auth`, execute for `authenticated` and `service_role`,
  anon and PUBLIC revoked. One difference, on purpose: it is declared `stable`.
- **The client asks it first, over both transports**: the supabase-js call and the raw-fetch twin
  (`rawGetProjectPermissions`, over R21's `rawRpc`) the recovery machinery takes when the client
  is wedged. A missing function answers PGRST202 (supabase-js puts the code on its error; the raw
  fetch sees a 404 whose body carries it): the same refresh falls back to the list, logs
  `permissions_rpc_missing` once, and latches, so the missing RPC is not asked again every
  refresh. A client recycle clears the latch, so a long-open tab meets a freshly applied
  migration. A clean PGRST202 is a server answer, not a wedged client: it is never recorded as a
  supabase-js failure. A bare 404 without PostgREST's code does not latch.
- A refresh whose project changed while the read was in flight now stops instead of applying an
  answer for the old project (the lean row names only the project it was asked about; the new
  project's own load refreshes it).
- Self-release, the expiry routing and the force-turn-in notice read the same fields and are
  unchanged. bid-chip's menu, pdf-intake's match, load-project and bid-board still read the list.

Pinned by three save-engine.test.js cases (the lean answer applied with the list never read and a
missing row meaning no access; PGRST202 to the list once, latched, cleared by a recycle; the raw
path's lean read, its 404 fallback and latch, and a non-PostgREST 404 not latching). The test
stubs now answer `get_project_permissions` the way prod does today (PGRST202), so the existing
permission tests walk the fallback. **Left for the developer** (PUNCHLIST MAP-PERMS): apply the
migration on the owner's go, then delete the latch and the list fallback.

## fix(learn): the electrical course's sensor step holds until a stray OS mark is undone (PP-OS-STRAY, 2026-09-26)

The persona pass's prober put a fourth OS mark on a plain S switch in chapter 3's `lighting:os`
and the step passed: its check read only that the MEN, WOMEN and STORAGE doors were marked, so
the extra sensor rode into the tally and every card after it. The step now applies the rule the
same pass gave the tours' `place` steps: it passes when the three doors are marked AND the OS
counter has no mark on E-201 outside those three circles (the tourKit's `markZones` /
`strayMarks`, radius 12, the one the door check already used; no new kit helper). While a
stray stands, the hint says where it is, "The OS mark at the DISH door is a plain S switch, and
it still counts in the tally", when it sits on one of the sheet's four plain switches (named
the front exit, the server station, the kitchen (west), the DISH door), or "An OS mark away from
the three doors" otherwise, and says to undo it with Ctrl+Z or a right-click Delete. The step
still draws no circles (finding the three is the question), and Count the three for me still
marks only the three. Pinned by a course-electrical.spec.js case: three doors plus a mark on the
DISH door's switch holds the step and names it; the stray removed, the step passes.

## feat(rules): the HVAC rules the course teaches enter the rulebook (RULEBOOK-GAPS, 2026-09-26)

The HVAC third of RULEBOOK-GAPS. The HVAC course's six `rulesExempt` steps, the ones the lesson
rules check listed as teaching code the rulebook did not hold, now name rules, and
`node scripts/check-lesson-rules.js --gaps` lists only the plumbing and electrical gaps. Four new
rule files, all `status: draft` with an empty `used_by` until a person with the trade signs them:

- `hvac.exhaust.hood-makeup-air` (IMC 508.1): a hood's exhaust is replaced by make-up air that
  runs with it, interlocked with its fan. Both make-up steps name it (chapter 3's `balance`,
  chapter 7's `interlock`).
- `hvac.diffuser.neck-velocity` (convention): the 400 to 600 fpm band at a diffuser neck, and
  the card's worked example, 150 CFM through an 8 in neck at 430 fpm. Draft with no code pointer,
  on purpose: the app's neck suggestion reads a CFM-to-neck table (`NECK_SIZE_TABLE` in
  duct-model.js), not the band, and that table's 14 in row runs near 655 fpm, above it, so there
  is no number in code a pointer could pin. The body's Verify line names HC-TRADE, which questions
  the band itself.
- `hvac.damper.fire-damper` (IMC 607.5.1): a listed fire damper where a duct passes a rated wall,
  none in a grease duct. Named by `dampers`, `nodamper` and chapter 9's `rows`. Its Verify line
  asks which subsection the kitchen wall falls under (fire wall, barrier or partition carry
  different exceptions).
- `hvac.ventilation.outdoor-air` (IMC 403): the outdoor-air minimum, per person plus per floor
  area, that chapter 9's OA row asks the estimator to find on the schedule. The card teaches no
  rate and the rule states none.

The NFPA 96 step (`nodamper`, no damper inside a grease duct) needed no new file: the applied
`hvac.duct.grease-duct` already says a grease duct takes no damper of any kind, so the step names
it. The values that are not numbers ("required", "interlocked") render as they are on the rule
pages and in the § popover. One side effect worth knowing: fpm now belongs to two rules, so an
fpm figure on an unannotated step is flagged only beside the subject of one of them, where
before `hvac.duct.schedule-factors` owned the unit alone; no step's fpm was judged by it before
(`--trace`).

## feat(rules): twelve electrical rules the course teaches enter the rulebook as drafts (RULEBOOK-GAPS, 2026-09-26)

The electrical third of the punch row RULEBOOK-GAPS. The electrical course had twelve steps
that cite a code section the rulebook did not hold, each carrying a `rulesExempt:` that said so.
Each section is now a rule file in content/rules/electrical/ with `status: draft`, written in
the course's words and cited by section, and the twelve steps in features/course-electrical.js
name them in `rules:` instead. Fifteen rules, because three steps cite more than one section
and two sections are cited twice (240.4(D) by Read a row and Why #12, 310.16 by Read a row and
Read the one-line), which is one rule each:

- `elec.panel.working-space`: NEC 110.26(A), 36 in deep, 30 in wide, 6.5 ft high
- `elec.conductor.small-protection`: NEC 240.4(D), 15 A on #14, 20 A on #12, 30 A on #10 copper
- `elec.conductor.ampacity`: NEC 310.16, 200 A for #3/0 copper in the 75 °C column
- `elec.gfci.non-dwelling`: NEC 210.8(B), restrooms, kitchens, 6 ft from a sink
- `elec.emergency.battery-duration`: NEC 700.12, 90 min
- `elec.egress.illumination`: IBC 1008.3, 90 min
- `elec.lighting.occupancy-sensors`: IECC C405.2.1, the rooms on sensors (words, no number)
- `elec.emt.support`: NEC 358.30(A), 3 ft from a box, 10 ft along the run
- `elec.disconnect.within-sight`: NEC 440.14 (words)
- `elec.hood.shunt-trip`: NFPA 96 10.4.1, a standard (words)
- `elec.circuit.fixed-equipment`: NEC 210.23 (words)
- `elec.ground.equipment-conductor`: NEC 250.122, #6 copper for a 200 A breaker
- `elec.ground.electrode-conductor`: NEC 250.66, #4 copper for #3/0 service conductors
- `elec.service.load-calculation`: NEC Article 220 (words)
- `elec.emt.bends`: NEC 358.26, 360° of bends between pull points

Every value row holds the number its card teaches, and the lesson rules check now reads the
cards against them: `--trace` shows the working space's 36 in, the 20 A and 15 A, the 6 ft, the
90 min, the strap's 3 ft and 10 ft, the feeder's 200 A and the 360° agreeing. None has a `code:`
pointer and `used_by` is empty: the app applies none of them yet, and each page says so. Each
body ends with a "Verify against your edition" paragraph naming what a tester should check
(renumbered sections between editions, exceptions the card leaves out) before it is `applied`.

Two units were picked so the check reads only what it should: the ampere is `A`, which only
these rules carry, and the bends are `° of bends`, not `°`, so a "45°" snap or a "Rotate 90°"
button elsewhere is not read as a bend. `rules/`, `sitemap.xml` and the `sw.js` stamps are
regenerated. `node scripts/check-lesson-rules.js --gaps` now lists seventeen gaps, the plumbing
and HVAC ones; the RULEBOOK-GAPS row stays open for them and for the tester's signature.

## feat(rules): thirteen plumbing rules the course teaches enter the rulebook as drafts (RULEBOOK-GAPS, 2026-09-26)

The plumbing third of RULEBOOK-GAPS. The eleven plumbing course steps that cited a section the
rulebook did not hold (`rulesExempt`) now name a rule each, thirteen rules in all, because two
steps cite two things a plumber reads as separate rules (indirect waste and trap primers,
cleanouts and vents), and the trap-arm table is one rule the riser step and the Bid Check step
both name. Each is `status: draft`, `used_by: []`, no `code:` pointer: written in the course's
words and cited by section, never the code text, and applied by nothing in the app yet. A person
with the trade signs each before it is `applied`.

- `plumb.waste.indirect` (IPC 802), `plumb.trap.seal` (IPC 1002.4, seal 2 to 4 in):
  "What the FD keynote costs".
- `plumb.drain.slope` (IPC Table 704.1, 1/4, 1/8 and 1/16 in/ft by size),
  `plumb.waste.grease-interceptor` (IPC 1003.3), `plumb.drain.cleanouts` (IPC 708.1, 100 ft),
  `plumb.vent.trap-protection` (IPC 901.2, 1 in w.c.): Chapter 4.
- `plumb.trap.arm-length` (IPC Table 909.1, 5 / 6 / 8 / 12 / 16 ft by trap size),
  `plumb.vent.terminal` (IPC 903, 1 ft above the roof as the course teaches it, 10 ft and
  3 ft from an opening, 7 ft on a used roof): Chapter 5; the arm rule also on "What the rows mean".
- `plumb.gas.pipe-sizing` (IFGC 402.4), `plumb.gas.appliance-shutoff` (IFGC 409.5, 6 ft),
  `plumb.gas.hood-shutoff` (NFPA 96 10.4), `plumb.hanger.steel` (IPC Table 308.5, 12 ft
  horizontal, 15 ft vertical): Chapter 6.
- `plumb.drain.dfu-capacity` (IPC Table 710.1(1), a 3 in and a 4 in drain at three slopes;
  the course's 36 and 180 DFU): "What the rows mean".

Three card sentences changed so the lesson rules check can hold them to their rule: the trap arm
card says "six feet" (it said "six", which the check could not read as a length), the gas hanger
card says the steel row "is still a draft" (it said the rulebook had none), and the Bid Check
reveal writes the P-501 load as 47 fixture units and the sewer as 180 DFU at 1/8" per foot (a
card that names the DFU rule may say DFU only for a number the rule holds). Two rule titles were
narrowed so their subject words stop matching unrelated cards ("Trap arms", "Vent terminals").

Doubts for the signing: the course card and the sample riser cite the trap-arm table as IPC
Table 1002.2, which is the UPC's (3 ft 6 in at 1-1/2 in); the IPC's is Table 909.1, whose 6 ft
the card teaches. The gas line's hanger at 12 ft is IPC Table 308.5's steel figure; the fuel gas
code (IFGC Table 415.1) supports 1-1/4 in steel gas pipe at 10 ft. The IPC leaves the vent's
height above the roof to the jurisdiction. Each rule's "Verify against your edition" names its own.
`node scripts/check-lesson-rules.js --gaps` now lists only the electrical and HVAC steps.

## fix(persona): the first full persona pass, and what it changed (PERSONA-PASS, 2026-09-26)

Row PERSONA-PASS, run as PERSONA-PLAN.md lays it out, over every teaching set: the three tours, the
blank tour, the 13 lessons and the 27 course chapters, 44 sets and 373 steps, 265 of them doing
steps. The digest is [PERSONA-PASS-2026-09-26.md](journeys/plans/PERSONA-PASS-2026-09-26.md); how it
ran, what it cost and what to change next time is PERSONA-PLAN.md "Pass 1 results (2026-09-26)".

**The numbers.** The text pass, five persona kinds on every set, wrote 1,048 findings (644 gap,
296 wording, 53 suggestion, 30 code-claim, 14 stall, 11 false-pass). It flagged 21 doing steps in 16
sets for the live pass, which ran each of them on all four devices (51 findings); the prober ran
every doing step of those 16 sets (99 steps, 37 findings) and the no-work sweep opened all 265 doing
steps on two devices with no model (one flag, by design). The merge made 1,121 findings into 896
groups, and a stronger model replayed the 212 worth it: **63 real, 117 false leads, 31 opinions, 1
trade question**, 30% real (the text pass 25%, the live pass and prober 40%), about 30 mechanisms.
The prober paid best: 16 of its false passes were real, most of them a wrong value reaching the bid.

**Checks that passed the wrong thing**, now held with a hint that names what is off: the plumbing
tour's line type (any fresh type; now 1in PEX), the electrical tour's line type (any raceway and
conductors; now EMT, 3/4", 3 #12 + 1 #12 G), its counter (a Single Pole receptacle; now the duplex)
and its ceiling (any height; now 10'-0"), the HVAC tour's diffuser (any CFM; now 150) and its room
(any type and heights; now Office, 9 and 12), the electrical and plumbing tours' place steps (a
stray mark stayed in the tally), the HVAC course's `main:arm` (Insulation at None), the four proof
steps (any SUMMARY row's breakdown; now the one the card names, through two new kit helpers,
`lessonKit.detailOpenFor` and `detailMiss`, that read the breakdown's title), and the Fixing
lesson's Delete area (a box over the whole plan; now the kitchen drains must survive it).

**Wording.** The three courses' finish cards promised a lay-it-all button that has not existed
since the no-do-it-for-me rule, and sent the reader to "the status line", an engine word no card
defined: both gone, the line is "the line beside Show me where on this card". The four Bid Check
tick cards now start "In the left sidebar", so a tablet is told to open the drawer, and say one
click signs the row. The HVAC tour's duct card and the course's main trace name the Duct size box
S opens and the row to click; the tour's Bid Check lights the Curb & power row it names (it lit
Fire dampers, below the fold at 1280 × 720); the course's "why" says three step-downs, not four, and
no longer claims the ductulator agreed with every printed size. Six box cards say "in the shaded
band, outside the dashed line", where "anywhere inside the shaded boundary" failed a box drawn
inside the dashed line, and so does the hint. The lessons' opening step no longer lights the
header's Upload PDF over the card's own button. The rest, one line each: the homerun card states
the raceway and conductors it pointed at; "make-up" gets its 1 ft; "the airside chip Exhaust" is
Airside Exhaust; the riser's cleanout card gives the route to make CO Cleanout; the gas hangers card
names the child-count form's fields; Counting defines "arm" and gives the tablet route to Counter
Settings, Notes gives the tap path and calls the RFI filter a button, Organize says "the COUNTERS list" and lets the layer take any name, Repeats
names the multiplier field (a tablet does not focus it), and Deliverables says what the two pricing
apps are.

**Left for the trade.** The replay also found five items already listed in EC-TRADE, HC-TRADE and
PC-TRADE (E-501's two 208 V two-pole circuits, the service rise, the leftover "Spiral round" line,
the HVAC main's size changes, the trap-arm table), each a row that says someone with the trade
settles it before anyone edits it. This branch left them alone; the digest counts them as the
pass's recall signal.

**Drafts, rows and the harness.** The Learn guide gets "Words the cards use" (armed, the line
beside Show me where, the palette, a chip) and a box bullet that says how the band and the dashed
line work; no rule draft, since every citation the pass questioned is one of the 29 RULEBOOK-GAPS or
a TRADE item. New rows: PP-DUCT-SUGGEST (tester: the Duct size box's suggestion against the
course's printed main), PP-OS-STRAY (agent: the OS step ignores extra marks), and three calls,
PP-TRIM-TITLE, PP-WHOLE-SKIP and PP-DUCT-CHIP. The harness takes `"right":true` on `clickZone` and
`clickAt` (the live personas stalled on every context-menu step without it), and the text pass reads
rules/rules.json as the plan always said (`{{RULES}}` in text.md, pinned in persona-harness.test.js).
Row PERSONA-PASS is closed.

Pinned where a spec could: tutorial.spec.js "The tours hold a wrong value" (a 2in PEX,
a 1/2" raceway, an 11 ft ceiling and a 149 CFM diffuser each hold their step with a wrong-value
hint, and the card's value passes) and lessons.spec.js "the proof step wants the breakdown the
card names". The prober's episodes on the old checks are the red half (written after the
fix, not before it); these are the green. Writing them found the tours'
own do-it-for-me seams trusting the lenient finders (a wrong type or counter already there, the
seam made nothing): they read the strict ones now. The plumbing tour's pinned card text follows its
reworded box line. `npm run check` is green; tutorial, lessons, tour-blank and the three
course specs pass (113), and persona-harness.test.js (10).

## refactor(palettes): the Chain, Drop and Highlights palettes share one drag, and a cancelled touch drag lets go (R20, 2026-09-26)

The decomposition map's R20, both items, and its defect D43. The three floating palettes drag
by their title bar and remember the spot per device, and each carried its own copy of the same
forty lines to do it, the same down to the comments: only the ids, the storage key and the
width fallback (300 for Chain, 200 for the other two) differed. That code is one helper now,
`App.makeFloatingPanel({ panelId, headId, closeId, posKey, defaultWidth })` in the new
features/floating-panel.js, returning `{ applyPos, wireDrag }`. Each tool makes its own inside
its `wire()`, at call time, so the three keys (`chainPanelPos`, `dropPanelPos`,
`highlightPanelPos`) and every id stay where they were. The rules they shared carry over as
they were: a stored spot that no longer fits the viewport is ignored and the CSS dock wins, a
drag stays inside the viewport with the head 60px clear of the bottom, and a press on the ×
never drags. The open, close and collapse lifecycle stayed in each tool; it wraps the tool's
own sync and tool enum, and little of it would share.

**A cancelled touch drag lets go (D43).** A drag ended only on pointerup. When the browser
cancels a touch instead (a system gesture, a palm, a call coming in), it sends pointercancel and
never pointerup, so the drag's move handler, with its old offset, stayed on the title bar and
dragged the panel on the next movement over it. The helper ends a drag on either, and a
cancelled drag keeps and remembers the spot it reached, like a drop.

A feature file rather than the app.js registry block: the helper is forty lines with no app.js
dependency, and three other extractions are working in app.js today. It loads just before
chain.js. Tests first: drop-mode.spec.js and highlight-labels.spec.js pin drag persistence the
way chain.spec.js pins `chainPanelPos` (green before the change; the Drop case also pins the
viewport-fit fallback), and mobile-touch.spec.js drives a real touch drag over CDP on each of the
three palettes, cancels it, and reads the title bar's listeners (red before the change: the
move handler was still bound).

## refactor(draw): the sheet legend is its own file, and the duct pass is one function (R24, 2026-09-26)

The decomposition map's R24, all three items. canvas-draw.js had grown from 766 lines in July to
1,940, and two stretches of it were separate things sharing a file. Nothing drawn changes: a
37-scenario call-log dump (every duct sub-pass, selection and export envs, all three legend styles
on the plan and in ink, the grid) is byte-identical before and after, and render-pixels.spec.js
passes against its committed baselines before and after. canvas-draw.js is 1,409 lines now.

**The sheet legend and the grid are canvas-legend.js.** `createCanvasLegend(deps)` owns
`computeLegendRows`, `legendHasRows`, `resolveLegendStyle`, `legendSheetFactor`,
`drawSheetLegend`, `drawLegend` and `drawGrid`, moved verbatim. It reads nothing of
`drawAnnotationsCore`'s, only deps and the geometry, icon and duct-model helpers by bare name.
`hexToRgb`, `lineStyleToDash` and `DUCT_LEGEND_SWATCH` moved with it, since the legend and the
grid were their only readers. It loads right before canvas-draw.js, and `createCanvasDraw` composes
it over the same deps and returns the same keys in the same order, so app.js's `canvasDraw.*`
reads did not change. Under node, canvas-draw.js reaches the file through a guarded
`module.require`. The legend, grid and helper tests moved to canvas-legend.test.js and call
`createCanvasLegend`; canvas-draw.test.js keeps one test that the composed keys paint exactly
what the legend's own do. The new file has its tag, its precache entry (build:sw), an eslint group
and a Files row.

**The duct pass is `drawDuctOverlay`.** About 240 lines of duct painting inside
`drawAnnotationsCore` (the true-width ghost, the flex leaders, the run strokes and size chips, the
fitting markers, the rise and drop markers) are one closure-level function, called at the same
point in the paint order, after the polylines and before the highlights. It takes
`(ctx, ann, env, state, lo)`: the map's recipe also passed `lw`, which the pass never reads.

**One end tick and one ghost band.** The quick-line and polyline passes each built an identical
`drawPerpTick` closure; it is one top-level `drawPerpTick(ctx, tc, endPdf, tangentPdf, tickLen,
color, lw)` now. `strokeDuctGhostSpans(ctx, verts, spans, orientation, eff, pxPerPt, tc, color)`
is the ghost band's stroke, exported beside `ductGhostWidthPx` and called by both the committed
painter and the live draft in features/duct-tool.js. The draft clears its dash and resolves its
own scale (the page's when there are no annotations yet) before the call, so the committed path
never touches the dash. canvas-draw.test.js pins both helpers.

## refactor(export): Download, Export PDFs and the note and highlight pages render sheets through one pipeline (R25, 2026-09-26)

The decomposition map's R25. The sheet raster (plan, marks, JPEG, a jsPDF page) was written out
nine times: four in the header Download (features/output.js), three in Export PDFs
(features/export-pdfs.js) and two in the note and highlight bundles (features/pdf-bundle.js).
It is written once now, in features/pdf-bundle.js: `rasterPageCanvas` / `rasterPageJpeg(page,
{ scale, overrides, annotations, quality })` render a sheet (annotations omitted = the active
layer, a layer's annotations = that layer, null = the plain sheet) and `addImagePage(doc, img,
{ caption })` puts it on a page, edge to edge or, with a layer name, captioned with a 14 mm margin.
`runSpecificPagesExport` moved there from export-pdfs.js, built on those two, and is registered
again as `App.runSpecificPagesExport` (R16 had removed the registration because nothing read it;
both the Export PDFs dialog and the Download read it now).

**Download is the shared export with its own selections.** `downloadCurrentPageAsPdf` builds a
selection per mode (this sheet or every sheet, marked; active layer or every layer), calls the
shared export at scale 4, JPEG 0.95 and the Export settings' marker and line sizes, and keeps its
own file names, button-title progress and `export_pdf` event. Where the Download copies had
drifted from Export PDFs, the difference is an option on the shared export, never unified:
`ensureActiveCanvas` (Download makes sure each sheet has a layer before reading it),
`captionSingleLayer` ("this sheet, every layer" captions a sheet even when it has one layer),
`skipSheetsWithoutLayers` ("everything" adds nothing for a sheet with no layers; unreachable
behind ensureActiveCanvas, kept for fidelity) and `progressNoun` ("Exporting plan n/N" on "every
sheet"; the one-sheet modes still show only "Downloading…"). Every download keeps its name, page
count, page size and captions:

| Mode | File | Pages | Captions |
|---|---|---|---|
| this-canvas | `takeoff-page<N>_<project>.pdf` | 1 | none, the sheet edge to edge |
| all-canvases | `takeoff-page<N>_all-canvases_<project>.pdf` | one per layer | every page, even a one-layer sheet |
| all-pages | `takeoff-all-pages_<project>.pdf` | one per sheet | none |
| all-pages-canvases | `takeoff-all-pages-canvases_<project>.pdf` | one per layer | sheets with 2+ layers; a one-layer sheet is plain |

One small equivalence: "everything" on a one-layer sheet drew that layer's annotations by name and
now draws the active layer's, which on a one-layer sheet is the same layer (getActiveCanvas falls
back to the first canvas).

**The note and highlight pages render each sheet once.** Both bundles cropped every item out of
a fresh 4x raster of its sheet, so a sheet with twelve highlights was rendered twelve times. A
one-sheet memo now renders each sheet once per export (the items run sheet by sheet; the last
sheet is dropped before the next renders, so a big set never holds every sheet's raster at once).
The pages they add are the same.

Pinned first, green on the base before anything moved: output.spec.js "Download modes" captures
each of the four downloads and reads it back with the vendored pdf-lib (file name, page count,
each page's size against the sheet, the caption strings), including "this sheet, every layer" on
a one-layer sheet. pdf-bundle.spec.js adds the render count (one print render per sheet for the
highlights and the notes bundles; it fails on the base with two). output, export-pdfs, bid-basis,
pdf-bundle and copy-layers specs green.

## refactor(save): the engine folds its repeated blocks and takes the visibility, connectivity and autosave timers (R21, 2026-09-26)

The decomposition map's R21, its first two items. The third, the lean permissions read (map
D28), needs a Supabase RPC migration and waits on PUNCHLIST `MAP-PERMS`; nothing here touches
it. save-engine.js stays one file, as the map's section 5 asks: the work is inside it.

**Three folds inside `createSaveEngine`.** A save that has just created a project's cloud row
adopts it in three places (the manual save's no-PDF insert, its pending-hydration catch-up and
the autosave's first insert), and each copied the same ten lines: the id, the cleared expiry
attention, the checkout subscription, the owner, and the viewer and lock fields. They are
`adoptNewCloudProject(projectId, ownerId)` now. The autosave's graduation cleanup of the
anonymous `'local'` backup stays at its call site, as the map said. doTurnIn shaped a failed
pre-check-in save three times (the autosave twice, the PDF upload once); `turnInSaveBlocked(result,
label, stage)`, nested beside `tTurnIn`, logs `turn_in_blocked_by_save_err` and returns the
result. `rawCheckInProject` and `rawListAccessibleProjects` were the same POST-and-parse body with
a different path and body; `rawRpc(name, body, signal)` holds it and both are one line.
`rawProjectsUpdate` and `rawProjectsInsert` keep their own error contracts. One wording changed:
the check-in's HTTP failure reads `Raw check_in_project failed: …` (it said `Raw check_in`), the
RPC's own name like its twin's. No test or spec read the old text.

**Stage 7, the timers.** The bodies of the visibilitychange, online and offline listeners and
the autosave interval moved into the engine as `onVisibilityChange(visibilityState)`,
`onOnline()`, `onOffline()` and `autoSaveTick()`, with `lastHiddenAt` (read only by the
visibility handler). app.js keeps the three `addEventListener` lines and the `setInterval`, so
the timers are still found where they were, now under `// SECTION: [sync] Visibility & timers`.
The bodies went over as they were, reading the client and the suspend flag through the ctx the
engine already had. Six app.js wrappers lost their last caller in the move (`runRecoveryProbe`,
`recycleClientIfWedgedOnIdleReturn`, `probeCheckoutLock`, `handleBackgroundCheckoutExpired`,
`saveDebugRunId`, `uploadLocalPdfToCloudIfNeeded`) and are gone, so app.js lints with no
warnings as before; the App registry's delegates for the ones features use are unchanged.
app.js went from 7,891 lines to 7,787.

**Tests.** save-engine.test.js gains fifteen cases. Five pin the folded blocks (both adopt paths
set the owner and lock fields and subscribe to the new row, the autosave one drops the local
backup; a failed pre-check-in save logs its label and stage and returns the save's message or
the refresh prompt; the check-in RPC's body and the missing-token throw). They pass on the old
file and the new one. Ten drive Stage 7 with a fake clock: hide flushes a dirty lock holder and
not a non-holder or a suspended session; a return past `LONG_IDLE_PROBE_MS` runs the connection
probe, forces the JWT refresh and adopts the new session, replaces a wedged client with the
fresh session, probes the lock on the new client and reads the permissions through the raw-fetch
twin (the client probe's failure marks supabase-js as recently bad); a short return only reads
the session; a healthy client is kept and an expired lock goes to the background recovery; a
signed-out return stops after the probe; online and offline log and repaint the bell, and online
probes only after failures; a tick saves a dirty takeoff, skips clean, signed-out and suspended
sessions, records a failure and backs off, and routes an expired checkout. The map said nothing
covered the long-idle return; these ten were red before the move. The self-release classification
and its dormant `?ff=self-release` flag are untouched (their save-engine.test.js cases pass).

## refactor(context-menu): the right-click menu on a mark is its own feature file (R22, 2026-09-26)

The decomposition map's R22, both shard findings. The menu that opens when you right-click or
long-press a mark was the largest cohesive block left in app.js, and nine of its row handlers sat
under a SECTION marker named "Canvas Repair modal wiring" that held nothing but a pointer comment.
It is features/mark-context-menu.js now: `showContextMenu` (which rows show and what they say),
the nine handlers (Edit note, Line Properties, the repeat-drop row, Show/Hide Length, Assign to
Group, Edit room box, Edit zone multiplier, Edit zone scale, Delete), the capture-phase Escape that
closes only this menu, and its click-away. app.js went from 7,891 lines to 7,596.

Nothing moved changes behavior. The code went over as it was apart from `App.*` reads at call
time, one `activeAnnotations()` helper for the ten copies of "the current page's active
annotations", and one `hideMenu()` for the ten copies of the class removal. Every dep was
already on the registry, so nothing new is published; the map's second finding was right that
`countItemsInRect` is not a dependency. `handleContextMenu` stays in app.js and its one dispatch is
`App.showContextMenu(x, y)`, which is also the seam drop-mode, duct-b19b and tutorial drive.
`strayDeviceAttachTarget` stays where R14 put it, in features/duct-suggest.js, and the menu still
reads it guarded. The four rows another feature binds (CFM for this one, Attach to nearest run,
WSFU for this one, Name highlight) are still shown from here and still clicked there.

**Listener order.** The Escape listener used to register while app.js loaded. The new script tag
sits right after tool-context-menu.js, ahead of drop-peek.js and rules.js, the two files that add
capture-phase keydown listeners at load, so one Esc over an open menu still closes the menu and
nothing else. The click-away is its own listener now instead of the first line of app.js's shared
one; that one still closes the canvas, export and download menus, and each menu closes on its own
test, so the order does not matter. The misnamed marker is gone and the section index regenerated.

## refactor(settings): Project Settings has its own feature file, and the header output menus join the Copy and Download menus in output.js (R23, 2026-09-26)

The decomposition map's R23, both items, the split half. MAP-NOSUPA had already moved the
Project Settings doors out of app.js's `if (SUPABASE_ENABLED)` block (that was the bug half);
this moves the modal and the header's Export and Show Report menus out of app.js. Nothing moved
changes behavior: the functions went over as they were apart from `App.*` reads at call time,
and app.js calls the two new sync functions, guarded, where their lines used to run. app.js
went from 7,891 lines to 7,446.

**features/project-settings.js** (new) owns `openProjectSettings` behind both gears, the Hide
marks eye, the footer Help fold, `syncProjectSettingsRows` with the trade, code editions,
jurisdiction, occupancy and ceiling / make-up handlers, the Groups gate (`groupsUiVisible`,
`turnOnGroups`, the Use groups switch), the local rows (Add pages, Download PDF, Macros, Clear
page and Advanced's Load test PDF, Export, Import, Canvas Repair and Empty cache) and
`closeProject`. The names the other files and the specs read stay the same:
`App.syncProjectSettingsRows`, `App.groupsUiVisible`, `App.turnOnGroups`, `App.closeProject`.
`App.syncProjectSettingsChrome` is the settings-row slice of updateUIInner, the rows that show
or hide for the session (Close project, Add pages, Download PDF, the Sheets row, Share, Save,
Advanced and its rows, and the Use groups switch's pressed state). As the map's skeptic said,
most of the stretch it pointed at was other chrome (the upload buttons, the header Share, the
sidebar logo's share, the phone view-mode class, Rotate page); that stays in app.js, and about
forty lines moved. app.js calls the slice right after its `.supabase-only` pass, where the
first of those rows used to be set, so that pass still never resets a row the slice sets. The
cloud rows stay in the SUPABASE_ENABLED block with their own gates: the checkout strip
(`openProjectSettings` reaches it through `App.updateSettingsCheckoutSection` only when
Supabase is on), Load, Manage, Share's click, and the Manage, Bid review and admin reload
visibility rows that come after the `.supabase-only` reset. Two new publish-only deps:
`App.toggleHideMarks` and `App.IS_DEV_HOST`. The emptied app.js marker is
`// SECTION: Project Settings pointer`.

**The header output menus** went into features/output.js, which already owned the Copy and
Download menus beside them, not into a new file. The Export and Show Report openers
(`#exportDropdownBtn`, `.export-dropdown-option`, `#printReport`, `.show-report-option`) are
bound there at load, and the Show Report close goes through the file's `closeScopeMenu`, which
did the same two steps. `App.syncOutputMenus` is updateUIInner's output-row block: the bundle
buttons, the report-data probes, the copy, report and Export PDFs buttons, the Export menu and
its rows, the Download mode rows and the scope qualifiers. updateUIInner calls it just before
`App.updateBurgerMenu`, because the drawer copies the visible download and export rows. The
copy menus' This sheet rows used to be set after the drawer and the header-collapse check;
they are set in `App.syncOutputMenus` now, next to their Everything rows. The drawer copies
neither, and they sit in closed menus that take no header width, so nothing on screen changes.
The marker left in app.js is `// SECTION: Macros & custom-icon tips openers`.

The context menu's Assign to Group check and the header [Close] now read
`App.groupsUiVisible()` and `App.closeProject()`.

Pinned before and after by settings-modal, supabase-disabled, codes, groups-per-project,
trade-quick, close-project, add-pdf-pages-canvas-jump, header-overflow, mobile-burger-menu,
import-clear, view-only, bid-switcher, room-sizer, esc-dialogs, output and course-hvac:
129 passed before the move and 129 after. The readers of the moved names were run after it too
(tutorial, lessons, esc-ladder, menu-clamp, b20-patrol, header-strip-trade, drop-mode,
duct-deferred, bid-check): 94 of 95 passed, and the one miss, the scale lesson timing out on a
shared machine, passed alone, as did lessons.spec.js whole (26 of 26).

## refactor(report): the duct and water tables in the printed report are built by their schedules, and a fitting is named in one place (R19, 2026-09-26)

The decomposition map's R19, both items, cut the way its skeptic asked: only the duct and water
sections moved. The circuit schedule and Bid Check tables have no second copy anywhere, so moving
them would only have split each one's HTML from its email text; they stay in report.js. Nothing an
estimator sees changes.

**The tables move to their schedules.** report.js built the Duct Schedule and Water Sizing tables
itself, with its own fitting names, its own joint label and its own copies of the schedules'
formatters, which is how its water verdicts drifted from the modal before MAP-REPORT-WATER. Now
features/duct-schedule.js registers `App.buildDuctReportHtml(schedule, esc)` and
features/water-schedule.js `App.buildWaterReportHtml(schedule, esc)`, built from the words the
modal and Copy Schedule already use: the duct LF cell is the modal's `lfLabel`, and the water rows
share new `runText`, `totalServesText`, `unservedText` and `footText` helpers with Copy Schedule and
the modal's foot. `buildReportHtml` places them through one optional guard, `appBuild`: no schedule
or no builder, no section. report.js passes its own `escapeHtml` as `esc`, so the markup and the
escaping are what they were.

**report.js's own repetition.** The seven registry adapters (rooms, duct, water, child counts,
conductors, circuits, Bid Check) differed only in the App name and the fallback; they are one
`appRollup(name, fallback)`. The prologue the builders shared (scope, annotation source, group
names, the aggregation walk, the child and conductor rollups) is `rollup(options, untaggedName)`.
The map counted three copies; getTakeoffToolingPayload carried a fourth. An untagged group is
named 'Untagged' in the report and the email text and null in the /Tooling text and the payload,
as before. The email text's five trailing blocks each re-opened the Takeoff Summary banner by
hand; they go through `pushSection(heading, rows)`. report.js went from 991 lines to 872.

**One fitting-label table.** A fitting type was named in five places: the schedule, the report,
the reclassify menu (without the Volume damper row), the sidebar's per-run line, and the static
path's words. duct-model.js now holds `DUCT_FITTING_LABELS` (the title, '90° elbow' to 'Volume
damper') and `DUCT_FITTING_WORDS` (singular and plural) beside `DUCT_FITTING_TYPES`, exported, and
`DUCT_EQ_FT_LABELS` is that words table rather than a copy of it. `DUCT_ROUND_STICK_FT` and
`ductJointsLabel(row)` ("6 joints @ 10'") name the joint count once; the schedule's `lfLabel` reads
them, and with the duct table gone from report.js that is every place the label prints. A new
fitting type is now named in duct-model.js and nowhere else, and a duct-model.test.js case fails if
the two tables and the type list fall out of step. report.js reads no duct-model.js name any more,
so eslint's `projectGlobals` lost `ductRowLabel` rather than gaining the new names.

**Proof.** A throwaway harness seeded twelve projects (empty; duct counted, factor, grease with flex
and rooms, a multiply zone, an unscaled second sheet; water, public and private; electrical with
circuits, child counts and a ticked Bid Check row; everything at once, as electrical and as HVAC)
and wrote `buildReportHtml` (every sheet, each sheet, merged layers), `getEmailTextSummary`,
`getPipeToolingSummary` (plain, scoped, one sheet), `getTakeoffToolingPayload`, the has-data probes
and the paste summary: 180 outputs, identical byte for byte before and after, with the two new
builders confirmed live in the after run. duct-schedule, water-schedule, circuits, bid-check,
duct-sidebar, duct-fittings, takeoff-handoff and output pass unchanged, as do child-counts,
bend-fittings, copy-tooling-feet, conductors, duct-b19b, copy-layers, duct-stumbles, room-sizer,
water-bidcheck, duct-static, duct-bidcheck and export-pdfs.

## refactor(app): five stretches of app.js move into the feature files that already own them (R14, 2026-09-26)

The decomposition map's R14, all five items. Each was code that lived in app.js while the file
that owned its data or its dialog sat beside it. Nothing moved changes behavior: every function
went over verbatim apart from `App.*` reads at call time, and app.js calls it, guarded, at the
point its block used to run, so updateUIInner does what it did in the same order. No new shell
file. app.js went from 8,290 lines to 7,891.

**The edit-status banner and the Set Scale chrome.** updateUIInner built the header banner
(`[Turn In]`, `[Check out to Edit]`, Unsaved / Save, "… is editing", Viewing only, the expired
re-check-out) inline, eighty lines from the click handler in features/turn-in.js that answers
those buttons. It is `renderEditStatusBanner()` there now, reading `App.isCheckoutExpiredAttention()`
for the expired branch and applying the R1-RECLICK hold in the same file. The Set Scale header
button, the sidebar button and the sidebar readout are features/scale.js's `syncScaleChrome()`.
The map's skeptic was right that the two sidebar surfaces were not one copy: the button styles an
unlabelled value `.scale-value` and the readout card `.scale-px`. They draw through one
`scaleDisplayHtml(scale, pxLine, valueClass)` with that class as its parameter, and the 1.5 KB icon
is a module-level const instead of a string rebuilt on every render. The old and new functions
were run side by side over five scales (none, unlabelled, labelled, temporary, labelled and
temporary) and wrote the same markup, titles, classes and styles.

**The sidebar section controls.** The six collapse toggles were one copy each; they are one
`bindCollapse(stateKey, sectionId, iconId, triggerId)` in features/sidebar-lists.js, where the
trigger is the chevron (which stops the click, so the section title's settings dialog stays shut)
or, for Lines and Groups, the title. The three search inputs, the inline filter buttons with their
two-line toast, and Done reordering moved with them, and `App.syncSidebarFilterButtons()` draws
the filter buttons from updateUIInner. The filter-scope getters and setters and
`syncFilterScopeSegment` stay in app.js, as the skeptic said they must: boot calls the setters
before any feature file loads.

**The Multiply Zone and grid origin openers.** The X tool's second corner and the context menu's
Edit zone multiplier set up one dialog in two ways; both call features/zone-modals.js's
`App.openMultiplyZoneModal`, `{ rect, counts, lenStr }` or `{ editIndex }`, which returns false
when the edited zone is gone so the menu keeps its target as before. `multiplyZonePreviewText`
had no other caller and moved with it. The grid's Set origin on page pick is features/grid.js's
from arming to Apply: the canvas click hands its point to `App.commitGridOriginPick(pdf)` and the
Esc ladder's rung (features/esc-ladder.js since MAP-ESC) calls `App.cancelGridOriginPick()`.
grid.spec.js gains the case the map asked for first, green on main before the move: Set origin
on page, a real click on the plan, Apply, then Esc during a second pick.

**The report menus' click-away.** app.js's document click listener closed and re-parented the
Show Report, Copy to /Tooling, TakeoffTooling and Copy Summary menus in four near-identical
blocks. features/output.js has one listener over a four-row table and its own `closeScopeMenu`.
app.js keeps the context, canvas, export and download menus. The listener now runs after
app.js's instead of inside it; each menu closes on its own test, so the order does not matter.

**Two duct helpers.** `strayDeviceAttachTarget` (the Attach to nearest run rescue) is
features/duct-suggest.js's, beside the row it binds, and `ductDeleteSummary` (the Delete Area
preview's "61' · 438 lb, 2 fittings") is features/duct-sidebar.js's, beside the tally it quotes.
app.js's context menu and `openDeleteZoneForRect` call them guarded; the tour and the HVAC course
already read the first through `App.*`.

Pinned before and after by reclick-hold, close-project, view-only, scale-reedit,
scale-modal-clamp, sidebar-lists, sidebar-usage-filter, lessons, tutorial, zone-modals, grid,
output, copy-layers, menu-clamp, bid-switcher, duct-b19b, duct-stumbles, esc-ladder, esc-dialogs
and tool-resets: 210 tests, 208 passed and 2 skipped after the move (turn-in-self-release is
cloud-gated and skips without dev-auth secrets). On main the same run had 207 passed and one
tool-resets pixel count off by one under load, which passed alone.

## refactor(learn): the three courses run on one runner in the lesson kit, and share its helpers (R15, 2026-09-26)

The decomposition map's R15, both items. The plumbing, electrical and HVAC courses each ended in
the same sixty lines: the progress map, a loop registering a `course:<id>:<chapter>` tour per
chapter, `startChapter`, the Learn menu section's renderer, the empty-canvas and Project Settings
doors, and the `?course=` / `?chapter=` routes. They differed only in the course id and the two
door ids. Now features/lessons.js has `lessonKit.registerCourse({ id, chapters, doors: { hint,
settings } })`, which does all of it and returns `{ start }`, and each course's tail is one call
plus the three names its spec and the persona driver read (`App.startChapter…`, `…Ids`,
`…Reference`), unchanged.

The Learn list's row markup was a fourth copy, in `renderLearnList`. The map's skeptic doubted
sharing it was worth it (the lessons' list adds the read-only suffix, `data-lesson` and a scroll to
the lit row); all three fit a parameter, so the lessons' list and every course section now draw
through one `renderRows`: the row's data attribute, the noun in "All 9 chapters done" and the
scroll are passed in, and a chapter has no `readOnly`, so its minutes read as before.

The helpers the courses had copied moved into the kit, and the lessons use them where they had
their own inline copy: `pts` / `raw` / `planFeet` (flat point lists on the P-101 shell),
`markMissing(c, spots, pageIdx)` (P-101 unless a page is named, the plumbing copy's default),
`dropAt(spot, ft, pageIdx)` (also the Measuring lesson's riser), `openBidCheck()` and
`tickManual(id)` (also the Check lesson's Open it and Tick it), `readerFeet` / `feetFor`, `guide`,
`rectsOf`, and `memoProof(key, make)`, the once-built measure proofs, keyed `lesson:…` and
`<course>:…` so no two owners share one. The HVAC course's `guide` was never called and is gone.
`byTag` and `circlesOn` stay in each course: they differ on purpose.

`tickManual` keeps the kit's own writer. The map asked for the tick to go through a door
features/bid-check.js publishes, so the row's writer and its telemetry would be used, but there is
none: the row's click toggles `bidCheck.manual` inline, and a toggle is not what a step's action
wants (a tick already made must stay made). A registered writer in bid-check.js is the follow-up,
left for the Bid Check work in progress there.

Nothing a reader sees changes, and a step's shape does not: `check-lesson-rules` reads the same 292
steps, teaching-labels.test.js finds the same six files, and `App.tutorialDoStep` runs the same
actions. The courses still read the kit once at load, for `registerCourse` (lessons.js loads
first; the map's D38), and everything else at call time. The three course files went from 823,
690 and 709 lines to 725, 609 and 640; lessons.js grew from 917 to 1,043. Pinned by
course-plumbing.spec.js, course-electrical.spec.js and course-hvac.spec.js (every chapter's
do-it-for-me path, courseDone, the doors and the routes), lessons.spec.js (the Learn menu, every
lesson) and tutorial.spec.js.

## refactor(bid-check): Bid Check owns the export gate, works out its rows once per redraw, and resolves every contributed table one way (R13, 2026-09-26)

The decomposition map's R13, with its defect D25, in the map's order.

**Once per redraw (D25).** On a project with duct or water runs, every updateUI built the whole
Bid Check twice. `renderBidCheck` computed it for the sidebar, then asked for the badges on Copy
to /Tooling and Export PDFs, and the badge code's `gateStatus` computed it again from nothing: the
full duct schedule, a static-path walk per ESP group per sheet, the water schedule, and on an
electrical bid the circuit schedule. Now `renderBidCheck` hands the check it has to
`renderBidGateBadges(check)`, and `gateStatus(check)` reads it. Only the gate's click
(`runBidGate`) computes a fresh one, since the runs and ticks may have moved since the last
redraw. No memo per `dirtyGeneration`: with the second walk gone nothing else in a redraw computes
the check, and report.js's reads belong to a report build, not a redraw.

**The gate moved.** The export gate, its acknowledgment memory (D18), its one toast and the badges
moved from features/duct-bidcheck.js to features/bid-check.js. They read the whole panel and have
served water since WATER-PLAN rung 6, so they were never duct's, and the two files called each
other (the panel asked duct-bidcheck.js for the badges, which asked the panel for the check).
`gateScope` is now `GATE_CONTRIBUTORS`, a list of predicates (`App.hasDuctRuns`,
`App.hasWaterRuns`); a trade that contributes a table adds one. The names follow the owner:
`App.runBidGate` and the spec seam `App.isBidGateAcknowledged`; `ductBidGateHandles` is the
file-local `bidGateHandles`, since the advisory beside it was its only reader. The rename
was mechanical, so the two callers (features/output.js `runGatedCopy`, features/export-pdfs.js's
`#specificPages`) and duct-b19a.spec.js changed in the same commit and no alias was kept:
output.js reads the gate guarded, and an alias would have hidden a caller the rename missed.
duct-bidcheck.js keeps `getDuctBidCheck`, the statics, `hasDuctRuns` and the depth line. No new
shell file, and nothing an estimator sees changes: the same toast, badges, wording and telemetry.

**One row resolver.** duct-model.js and water-model.js carried the same resolver and the same
unresolved split, line for line. Both are bid-check-model.js's now, `resolveBidCheckRows(table,
inputs, ticks)` and `bidCheckUnresolved(rows)`, with two node cases, and `ductBidCheckRows`,
`waterBidCheckRows` and their `*Unresolved` twins are one-line delegates, so duct-model.test.js
and water-model.test.js pass unchanged. The map's skeptic warned that both models sit in the plain
browserModule eslint group with no cross-file globals, and that their tests require them bare. The
choice: a guarded lookup beside each footer's own guard, `window.BidCheckModel` in the browser
(bid-check-model.js loads before both) and `module.require('./bid-check-model.js')` under node, so
neither the eslint group nor any test preamble changed. The scope and ticks both contributors
copied (`scopeOf`, `manualTicks`) are one helper, `App.bidCheckScope(opts)` returning
`{ pageIndices, getAnn, ticks }`, which getBidCheck reads too.

Pinned by the new D25 case in duct-bidcheck.spec.js: a duct trunk and a cold water run, one
`App.updateUI()`, and counters on `App.getDuctBidCheck` and `App.getWaterBidCheck` read 1 and 1
(2 and 2 on main), with the badges still showing. bid-check, duct-bidcheck, duct-b19a (gate
memory, one toast), water-bidcheck, export-pdfs and output are green, as are the specs that read
the panel (the three courses, lessons, tutorial, duct-static, duct-orientation, duct-b19b,
bend-fittings, codes, rules-chip) and the model tests.

## refactor(save): one payload builder and one hydrator for every project intake (R12, 2026-09-26)

The decomposition map's R12, all five items. A project's fields were listed by hand in about fifteen
places, and the copies had drifted. The cloud save, the autosave and Export Canvas each typed the
project payload, and the IndexedDB backup a fourth copy. Six feature intakes carried their own copy of
the hydrator: both canvas-only branches of cloud load, the sheets built from a cloud PDF, both
PDF-first intakes and Import Canvas. The drift showed: a bid opened without its PDF kept the last
project's rooms and zoom cap; uploading its PDF brought the marks back but not the layer each sheet
was on; every intake merged the saved duct knobs over the CURRENT project's, so a knob a bid never
saved took the last bid's value; one PDF intake set the trade and codes twice; and the boot pre-apply's
Discard list missed the header pins, so a declined session's pins rode into the next plan.

save-utils.js now writes the payload once. `buildProjectData(state, { customIconPaths, maxZoom,
bakeFrame })` is the cloud row's `data` and the Export Canvas file: save-engine.js sends it for the
manual save and the autosave through one `projectPayload()`, and app.js `buildCanvasExportData`
returns it. `buildTakeoffBackupData` keeps the backup's own shape (the device's display and export
preferences, the pages as arrays, no version or zoom cap) over the same `projectPayloadFields`. The
payload is the same keys with the same values as before; only the key order changed.

annotation-model.js `hydrateStateFromProjectData(d, opts)` is the one hydrator, and every intake calls
it. The options carry what the intakes did differently: `scaleFallback` (Import Canvas's legacy one
`scale`), `legacyScales` (the old page-array scales, for the cloud-PDF and PDF-first intakes), and
`trimLayers` (the layer map kept to the sheets the plan has, for the PDF-first intakes and the
import). It returns `{ pageEntries, appliedPages }`, which Import Canvas uses for its "Applied marks
to N of M pages" toast. Each intake keeps its own extras: the toast, the reconcile, the undo clear and
`hydrateProjectFromCloudRow`. `applyTakeoffBackupToState` stays separate, since the boot pre-apply and
the spec seams rely on its merge (absent = keep).

The project's own fields are one exported list: `TAKEOFF_BACKUP_PROJECT_FIELDS` beside
`PALETTE_FIELDS`, with `CARRIED_VIEW_FIELDS` naming the legend, zone and grid settings among them
and `freshProjectFields()` giving what a project that never set the rest starts from. The boot
pre-apply's Discard restores exactly that list (the header pins are on it now), and
`resetLocalSessionState` assigns `freshProjectFields`, which gives the same values it typed before.
The codes read through constants.js `normalizeProjectCodes`, which the hydrator's own copy
duplicated.

duct-model.js `normalizeDuctSettings(raw)`, beside `DUCT_SETTINGS_DEFAULTS`, is the one rule for the
Duct Schedule's knobs: the defaults under the saved values, then the clamps the schedule's getter
applied. Both hydrators read the knobs through it, so a bid saved without one gets the default. The
schedule's getter normalizes `state.ductSettings` in place (a caller holding the object still writes
to state's own copy), and its six knob inputs and the ductulator suggestion fall back to the table
instead of typing 15, 40, 0.08, 1200, 0.10 and 6 again. No number in the table changed.

The blank sheet every PDF intake starts from is `makeBlankPage(pdfPage, label, rotation)`, and a
whole document is `buildBlankPagesFromPdf(pdf, planName)`, with the "plan, p2" name in
`defaultPageLabel`. Cloud load, the last-session restore, the view link, the fresh upload, Load test
PDF and both Prepare PDF paths use them, and the append preview uses the name rule. All three are
published on App. The three App registrations the old intakes read and nothing reads now
(`DUCT_SETTINGS_DEFAULTS`, `normalizeProjectCodes`, `normalizeWaterSettings`) are gone.

What an estimator sees change: a bid opened without its PDF no longer carries the last project's
rooms, zoom cap or duct knobs, and gets back the layer each sheet was on when its PDF is uploaded; a
bid saved without a duct knob gets the default rather than the last bid's; and discarding the
last-session offer puts the header pins back too.

Pinned by save-utils.test.js (the payload, the empty-session defaults the hand-typed payloads wrote,
and the backup's shape over the shared fields), duct-model.test.js (the normalizer: nothing saved,
a saved knob, and every illegal value reading as its default), and annotation-model.test.js. The
MAP-QUICKKEYS round trip now reads its key lists from the two builders, and an espree walk proves that
neither save-engine.js nor app.js types a payload and that the manual save, the autosave, Export
Canvas and the backup each call a builder. New cases: a backup with every field set changes exactly
the palette, the project fields and the sheets; `freshProjectFields` covers every project field but
the carried ones; the duct knobs over the defaults in both hydrators; each option; the canvas-only
hydrate; and the blank-page helpers. pdf-upload.spec.js adds a canvas-only bid getting its PDF
(the layer map, trimmed to the PDF's sheets, the duct knobs over the defaults, the rooms dropped),
red on the old pdf-intake.js. Left: the backup applier still copies Quick Keys plain (the lifecycle
rule would clear the Artboard-seed flag, which the pre-apply's Discard does not restore), and the
legend, zone and grid settings are still merged over the session and carried into the next project.

## feat(tooling): a new shell file needs only its tag, and a sw.js stamp conflict resolves with one command (R06, 2026-09-26)

The decomposition map's R06, both items. Every new shell file cost four hand steps, and one of
them was copying its path into sw.js's `PRECACHE_URLS`, which the build only checked one way
(a tag with no list entry failed; the list itself was typed by hand). Now `npm run build:sw`
writes the whole `PRECACHE_URLS` literal the way it already wrote `CACHE_VERSION` and
`PRECACHE_SHA256`: every root-absolute `<script src>` and `<link href>` in app/index.html in
document order, the font files `vendor/fonts/fonts.css` names, the icons the manifest names, and
last a short `PRECACHE_EXTRA` kept by hand in scripts/build-sw.js for what code fetches with no
tag (`/app/` and `/app/index.html` for the offline shell, the render worker, the pdf.js worker,
`rules/rules.json`), each with its reason beside it. Each group carries a comment line in sw.js.
`--check` fails when the list is stale and names the URLs it would gain or lose, so a new shell
file needs only its tag and a rerun. A relative `src` or `href` in the shell is now a build error
(it would resolve under `/app/` and precache the wrong path). The old one-way coverage gate is
gone, since the list can no longer miss a tag.

The list holds the same 167 URLs as before, none added and none dropped; the order changed (tags
first, in the shell's own order), so `CACHE_VERSION` changed once and returning browsers install
the worker again, a normal deploy.

The second half: both sides of nearly every merge restamp sw.js, and the stamp lines conflicted
by hand ever since. `npm run build:sw -- --resolve` settles it: it splits a conflicted sw.js into
its two sides (plain or diff3 markers), and when they differ only inside the three generated
blocks it keeps our side and restamps from the merged files, so either side would do. A hunk in
the worker's hand-written code is refused with the file untouched, for a person to settle. This
was chosen over the map's `.gitattributes` merge driver, which needs a `git config` line in every
clone and quietly falls back to a normal conflict without one. Resolve the other files first, then
run it and `git add sw.js`.

New [build-sw.test.js](build-sw.test.js) (`npm run test:unit`): the tag, font and icon readers, the
derived list holding every tag, font, icon and extra exactly once, a fresh stamp being a fixed
point, a sw.js missing `/app.js` failing `--check` with `+ /app.js` and the build putting it back,
the `PRECACHE_EXTRA` entries coming back after a restamp that lost them, `--resolve` settling a
conflict in all three blocks (one in diff3 style) to the fresh stamp, and refusing one in
`CACHE_NAME`. The CLI cases run the real script on a scratch copy through a new `--sw <file>`
option. AGENTS.md's PWA bullet and ARCHITECTURE.md's PWA / offline section say the new steps, and
the Files table gains a row for sw.js and its stamper.

## fix(settings): Counter Settings shows the ring size its slider sits at (MAP-RING-DEFAULT, 2026-09-26)

The ring size default was 1 while the Ring size slider runs 50 to 200, so Counter Settings
showed "1" beside a slider sitting at 50. The draw reads ring size as a percent of the marker,
and a ring 1% of a 22 px marker is under a pixel: turning Show ring on without moving the
slider drew nothing at all (a pixel probe of one counter at export scale 4 counted the same
pixels with the ring on as off). The draw's own fallback was 100, but only for a 0.

The default is 100 now, the value the slider's markup, the dialog's table and the draw's
fallback already named: a ring the marker's size. Behind the default round marker at full
opacity it sits under the marker, as today's ring did (the probe: 4 more antialiased edge
pixels out of about 4,000); where a marker's shape or opacity leaves it uncovered, it shows. A device that
never turned rings on sees no change. Exact parity with the old 1 was not on offer, since no
slider stop draws nothing.

MAP-SETTINGS (earlier today) started storing the settings per device, so a device that saved
any counter setting since then stored the old 1. `displaySettingsFields` now drops a number
under its slider's minimum (`DISPLAY_SETTINGS_MINIMUMS`, ring size 50, in constants.js), so
that stored 1 reads as the default at boot and is written back as 100 on the next change.

The display-settings fallbacks in app.js (the live and export renders) and canvas-draw.js no
longer repeat the defaults as literals: app.js reads `COUNTER_SETTINGS_DEFAULTS` /
`LINE_TYPE_SETTINGS_DEFAULTS`, and canvas-draw.js, which loads before constants.js, gets them
through a new `getDisplaySettingsDefaults` dep, the ring size and opacity fallbacks included.
The render-pixels baselines are unchanged.

Pinned by counter-settings.spec.js (every slider's number is the one it sits at, on a fresh
device and over a stored ring size of 1) and constants.test.js.

## fix(save): a manual Save of a bid opened without its PDF no longer saves its sheets away (MAP-MANUAL-SAVE, 2026-09-26)

MAP-EMPTY-SAVE held the autosave, the dirty flag and the takeoff backup in the canvas-only state
(a cloud bid open, `state.pages` empty, the saved marks waiting in `pendingCanvasLoad` for their
PDF). The Save dialog was the door it left open. It stayed fully usable there: with the PDF's
storage path still on the row (the pdf_missing branch) it showed Contents with "PDF (in project)",
without it only the "Canvas only" note, and either way Save called `performSaveProjectToCloud`,
which builds the pages from `state.pages` and wrote `data.pages: []` over every mark on every sheet.
A node test sent exactly that payload before the fix.

The engine now refuses the write there: `performSaveProjectToCloud` answers
`{ ok: true, skipped: true, reason: 'canvas_only_pending_pdf' }` the way the autosave does, sends
nothing, clears dirty, and logs a `manual_save_held` event, so no "Save failed" toast and no yellow
bell. The dialog says so before anyone clicks. The Save dialog already carries its "can't save"
states in its own body (the Canvas only note, the sign-in and view-only lines), and a toast would
arrive only after the estimator had chosen to save, so the note is reworded in place instead: the
bid's PDF is not attached, its marks can't be saved yet, choose the PDF first. The Contents list is
hidden and Save is disabled. The dialog reads the state through `App.isCanvasOnlyPending`, the
engine's own test published by app.js. Turn In and the save-before-load gate never reach this path
in that state (they save through `performAutoSave`, which already skips with ok, and Turn In's PDF
upload needs pages), so both still release the lock.

Pinned by save-engine.test.js "canvas-only: a manual Save" (both Include PDF positions send no
update and answer ok, the name is not changed, Turn In still releases, and the same Save writes one
sheet once the PDF is back) and save-project.spec.js "canvas-only" (the reworded note, no Contents,
Save disabled, no write request leaves the page, and the ordinary note and a live Save come back
once the pending load is gone). Both were red on the pre-fix code.

## fix(undo): undoing a page delete puts the sheet back where it was, with its own marks (MAP-PAGE-UNDO, 2026-09-26)

The other half of the decomposition map's R11. Deleting a sheet from the Pages list pushed an
ordinary undo step, and an ordinary step lays its pages back over the live list by position. After a
delete the live list is one shorter, so Ctrl+Z did not bring the sheet back at all: the sheet after
it took the deleted sheet's marks, label and scale, lost its own until redo, and the last sheet's
copy fell off the end. The layer chosen on each sheet came back wrong the same way, and an undo
step recorded on a later sheet before the delete had no sheet left to land on.

The delete now pushes a page-list step, undo-stack.js `pushUndoSnapshotPageList` (published as
`App.pushUndoSnapshotPageList`). It is the ordinary full step plus a record of the list itself: the
page objects in order, which carry the PDF page, the bake frame and the rest with them, and copies
of the two maps kept by page number (`activeCanvasIdByPage`, `peekCanvasIdsByPage`). Undo puts that
list and those maps back in place first, then lays the copied marks, scales and labels over them,
which now line up. The session's own page numbers (the sheet on screen, the selected line and duct
run, the polyline being edited, the Chain start, the last measurement) follow their sheets by
identity, so the estimator stays on the sheet she was looking at. That list of fields is
annotation-model.js `remapSessionPageIndices`, which `deletePageAt` now uses too, so a new field
kept by page number is added in one place. Undo and redo record the opposite step with the same
shape, so redo deletes the sheet again and a second undo brings it back.

Only this step touches the list. An ordinary step still lays pages over by position, since sheets
added without a step (the Prepare PDF append) must survive an undo of an earlier edit. Entries
recorded before a delete are not cleared: the stack is last in, first out, so the delete's step is
always undone before them and the list is back to the shape they were recorded against.

Pinned by annotation-model.test.js (a mark on sheet 3, delete sheet 2, undo: every sheet is its own
object again with its marks, scale, label and layer, the maps are restored in place, the sheet on
screen and the selection follow; the older sheet-3 step then undoes on sheet 3; redo and undo again
round-trip; and an ordinary step leaves an appended sheet alone) and delete-page.spec.js
"MAP-PAGE-UNDO" (three sheets with their own label, scale, highlight and chosen layer; delete sheet
2 from the Pages list, Ctrl+Z, and every sheet, the saved payload and the layer on screen are as
they were; Ctrl+Shift+Z deletes it again). Both were red before the fix.

## fix(icons): a built-in icon picked after an icon search fills in the fixture units, as it did before (MAP-ICON-SEARCH, 2026-09-26)

Found while fixing MAP-ICON-PREFILL. On the Create tab, picking a built-in icon with the name field
empty names the counter after the icon and fills Fixture units from the table (a Shower reads 4 on
a public job). Once she had typed in Search icons, that stopped: the search rebuilt the built-in grid
with a click of its own that filled the name and counted the pick, but never re-read the table, so
the field stayed empty and the counter went out with no fixture units unless she typed them. Clearing
the search did not help, because the cleared grid was rebuilt by the same copy.

The built-in grid has one builder now, `buildCreateIconGrid(icons, selectedIdx)` in
features/counter.js, beside MAP-ICON-PREFILL's builder for the custom grid. The Create panel's prep
builds it and the search rebuilds through it, so the pick cannot drift from the one on open again.
The search keeps its empty state for a word no icon matches and still selects its first result
unless a custom icon is selected.

Pinned by water-fixtures.spec.js: the Shower picked before a search, after searching "shower" and
after clearing the search reads the same name and the same fixture units. It was red before the fix
(4 before the search, empty after).

## refactor(input): a touch tap and a click share one commit path; the touch copy is gone (R08, 2026-09-26)

The decomposition map's R08, with its defect D22. app.js carried `handleTouchAsCanvasTap`, a
144-line copy of `handleCanvasClick` for Quick Line, Highlight, Multiply Zone, Scale Zone, Room,
Delete Zone and Note, called from touchend only when the long-press timer was running. That timer
starts only for a tool that is not an aim tool, and every tool the copy handled became an aim tool
with the loupe work, so a quick tap on any of them already went the other way: the aim timer's
synthetic click into `handleCanvasClick`. Proved before the delete: with a `throw` at the top of the
copy, 40 touch tests (mobile-touch, aim-loupe-phase2, measure-loupe, mobile-burger-menu,
bend-fittings, chain, water-size and tutorial's tablet walks) stayed green, and the only way to reach
it was to change the tool between touchstart and touchend.

The copy is deleted, with the 25px tap allowance it shared (it named only aim tools, so the 10px
move test was always the one in force) and `state.longPressStart`, which only that allowance read.
The long-press branch of touchend now always sends the synthetic click, so a tap on Move or Edit
polyline reaches `handleCanvasClick` the way it did.

D22: the Multiply Zone dialog opens with the caret in the multiplier, and the comment on
`App.focusMultiplyZoneInput` said mouse opens only, since on a phone the keyboard would cover the
preview. The guard it counted on was the copy, which never ran, so a tap focused the field on touch
too. The guard is in `App.focusMultiplyZoneInput` itself now (features/zone-modals.js): nothing on a
coarse pointer (`App.isCoarsePointer`). A mouse still gets the caret, which the Repeats lesson's
"Type 4" relies on.

Pinned by the new R08 case in mobile-touch.spec.js: real touch taps at phone width place a Counter
marker, three Polyline vertices, a Highlight, a Multiply Zone (the multiplier left unfocused, red on
main) and a Note, then reopen the Note with a tap on it. zone-modals, note and tool-resets are
unchanged and green.

## test(specs): a spec boots, opens a plan and collects its console errors through one shared helper (R07, 2026-09-26)

The decomposition map's R07, first tranche. Every Playwright spec carried its own copy of the same
three pieces: the boot wait on `App.bootSettled`, the upload through `#pdfInput` followed by the
wait for the pages list, and a console-error collector with its no-errors assertion. The copies had
drifted: about 180 collectors took every console error, about 70 dropped the config.local.js 404,
and prepare-pdf kept its own pdf.js allowance. A fresh worktree without the stub failed some 150
specs on that 404 alone.

spec-helpers.js at the repo root holds them once. `collectConsoleErrors(page, { ignore })` returns
the live array, minus a line whose source is config.local.js and minus `BENIGN_ERRORS` (today the
pdf.js "multiple render() operations" race), with a non-enumerable `assertNoErrors()`, so an
existing `expect(errors).toEqual([])` still holds. `bootApp(page, { url, viewport, timeout, ready })`
opens `/app/` (or the url) and waits for `App.bootSettled`, plus an optional `ready` condition;
`waitForBoot` and `reloadApp` are the same wait without the goto, or after a reload.
`uploadPdf(page, file, { timeout, waitForPages })` takes a path (a bare name resolves from the repo
root, the default is test-2pages.pdf) or a setInputFiles payload. The helper is not a `*.spec.js`,
so `testMatch` never collects it, and eslint's Node group lints it.

Converted, 332 lines out of fifteen specs for the helper's 110: scale, output, import-clear,
pdf-upload, room-sizer, footer-hint, restore-last-session, bid-switcher, choose-create-line-type,
toast-region, pdf-bundle, header-more, mobile-burger-menu, zoom-canvas-cap and my-settings. They
were chosen by copied lines, leaving out the specs other branches were editing. Two collectors
that allowed one line of their own (output's `[copy]` diagnosis, choose-create-line-type's refused
path data) pass it as `ignore`. restore-last-session's boot-race test now collects console errors
as well as page errors, and still passes. The 127 tests ran the same before and after: 126 passed,
1 skipped (footer-hint's dev-auth test, which needs cloud credentials).

scripts/lib/project-map.js reads a spec's `App.*` names to list the specs that pin each file.
With the boot wait moved into the helper, header-more.spec.js dropped off app.js's list. A spec
that requires a root helper now counts the helper's `App.*` reads as its own (the reads only, not
its text, so a path in a helper's comment pins nothing), and the lists match main's again.

Left for the follow-up, in DECOMPOSITION_MAP.md R07's Landed line: the other specs, 157 of which
still carry 246 copies of the boot wait.

## refactor(registry): 53 App registrations and 18 teaching-kit members nothing read are gone (R16, 2026-09-26)

The decomposition map's R16, with its defects D23 and D24. A registration is a promise that
something reads it, and 53 of them were promises to no one. The project map listed 59 names
registered and read by no other file, spec or script; a whole-word grep of every .js and .html
confirmed 53 of them dead, and the others have readers the map does not see (below). Nothing a user sees changes: every function behind a deleted
line is still called where it was, by its own file.

Gone from app.js: `pushRecentBid`, `syncTradeSegment` (quick-modals.js keeps its own), the
constants `TRADES`, `TRADE_LABELS`, `ELECTRICAL_DEFAULTS`, `HVAC_DEFAULTS` and `CODE_EDITIONS`
(features read constants by bare name), the three model publishes `ConductorModel`,
`CircuitModel` and `BidCheckModel` (every reader uses `window.*`), and the second
`App.SUPABASE_URL`. Gone from the features: `isBendVertexMenuOpen`, `toggleBidMenu`,
`childCountRuleLabel`, `getPanelCrossCheck`, `isHomerunLine`, `lineTypeConductorChip`,
`hideDropPeek`, `drawDuctCalloutRing`, `hideDuctFittingMenu`, `isDuctFittingMenuOpen`,
`setDuctVerticalFt`, `ductRepeatsLabel`, `ductStepDownCandidates`, `applyDeckHeightToRuns`,
`topmostOverlay`, `runSpecificPagesExport`, `setSpecificPagesToMarksOnly`, `hideGhostMenu`,
`applyStripOverflow`, `modalGalleryExitLive`, `noteKind`, `noteTitle`, `notePinInfo`,
`getNotesDisplayMode`, `closeNotesLedger`, `copyLayerPickerModel`, `doOpenTakeoffTooling`,
`titleFromPdfFilename`, `QUICK_KEY_SLOTS`, `refreshSettingsReviewRow`, `ruleChipLabel`,
`closeRulePopover`, `isRulePopoverOpen`, `getFooterTotalsCached`, `addPageTextLoadedListener`,
`blankTourSteps`, `tryTurnIn`, `doTurnInAndHandleResult`, `getWaterServedForLine`,
`waterSideFieldValue`, `getWaterSettings`, `buildWaterScheduleText` and `openWaterSizePopover`.
Several were labelled spec seams that no spec ever read. Four functions existed only to be
registered and went with their line: `drawDuctCalloutRing` (unpainted since 30ffd6f),
`lineTypeConductorChip`, `notePinInfo` and `addPageTextLoadedListener`.

The teaching kits lost the members no lesson, course, tour, spec or script reads: tourKit's
`q`, `el`, `wait`, `state`, `ann`, `teachingSetGrown` and `openTeachingSet` (the last two stay,
the tours' own), and lessonKit's `SET_NAME`, `LESSON_SET`, `KITCHEN_FDS`, `BAR`, `STRAY`, `GI`,
`NOTE_SPOT`, `RFI_SPOT`, `isSetOpen`, `inRect` and `arm`.

Kept, because something does read them: `pickScaleForLineType` (lines-list.spec.js checks it by
name), `applyCanvasRepair` and `noteViewerTempScale` (their specs), `lessonIds` (the persona
driver), `modalGalleryReloadCss` (the gallery's phone-width embed calls it in the iframe),
`pageTextLoadedListeners` (tag-reader notifies it), `resolveConfirm` and `closeBidMenu` (the Esc
ladder), `tutorialZones` and `startBlankTour` (specs). Where the project map called one of these
dead, the reason is written into DECOMPOSITION_MAP.md's blind spots.

D23: `App.courseDone` was registered by the plumbing course alone, and the electrical and HVAC
specs called it, passing only because all three courses share one localStorage map and the
plumbing file happened to load. The map now lives in lessons.js, which registers
`App.courseDone`; each course reads and ticks it through `lessonKit.courseDone` and
`markCourseDone` instead of its own copy of the key. D24: teaching-labels.test.js named its six
teaching files; it now finds them (tutorial.js, lessons.js, any tour-* or course-* file, and any
feature file that calls `App.registerTour`), so a fourth course is checked the day it lands.

## fix(esc): Esc and a dialog's × close the dialog on top, never the tool under it (MAP-ESC, 2026-09-26)

The decomposition map's R10, with its defects D04 and D12. Esc walked a 190-line if/else in
app.js's keydown, one rung per dialog, and about twenty dialogs had no rung: Water Sizing, the
fixture-unit override, Learn, the Bid Board, Zoom Settings, Line Type Settings, Name Highlight, the
schedule palette, the admin sub-dialogs and others. Esc left the dialog up and fell through to the
tool rungs, so a polyline being traced lost a vertex behind the Water Sizing schedule, a Quick Line
lost its start, a zone lost its first corner. Their × was no better: it re-dispatched a synthetic
Escape through the same ladder before hiding, so it cost the vertex too.

The ladder is a table now, in features/esc-ladder.js (`App.handleEscape`, called from the same
place in app.js's keydown, so the menus that stop Esc in the capture phase still win). One press
closes one thing: the confirm dialog, the grid origin pick, then the topmost visible dialog. A
dialog with a rung keeps it, in the old order; one without is dismissed on its own, through its
Cancel where it holds something pending (`App.cancelMarkerWsfu`, which existed for this and was
never called; a new `App.cancelSchedulePalette`; the save-before-load Cancel, which does nothing
while its save runs) or a plain hide. The Turn In progress overlay carries `data-esc="none"` and
swallows the key. After the dialogs come the header popovers (the bid menu, the ⋯ tool menu, the
zoom rail), which used to close on their own listeners after the tool had already unwound, and
only then the tool, one step per press. Those steps go through the MAP-RESETS helpers,
`App.clearToolStarts` and `App.resetToMove({ keepCounter: true })`, instead of clearing their own
fields. The schedule box keeps MAP-RESETS' one-press Esc (the box and the tool go together).

A × with `data-modal-close` now dismisses its own dialog through `App.dismissOverlay`, the same
rung or Cancel Esc uses, without touching anything else. With that in place the thirteen × buttons
that were wired by hand (Import canvas, Macros, Quick Keys, Keyboard Map, the schedule palette,
Project Settings, Save Status, Canvas Repair, Manage Icons, My Settings, Count by Page, Share,
Edit session expired) carry `data-modal-close` and lost their own handlers; they keep their ids.
Save Status's rung clicks its Close button rather than the × so the tick timer still clears.

Pinned by the new esc-dialogs.spec.js: over a three-vertex polyline, Esc and the × of twelve
dialogs close the dialog and keep all three vertices (red before the fix on every rung-less one),
plus the fixture-unit override, a rung-less dialog over a rung dialog, the Turn In overlay, the
schedule palette's Cancel and the zoom rail. esc-ladder.spec.js is unchanged and green.

## fix(icons): a custom icon picked after an upload fills in the fixture units, as it did before (MAP-ICON-PREFILL, 2026-09-26)

The decomposition map's defect D34. On the Create tab, picking a custom icon with the name field
empty names the counter after the icon and fills Fixture units from the table (a Urinal reads 5 on a
public job). Once an icon had been uploaded, that stopped: the upload rebuilt the Custom Icons grid
with a click of its own that filled the name and counted the pick, but never re-read the table, so
the field stayed empty and the counter went out with no fixture units unless she typed them.

The grid has one builder now, `buildCreateCustomIconGrid` in features/counter.js (published as
`App.buildCreateCustomIconGrid`). The Create panel's prep builds it, and the upload handler calls
the same builder after it saves the new icon rather than wiring the cells itself, so the pick
cannot drift from the boot one again. The upload's own autofill, which names an empty counter after
the file, re-reads the table too, so an upload called Lavatory.svg fills the field as well. The
Quick Count and Details grids were already right and are unchanged.

Pinned by custom-icon-upload.spec.js: the Urinal picked before an upload and again after it reads
the same name and the same fixture units, and an uploaded Lavatory fills the field both on the
upload and on a later pick. It was red before the fix (5 before the upload, empty after).

## fix(report): the printed report's Water Sizing check says what the schedule says (MAP-REPORT-WATER, 2026-09-26)

The decomposition map's D33. The Water Sizing schedule and the printed report each wrote the Check
cell themselves, and the report's copy had fallen behind. A run under a served fixture's supply
minimum read "under the 1″ fixture supply minimum → 1-1/4″" in the modal and "under the fixture
supply minimum → 1-1/4″" in the PDF, and a run over the cap with no size that passes read "over
5 fps, no size passes" in the modal and just "over 5 fps" in the PDF, which reads as if a bigger
pipe would fix it.

The wording now lives once, in the pure water-model.js: `waterRowVerdict(row)` gives the cell's text
and whether the row is fine. The schedule modal, its Copy Schedule text and report.js's Water Sizing
table all print it (report.js through `window.WaterModel`, the way it reads SupportModel), so the
same row says the same thing on screen, in the clipboard and on paper. The modal's wording was the
right one and is unchanged.

Pinned by water-model.test.js (a passing row, the minimum named, "no size passes", the minimum
winning over the cap, both unsized readings, a bare `waterScheduleRow`) and a water-schedule.spec.js
case that sets up one run under a flush-valve WC's 1″ minimum and one over a cap nothing meets, then
reads each row's Check in the modal and in `buildReportHtml` and wants them identical. Both were red
before the fix.

## fix(pages): deleting a page keeps every later sheet on the layer it was on (MAP-PAGE-DELETE, 2026-09-26)

The decomposition map's R11 (defect D18). The layer an estimator has chosen on a sheet is kept by
page number, in `activeCanvasIdByPage`, and so is the show-layers peek's pick
(`peekCanvasIdsByPage`). Deleting a page from the Pages list moved every later sheet up one but
left both maps where they were, so each later sheet looked up the layer chosen for the sheet
before it, found no such layer, and fell back to its first one. The stale map was then saved with
the bid. The delete lived in the Pages list's renderer and fixed the current page, the selected
line and the edit by hand; the maps were never on its list.

The delete is a model operation now: annotation-model.js `deletePageAt(i)`, published as
`App.deletePageAt`. It splices the page and reindexes, in place, everything the session keys by
page number: both maps, the current page, the selected line and the selected duct run, the
polyline being edited, the Chain tool's start and the last measurement. What lived on the deleted
page goes with it, and every number past it steps down one. The Pages list keeps its part: the
confirm, the undo step, ending an edit on that page, and the redraw. It refuses the only page, as
the trash button already did.

Undo of a page delete is unchanged and still wrong: the snapshot's pages are laid back over the
shorter list by index, so the sheet after the deleted one takes its marks, label and scale.

Pinned by annotation-model.test.js (delete page 1 of 3 with layers chosen on pages 2 and 3, delete
the current page, delete the last page and the only one) and delete-page.spec.js "MAP-PAGE-DELETE"
(three sheets, a second layer active on sheet 3; delete sheet 2 from the Pages list, and sheet 2,
which was 3, still shows its layer, with the shifted map in the saved payload). Both were red before
the fix.

## fix(save): a bid opened without its PDF no longer saves its sheets away (MAP-EMPTY-SAVE, 2026-09-26)

The decomposition map's D29, proved before it was fixed. When a cloud bid opens and its PDF is not
there to be had (the storage object is missing, or none was ever stored), features/load-project.js
opens it canvas-only: the project is open and checked out, the palette is loaded, `state.pages` is
empty, and the saved marks wait in `pendingCanvasLoad` until the estimator re-attaches the PDF. The
engine's only empty-session test was "no pages AND no project", so in that state any edit that
marks the project dirty (a trade picked, a ceiling height, a counter added) armed the autosave, and
the next tick wrote `data.pages: []` to the row: every mark on every sheet, gone from the cloud. A
node test sent exactly that payload before the fix. The 5 second takeoff backup had the same hole
without any edit at all: it wrote the project's backup with no sheets, stamped newer than the row,
and the next load of the bid prefers the newer backup, so re-attaching the PDF then brought back
blank sheets and the first edit saved them.

save-engine.js now names the state, `isCanvasOnlyPending` (a pending canvas load and no pages), and
holds all three writers on it: `markProjectDirty` does not arm, `performAutoSave` skips (clearing
dirty and answering ok, so Turn In and the save-before-load gate go on to release the lock rather
than report a failed save), and the takeoff backup does not write. Nothing is lost by holding: the
PDF match (pdf-intake.js `matchPendingCanvasLoad`) re-hydrates the palette and the marks from the
saved data anyway, and the save runs as soon as the pages exist. A palette-only session with no
pending load (a bid started before any PDF) still saves and backs up as before.

Pinned by save-engine.test.js "canvas-only" (three cases: dirty does not arm; the autosave sends no
update and Turn In still releases, then saves one sheet once the PDF is back; the backup writes
nothing). All three were red on the pre-fix engine (the autosave sent one update carrying `pages: []`, the
backup wrote `pageCanvases: []` under the project's key).

## fix(settings): with Supabase off, the Hide marks eye works and Project Settings has a door (MAP-NOSUPA, 2026-09-26)

The decomposition map's D16, the bug half of R23. A deploy with no cloud config (no
`SUPABASE_URL` / `SUPABASE_ANON_KEY`, so `SUPABASE_ENABLED` is false) is meant to stay a working
takeoff app, and two things were dead in it. The Hide marks eye showed once a plan was open but
did nothing, because its click was bound inside app.js's `if (SUPABASE_ENABLED)` block. And
Project Settings could not be opened at all: `openProjectSettings`, both gears' clicks and every
local row in the modal sat in that same block, and both gears were hidden besides. The header
gear carried `.supabase-only`, and the phone's sidebar-logo gear sat inside the
`.sidebar-logo-icons` wrapper, which carried it too. So Close project, Add pages, Download PDF
and Advanced (Export, Import, Canvas Repair, Empty cache) had no way in.

They are bound above the block now, in a new `// SECTION: Project Settings doors & local rows`:
`openProjectSettings` (it touches the checkout strip only when Supabase is on), both gears, the
eye, the modal's ×, Add pages, Download PDF, Help, Advanced and its local rows, and
`closeProject` with its Project Settings row (`App.closeProject` is published there, and the
check-in it makes goes through `App.checkInCurrentProjectIfHeld` when the block defined it). The
header gear lost `.supabase-only` and shows on every desktop (its `!important` rule no longer asks
for `body.supabase-enabled`); on the sidebar logo the class moved from the wrapper to the user
icon, so the gear shows on a phone and the user icon still hides. The cloud rows in the modal
(checkout strip, Share, Bid review, Load, Manage, the admin reload) were already hidden by the
`.supabase-only` pass in `updateUI`; Save Project to Cloud was not, and now hides too. With
Supabase on nothing changes.

The map had it as about three lines: it counted the eye and the gear's click, but the gears were
hidden and the modal's own rows were bound in the same block, so the eye and the modal came back
dead without them. The R23 feature-file split is still to do.

Pinned by supabase-disabled.spec.js, which boots with `/config.js` routed to an empty script (the
committed config is the only thing that turns the cloud on, so that is the whole seam): on a
desktop the eye blanks and restores the overlay, the header gear opens Project Settings with no
cloud row showing, Help and Advanced open, the × closes, and Close project clears the plan after
the house confirm; on a phone the sidebar-logo gear shows and opens it while the user icon stays
hidden; and with the committed config the phone still shows the user icon beside the gear. The
first two were red before the fix.

## fix(settings): marker size, line width and Snap to 45° stay the way you set them after a reload (MAP-SETTINGS, 2026-09-26)

The decomposition map's R18 (defect D03). The Counter and Line Type display settings (marker size,
opacity, rings, number size, outline, line width, drop size and icon, label sizes, Snap to 45°, the
Lines this-sheet toggle) lived in state and nowhere else, so every reload put them back to the
defaults. AGENTS.md had listed `counterSettings` and `lineTypeSettings` as localStorage keys; nothing
wrote or read them. The IndexedDB takeoff backup did carry both objects, but nothing restored them
from it, and the cloud payload never had them.

The call was made on 2026-09-25: they are the device's, like Hide marks and the sidebar filter, and
never ride the project. app.js now starts both objects from `COUNTER_SETTINGS_DEFAULTS` /
`LINE_TYPE_SETTINGS_DEFAULTS` (constants.js) and merges localStorage `counterSettings` /
`lineTypeSettings` over them at boot through the pure `displaySettingsFields`, which keeps only the
defaults' own keys, each of the default's type, so a key added later keeps its default and a corrupt
field costs only itself. Every writer goes through one door, `App.saveDisplaySettings`: the two
settings dialogs, the header Snap button, the J key and the Lines this-sheet button. The sidebar
filter scope and its two legacy booleans stay out of the blob; they already had their own keys. Both
new keys join the device key list that Clear cached data and reload (and the admin force reload)
clears. A plain sign-out clears none of these device keys, the filter scope included; AGENTS.md now
says so instead of calling that list "the sign-out key list" without explaining it.

The two dialogs' hand-written slider and toggle handlers are now one row each in a `SLIDERS` /
`TOGGLES` table, bound by one loop (the map's binder), with what each field opens at unchanged.

Once Snap survived a reload, the blank tour's copy of it did not: it read Snap when it started and put
it back when it stopped, in memory, so a reader who reloaded mid-tour kept Snap on for good. The tour
now takes the lessons' own device snapshot, `App.lessonKit.rememberDevice({ searches: false })`,
persisted in `clickcount-lesson-device-before` and put back on the next load, and `restoreDevice()`
when it stops. The search words stay out of the tour's snapshot because the tour engine already
clears and restores them under its own key; `restoreDevice` now leaves the words alone when a
snapshot has none. The IndexedDB backup still writes both objects; it is not the restore path and was
left as it is.

Pinned by display-settings-persist.spec.js (marker size, opacity, number size, rings, line width,
label size, Snap and the Lines toggle hold across a reload; a corrupt field falls back; the device
wipe resets them; the blank tour puts Snap back after a reload and after a stop in-session, and the
reader's search word still comes back) and constants.test.js (`displaySettingsFields`). The spec was
red before the fix.

## fix(ghost): deleting a counter, a line type or a group takes it out of every Typical too (MAP-GHOST-DELETE, 2026-09-26)

The decomposition map's R17 (defect D32). A Typical (a ghost) keeps its own copy of the marks it
was made from, outside the live marks. Deleting a counter or a line type from its details modal,
or a group from the group modal, pruned the live marks on every page and left the copies alone.
The Typical went on drawing a deleted counter's markers as default yellow circles, and Stamp put
back marks of a type the palette no longer had: drawn on the sheet, missing from every tally, and
turned into an "Unknown" palette row the next time the bid opened. A deleted group's id rode the
stamp the same way, a group id that names no group, which the report sorts as a second "Untagged".

Both delete paths now reach into the Typicals. annotation-model.js has a pure
`purgeFromGhosts(ann, kind, id)`: a deleted counter's markers and a deleted line type's runs come
out of every ghost on that layer, a deleted group's id is cleared there, and a Typical left
holding nothing is removed, since capture never makes an empty one and an empty one has no bounds
to click. features/ghost.js's `purgeFromEveryGhost` runs it over every page and layer, and over
the Typical riding the cursor, and drops the selection or the open menu of one it emptied.
`performDeleteCounterLineType` and `deleteGroup` call it after the live prune, inside the undo
snapshot they already push, so Ctrl+Z brings the Typical back with the type.

`deleteGroup` moved from features/item-details.js to features/groups.js, the file that owns the
group modals and its one caller, unchanged but for the ghost line. Its callers already read
`App.deleteGroup` at call time. The map's companion fold (openGroupAssignModal onto
refreshGroupAssignButtons) is not in this change.

Pinned by annotation-model.test.js (two counter types in a Typical, one deleted, the other kept;
a line type's straight and polyline runs; a group id cleared while another group stays; an
emptied Typical removed; no ghosts, no src, an unknown kind) and ghost.spec.js "deleting a type or
group reaches inside the Typical" (a counter, a line type and a group each deleted through the app,
then a Stamp from the ghost menu brings none of it back; deleting all a Typical held removes it,
and Ctrl+Z restores it). Both were red before the fix.

## fix(tools): no tool leaves a half-drawn box on the sheet, and a drag that ends off the canvas is saved (MAP-RESETS, 2026-09-26)

The decomposition map's R09, with its defects D05, D17, D21 and D26. Clearing a tool's pending
first point was written out by hand sixteen times, and the copies had drifted. The M key cleared
the line, highlight, zone and chain starts but not the room or schedule corner, so V, one corner,
then M left the dashed purple room box and its W × L readout drawing in Move until another tool
button was clicked. The Note button cleared nothing, so a zone corner kept rubber-banding under it;
Quick Line kept a highlight corner; Esc with a schedule box half drawn fell to the last rung, which
dropped the tool and left the amber box up. The bands were drawn from the start alone, whatever the
tool.

app.js now has one list, `clearToolStarts()`: every tool's start, the ghost in hand and the scale or
measure points. The tool arms in app.js call it after they set the new tool (the buttons, the
counter and line-type selection the sidebar rows and Quick Keys share, the Polyline arms), and so do
the page-switch disarm, the viewer reset, the legend toggle, Set Scale and Esc's last rung, which
now also redraws. `resetToMove(opts)` is the one Move reset for the button and the M key. They still
differ where they always did, and the option names it: M keeps the selected counter and drops a
polyline or duct trace in progress and a pending note; the button drops the counter and leaves a
polyline draft for P to resume. Each rubber band (Quick Line, Highlight, Multiply Zone, Scale Zone,
Room Sizer, schedule box) now draws only under its own tool, as Chain, Delete Area and Ghost already
did, so an arm in a feature file that sets the tool by hand (the Counter dialog, Duct, the schedule
reader) can no longer show a corner left by the tool before. Both helpers are on `App` for the Esc
table that comes next.

Separately, a drag that left the canvas was cut off by the canvas's mouseleave, after the note or
zone had already moved, and nothing marked the project dirty, so the edit waited for some other
change to be saved. A ghost or polyline vertex was not reset at all, and one released outside came
back riding the pointer until the next click. `endPointerDrag({ release })` now ends every mark drag
(a note, its width or font grip, the legend, a zone in Move, a ghost, a vertex). The canvas mouseup
calls it for a release on the sheet, exactly as before; the window mouseup calls it for a release
off the sheet, and leaving the canvas no longer aborts the drag. The mark waits at the edge, follows
again if the pointer comes back with the button down, and is marked dirty and re-tallied wherever the
button comes up. The flags that swallow the click after a release are set only on the sheet, where
a click follows; the legend's release off the sheet used to set one anyway and eat the next real
click. Touch was left alone: it has no note, zone or ghost drag, and its vertex drag already ends on
touchend and touchcancel.

Pinned by tool-resets.spec.js, all seven cases red before the fix: the helpers on `App`; V, one
corner, M (no corner, and no purple on the overlay past the sheet's own); a schedule box and Esc; a
zone corner and the Note button, a highlight corner and Quick Line; a note, a zone and a ghost
dragged off the canvas (moved, dirty, not stuck to the pointer). The ghost case then takes it out and
back in with the button held: it follows, and the release on the sheet arms no capture corner.

## fix(water): a finger reaches the pipe sizes, and a rule used by Water Sizing says so (MAP-WATER-TAP, 2026-09-26)

Two of the decomposition map's confirmed bugs (R03, D09 and D10).

The rule pages and the app's § popover printed "waterSchedule" under Used by for the four water
rules (velocity, pipe ID, fixture supply minimum, the demand curve). The labels were a list in
features/rules.js and a copy of it in scripts/build-rules.js, and water sizing had been added to
neither. They are one list now, `USED_BY_LABEL` in scripts/lib/rules.js, with Water Sizing on it.
build-rules.js prints the pages from it and writes it into rules.json as `usedByLabels`, above the
rules; the popover reads that and prints an id with no label as itself. The loader fails a rule
whose `used_by` names an id that is not on the list, so a rule for a new surface has to add the
surface's name first (content/rules/README.md says so). The four water pages and rules.json are
rebuilt, and sw.js restamped, since rules.json is precached.

The water card's half had already landed on main in the persona calibration (C4 and its review,
2026-09-25): a Pipe size button, the whole card taking a tap on a touch screen, the card wired the
first time it shows rather than on the first S, and its presses kept from the sheet under it. The
map was read before that. The one width nothing pinned was a phone, so water-size.spec.js now taps
the card's text at 375 px, with S never pressed, and sees the sizes open with no vertex placed; the
case fails when the card's touch-screen `pointer-events` or its first-show wiring is taken out.

Pinned by rules.test.js (Water Sizing on the list, every rule's `used_by` labelled, an unknown id
rejected, `usedByLabels` above the rules in rules.json, every rule page printing the label and never
the id) and rules-chip.spec.js (the Water Sizing dialog's velocity chip opens a popover whose Used
by reads Water Sizing). Both were red before the fix.

## fix(duct): changing your mind back to the previous size prices no transition, and the flex and damper knobs refresh the Bid Check (MAP-DUCT-STEP, 2026-09-26)

The decomposition map's R04 (defects D07 and D08). Tracing duct, picking a new size at a vertex and
then the size you had before, at that same vertex, left a boundary with the same size on both
sides: the pick replaced the new segment's size but never looked at the one before it. The
committed run carried a size step from 24×12 to 24×12, and the fitting walk
(`inferAutoDuctFittings`) logged a transition at every boundary without comparing, so the
schedule, the sidebar and the static path priced a fitting that was not there. A pick that lands
back on the previous segment's size now undoes the step: the segment and its recorded step go.
And the walk skips a boundary whose two sides are the same size, so a run saved with the phantom
boundary stops pricing it the next time its sheet's fittings are worked out.

What a pick and an Esc pop do to the draft is now pure: duct-model.js's `ductDraftApplySizeStep`
and `ductDraftPopVertex` (the pop carries the rise/drop prune Esc already did), and
features/duct-tool.js's `applyDuctSizeStep` / `handleDuctEscape` delegate to them.

Separately, on the Duct Schedule's Polish row, the Max flex field and the VD-per-tap toggle
re-rendered the schedule but never ran `updateUI`, so the Bid Check's "Flex drops within max" row
and the static path's damper feet stayed as they were until something else redrew. Both now call
`App.updateUI()`, as the friction and terminal-allowance fields already did.

Pinned by duct-model.test.js (the step, the no-op, the same-vertex replace, the re-pick back at
vertex 1 and deeper in a run, the pop's prunes, and the walk skipping an equal-size boundary);
duct-fittings.spec.js "MAP-DUCT-STEP" (a re-pick back at vertex 1 commits one segment, no step,
no transition); duct-bidcheck.spec.js "MAP-DUCT-STEP" (Max flex 6 to 10 turns the rendered flex
row from ⚠ to ✓ with nothing else done); duct-static.spec.js "MAP-DUCT-STEP" (VD-per-tap off
takes the damper out of the rendered static-path row, 62 to 60 eq ft). All three specs are red on
the pre-fix code.

## fix(save): a restored bid comes back with its own Quick Keys and header pins (MAP-QUICKKEYS, 2026-09-26)

The decomposition map's R02, with its defects D13, D19 and D44. The shared hydrator
(annotation-model.js `hydrateStateFromProjectData`, which the last-session restore uses whenever
the cloud copy is newer than the device's backup, and the view-link boot) never read the project's
Quick Keys or its header pins. The session kept whatever it had, the boot's older bindings, an
Artboard seed or the last bid's, and the next autosave wrote them over this bid's. A cloud bid
opened without its PDF lost its Quick Keys the same way on both canvas-only branches of
features/load-project.js and again when the PDF was uploaded (features/pdf-intake.js
`matchPendingCanvasLoad`), and both pdf-intake paths skipped the header pins and the Groups gate,
as did the device backup applier (`applyTakeoffBackupToState`) for the pins. Import Canvas dropped
the layer each sheet was on, which Export Canvas writes.

The hydrator now applies Quick Keys through `App.applyProjectQuickKeys`, read at call time because
features/quick-keys.js loads after the model is built (node, and a shell without the feature, copy
them plain), and sets the pins from the project, {} when it has none so the trade decides. The
backup applier takes the pins when the backup carries them and keeps the session's when it does
not, like the rest of its merge. The two canvas-only branches and the PDF match apply Quick Keys by
the same replace-or-keep rule; both pdf-intake paths set the pins and the Groups gate. Import Canvas
reads the layer map back, kept to the sheets the plan has.

Pinned by annotation-model.test.js, which reads the key lists out of the builders themselves (the
two save-engine.js cloud payloads, app.js `buildCanvasExportData` and the IndexedDB backup) with
espree, checks the three project builders write one list, and sends a recognizable value for every
key through the hydrator, with the sheets loaded and canvas-only, and through the backup applier: a
key that does not come back fails by name, and so does a new builder key with no sentinel. Red
before the fix on the pins and then on Quick Keys. quick-keys.spec.js adds a restored bid (through
the published hydrator, signed out) and a canvas-only bid getting its PDF; import-clear.spec.js adds
the layer map. All three were red before the fix. Left for the one-contract refactor (R12): the PDF
match still drops the layer map, and the backup applier still copies Quick Keys plain.

## fix(notes): RFI flags and the Notes ledger name the sheet, and a ledger jump opens the note's layer (MAP-SHEETNAMES, 2026-09-26)

The sheet-name and notes-jump part of the decomposition map's R03 (D11, D14, D15). Copy RFI Flags
(features/rfi-flags.js) and the Notes ledger (features/notes-ledger.js) read the sheet name from
`page.name`, a field no page carries (every intake writes `label`), so every RFI row read a bare
"p3" and every ledger heading a bare "p2". Both now read the page's `label` through one helper,
`App.sheetNameForPage` (features/rfi-flags.js), which leaves the name out when
`SheetTitleModel.isDefaultPageLabel` says it is only the intake's file-name default: "p1 P-200 ·
Plumbing Plan" for a sheet read off its title block or renamed, "p2" for "bid-set.pdf, p2".

The ledger's jump wrote `page.activeCanvas`, which nothing reads, so a jump to a note on a layer
other than the active one landed on the page with the old layer still showing: the note was not
drawn and the chip pointed at empty sheet, and the page kept a junk field. It now sets
`state.activeCanvasIdByPage` to the note's canvas id, the way the layer pills do (marking the
project dirty when the layer changed, as they do), before the render.

Pinned by rfi-flags.spec.js, which used to seed `pages[0].name` and so pinned the phantom field:
it now seeds a label and expects it in the row, and expects page 2's file-name label left out. Two
new notes-ledger.spec.js cases: the drawer headings read "p1 · P-200 · Plumbing Plan" and "p2";
and a jump to an RFI on a second, non-active layer makes that layer active, leaves no
`activeCanvas` field, and paints the red pin on the annotation canvas at the note (the same probe
reads nothing there once Main is active again). All three were red before the fix.

## fix(status-bar): a signed-in estimator sees the tool hint and the live readouts (MAP-HINTS, 2026-09-26)

The decomposition map's R05 / D01, after the owner's call of 2026-09-25. The status bar's tool
hint ("Click start point", "Tap second corner") and the live numbers that ride it, the feet-inches
of a Line or Polyline being drawn, the duct trace's "S = size" and pounds, the Chain tool's next
drop and the tag the plan reads beside the Counter cursor, were composed only in the signed-out
branch of features/status-bar.js `updateStatus`. Every production estimator is signed in, so none
of them ever saw any of it, and every spec that pinned the hint ran signed out.

The ladder is now `toolHintFor(state, press, readouts, enums)` in a new pure module,
[status-hint-model.js](status-hint-model.js) (`window.StatusHintModel`, guarded CommonJS footer),
returning `{ text, keyed }`: the hint as shown, and the same hint with any live readout swapped for
its fixed worst-case placeholder, which is what the one-line fit cache measures. The readouts go in
as readers and only the armed tool's is called, so the other three cost nothing per mousemove.
`updateStatus` is four passes: renderSyncIndicators (the dot, square, labels and the mode text the
sync state owns), composeMode (that text plus the hint, negotiated onto the bar), renderTotals and
renderMeasureChip. Signed in, the hint stands alone in the mode, never behind a leading bar; a
signed-in viewer's "Viewing, … is editing" line is unchanged; the signed-in labels ride the fit key,
since "Canvas Uploading..." is wider than "Canvas" at the same width.

One rule changed with it. The fit asked whether the actions still shared the mode's row, which only
holds while the bar without a hint is one line. Signed in, the sync labels alone make it two rows at
769 to 900 px and on a phone, so the hint would never have shown there, even on a phone where the
mode has a zero flex basis and takes no room. The fit now asks whether the hint costs the bar a row
(the bar's height against the narrowest bare text); on a one-line bar that is the old answer, and
the signed-out D19 ladder is unchanged.

Pinned by status-hint-model.test.js (every TOOL's hint in both press words, every readout's keyed
placeholder, a new TOOL fails until it is given a hint or none) and footer-hint.spec.js "MAP-HINTS":
the Line, Duct and Measure hints on a signed-in bar with the readout live and an autosave in flight,
the viewer line exact with Measure armed, a sweep from 1500 px to 375 px where the hint never adds a
row or overflows, and a real dev-auth sign-in that self-skips without DEV_AUTH_*.

## fix(tour): a trade tour started from Learn opens the sample plan, never the sheets that were open (MAP-TOUR-SHEET, 2026-09-26)

The decomposition map's D06 (R03). The three trade tours' welcome passed the moment any plan was
open, and nothing reset it. So a reader who finished a lesson, which hands back to the Learn menu,
and pressed Plumbing tour there ran the tour on the lesson set: the welcome ticked itself on its
four sheets, and the circles of the steps after it sat at the sample plan's coordinates on P-101,
where the 20'-0" dimension they ring is not. Over the reader's own local plan the same thing
happened, and the plumbing and HVAC welcomes stamped their trade onto that plan as well. The
lessons and the blank tour already reset a sample set or asked; the trade tours did neither, and the
two lists of what counts as a sample set disagreed (the lessons knew four, the blank tour six).

Now the tourKit (features/tutorial.js) owns one list, `TEACHING_SETS` (each set's name, the pages it
comes with, and whether LEARN-LEAK watches its palette: every set but the engineered sample plan,
which the reader opens to practise on), and one reset-or-close, `leaveForTeachingSet(route)`: a
teaching set as it came is reset without asking, anything else is the reader's own plan and goes
through Close project, which asks. `openTeachingSet(url, fileName, route)` is that, then the palette
watch, then the intake. The trade tours' Open the sample plan goes through it, and their welcome
passes only once `sample-plan` is the open project, so the trade is only ever stamped on the sample.
The lessons (`openSheetsFor`) and the blank tour (`openBlankSheet`, whose sheet is bytes, so only the
clearing is shared) call the same branch; lessons.js's own `KNOWN_SETS`, `SET_PAGES` and the unread
`App.isTeachingSetGrown` are gone, and LESSON-UPLOAD's `App.isTeachingSetOpen` reads the kit. One
behavior moves with the list: a lesson opened over the tours' sample plan or the engineered sample
plan now resets it without asking, as the blank tour already did.

Pinned by tutorial.spec.js: a lesson's sheets are open, the Plumbing tour starts from Learn, the
welcome waits for its button, which opens the sample plan with no question, clean and stamped
plumbing, and the Measure step's two circles ring the 20'-0" dimension in the open sheet's own text
layer; and over the reader's own plan the welcome waits without stamping a trade, its button asks
Close project, Cancel keeps the plan and its mark, and agreeing opens the sample plan with the
reader's palette. Both are red on the old welcome. lessons.spec.js's guard that a lesson never
replaces the reader's plan unasked stays green.

## fix(chooser): a line-type name, a color or an icon path is text on every surface (MAP-XSS, 2026-09-26)

The first of the decomposition map's confirmed bugs (R01 / D02). The Line chooser
(features/choose-create-line-type.js) wrote a line type's name and color into its list raw, so a
name typed as markup, in a shared bid or in a Canvas JSON import, ran for whoever opened the
chooser; every other list already escaped the name. The same raw concatenation sat in the
Polyline dialog's select (app.js; markup only there, a select drops elements), the header's active
line swatch and counter button, the sidebar's counter button, the counter list's swatch and icon
path, the line-type list's drag-handle swatch, and the Room Sizer's room swatch. All nine go
through `App.escapeHtml` now (`escapeHtmlText` in room-sizer.js), and a comment at each says why.

Pinned by choose-create-line-type.spec.js "MAP-XSS": a line type named as an `<img onerror>` with
a color that closes its style attribute, and a counter whose icon path closes the `<path>` and
opens an `<img>`, show as their own text in the sidebar lists, the header, the chooser and the
Polyline select; nothing runs, no `on…` handler lands anywhere on the page, and the only console
lines are the browser refusing the poisoned path as path data, which is the string staying an
attribute value. The test is red on the pre-fix chooser.

## fix(learn): the reader's own PDF uploaded onto the sample sheets opens as their own plan (LESSON-UPLOAD, 2026-09-25)

Found building LEARN-LEAK: with a lesson's, course's or tour's sample sheets open, Upload PDF (or a
drop) added the reader's drawing to the sample project as another page. It lived in
"sample-lessons" under the sample's name; the next lesson, which resets a sample project without
asking, cleared it and any marks on it; and LEARN-LEAK counted everything made for it as made in
the lesson.

features/pdf-intake.js now treats an upload onto open sample sheets as leaving them: it asks
features/lessons.js (`App.leaveTeachingSheetsForUpload`), which closes the sample, and the upload
opens as the reader's own new plan under its own name. While a lesson, chapter or tour is still
running the reader is asked first, "Leave the lesson?" (or chapter, or tour), with Open my plan and
Cancel (the owner's call); Cancel keeps the lesson and its sheets. A lesson that is no longer
running just closes. The app's own sample opens (features/tutorial.js `openPlanFile`, which the
lessons and courses use too, and tour-blank.js `openBlankSheet`) mark their upload with
`App.markTeachingOpen()`, a one-shot flag the dispatcher clears, so they are never taken for the
reader's. And as a backstop, a sample project holding more pages than its set came with is no
longer reset silently by the next lesson or the blank tour: it goes through Close project, which
asks. Pinned by lessons.spec.js (a running lesson asks, Cancel keeps it, Open my plan opens the PDF
alone with the reader's palette; a lesson no longer running closes without asking) and
tutorial.spec.js (a running tour asks "Leave the tour?").

## docs(map): the decomposition map, remeasured, with the tool that measures it (2026-09-25)

The July map said 44 feature files and an `app.js` on its way to 6.3k lines. By September there were
97 feature files and `app.js` was back at 8.6k, and nothing had noticed, because the map was a document
agents wrote by reading every file. Now the facts it rests on are measured: `npm run build:projectmap`
([scripts/build-projectmap.js](scripts/build-projectmap.js) on
[scripts/lib/project-map.js](scripts/lib/project-map.js), espree) writes `project-map/` (gitignored) in a
few seconds: the `window.App` registry as a graph with guarded hooks, load-time reads and spec readers;
`state` reads and writes through every alias shape; DOM ids by owning modal; functions of 20+ lines by
SECTION (anonymous listeners named, so the 327-line keydown handler shows); the specs that pin each file;
churn since the map's head; near-duplicate blocks; unread registrations and hooks nothing registers.
`--check` joins `npm run check` (thirteen steps, with the lesson rules check that landed the same day) with three invariants and no counts, so it never needs a
restamp: a Files row for every shell script and feature file, no load-time `App` read of a name a later
script registers (the July prepare-pdf bug), no unguarded read of a name nothing registers.
[project-map.test.js](project-map.test.js) drives each invariant red.

The first run found six files with no Files row (bid-chip, hotkey-peek, recent-bids, zoom-ladder, hotkeys,
child-counts; rows added) and an `app.js` SECTION marker (Recent bids) that had swallowed `updateUI` and
`updateUIInner`; the UI Render Functions marker moved below it and a Placing selection marker opens the
selection helpers.

[DECOMPOSITION_MAP.md](DECOMPOSITION_MAP.md) is rewritten from one run of it: eight agents judged one area
each from a fact packet cut from the skeleton, a skeptic per area re-read the code behind every larger
claim and every defect (one defect refuted, about thirty claims corrected), and a synthesis ranked 25
moves with their evidence, recipes and sequencing. The run cost about 4.0M subagent tokens, several times
the estimate; the map says so, for the next refresh. It also turned up real bugs, now `MAP-*` rows in
[PUNCHLIST.md](PUNCHLIST.md): a line-type name written raw into the Line chooser, Quick Keys lost on a
cloud restore, the RFI and Notes ledger sheet names, about sixteen dialogs Esc does not close, leftover
rubber bands after M, a phantom duct transition, and more. The agents also listed where the skeleton
misled them; most of those are fixed in the generator, and the rest are the map's last section.

## fix(tour): the plumbing tour's findings from the persona calibration (2026-09-25)

The persona calibration replayed each finding by real clicks on the old app and the current one.
Seven still held on the current app: C2, C3, C4, C7, C9, C21 and C23. Each was re-verified on this
branch with the harness, on the device the finding names and at 1440 x 900, and fixed where it
starts. C6, C24 and C25 are trade questions for a person, and this change leaves them alone.

**C2, the Chain palette.** At 1280 x 720 the card already kept off the palette, because the step
names `#chainPanel` and lights it. It now keeps off a palette the step does not name as well: the
Chain and Drop palettes, the water size popover and the water card are keep-off boxes for every
step (`FLOATING` in features/tutorial.js). On a tablet no palette showed at all. The cause was one
line in styles.css from the Chain tool's first commit, when the palette was a centred two-column
dialog: `display: none !important` below 769 px. The Chain button stayed in the header strip, so
a tablet or phone could arm Chain but could not pick the counter or the line type, and a tap on
the sheet placed whatever counter was already active. The palette now shows at every width and
fits a phone. On a 768 px tablet it covered the first lavatory's circle, so the engine now moves
the sheet out from under a shown palette, once per palette per step, the same way it does for the
card. The card says where the palette opens and to name the new counter Lavatory. While `+ New
counter`'s dialog is open, the ring lights Name before Create Counter. The palettes sit above the
dialogs (z-index 300 over 200), so once they showed on a phone the Counter dialog opened under the
Chain palette, and on a tablet a tap on Name changed the chain's line type: every palette (Chain,
Drop, Highlights) now steps aside while a dialog is open and comes back when it closes.
The palette's own `+ New counter` then made the counter but left the Counter tool armed (the
create surfaces arm their own tool), so the three clicks placed plain marks and no branch: the
circles read 3 of 3 done and the step never passed, with no hint. The PERSONA-PROBER build found
this through the harness. A `+ New` from the palette now hands the new item back to Chain, selected,
with the other half of the pair kept (features/chain.js `returnToChain`), as the palette's comment
always said it did. chain.spec.js pins both the counter and the line type.

**C3 and C9, the riser.** With Drop armed and a size picked, a click where no line ends did
nothing. The Drop tool now shows a toast: "No line end here. Click one of the ringed line ends to
drop 3 ft.", or "No runs on this sheet yet…" when the sheet has no runs. The drop step has a hint,
`not-yet`, for a circle with no run end in it: click Back and chain the lavatories first. It also
has `not-armed` for a click in the circle while Drop is off. The card names the palette by the
title it shows, the Drop size palette, and says it opens at the top left.

**C4, sizing by touch.** On touch the engine drops "Press …" lines, so the size step lost its
only instruction. There was also no way to open the sizes by touch. The water card had the duct
card's `pointer-events: none`, and its own tap handler was wired only on the first S. The card
now has a Pipe size button (`#waterHintSize`), and on a touch screen a tap anywhere on the card
opens the popover too; with a mouse the rest of the card still lets a click through to the sheet,
and its text wraps rather than cutting off the size it suggests. The card is wired the first time it shows. It keeps its presses to itself: the canvas
wrapper had read a tap on the card as a click on the sheet, and on touch its touchend handler
re-sent the tap to the sheet and swallowed the button's own click. On touch the card hides the
"S accepts" key. The step now says: Pipe size on the card, or S; inside a water trace S opens the
sizes rather than Set Scale; 3/4″; the second circle; then Finish (or Enter). Finish is lit only
once the second circle is in, and the step is done only when the run is finished (it had passed on
the second circle with the 3/4in run still a draft). Below 769 px it
says Polyline is behind ☰. A hint now reads like a card body on touch, so its "(or press …)"
goes too. One more cause was in the engine. On a narrow screen the card is docked by the
stylesheet, but the sheet nudge measured it where it would have been placed. Once the ring moved
to the water card at the foot of the sheet, the card docked at the top, sat on the main's second
circle, and the tap landed on the card. The nudge now measures the card where it is docked.

**C7, the toilet.** "Pick the Toilet symbol from the plumbing set" named no set on screen. On a
returning device it was also wrong. The Create tab selects the first icon whose name no counter
uses, so with a Water Closet already in the palette it opened on the Water Fountain, and a
"Water Closet" created there got the fountain icon. The symbol now follows the typed name while
nothing has been picked (features/counter.js `nameIconPath`). The match is on an icon's exact
name. A CFM, a click in the grid, or words in Search icon still take precedence. The card says
the toilet lights as the name is typed and that the Search icon box finds another, as a statement
between the numbered actions rather than a numbered "see that".

**C21 and C23.** The hangers step spells out the International Plumbing Code (IPC), the first
place any step says IPC. The proof step no longer says "open SUMMARY". The list is already open,
and the heading opens the Summary Legend settings. The card says so, and the ring skips the
heading. If the list is folded, the ring lights the ▶. If the heading's dialog is open, the ring
lights its × and the hint is `wrong-item`. The electrical tour's summary step had the same words
and gets the same wording. The heading opening settings is the house pattern (PAGES opens Page
Settings the same way), so whether the heading should fold the list is left for a product call.

Pinned by real clicks and taps: tutorial.spec.js ("The plumbing tour's persona calibration
findings": the palette and the card at 1280 x 720, the lav battery chained by touch on a tablet,
the size step by touch through Finish, the drop miss and its code, the returning device's toilet,
the SUMMARY heading's dialog and its ×), chain.spec.js (the palette at 768 and 375 px, and the Counter
dialog over it), drop-mode.spec.js (both toasts), water-size.spec.js (Pipe size by touch, no vertex
under the card, the card's text whole at 768 px, a mouse click through the card body) and counter.spec.js (the symbol follows the name until a pick).

---

## feat(persona): the prober and the cheaper live pass (2026-09-25)

PERSONA-PROBER, the harness changes the calibration asked for ([PERSONA-PLAN.md](journeys/plans/PERSONA-PLAN.md)
"Calibration results" and "Harness"). No app file changed.

**One step, one call.** The calibration's live personas walked the whole tour in one context and read
about forty times the text pass's input. `POST /act` now takes `{"id", "actions": [...]}`: the list
runs in order and stops at the first error or when the step changes (the reader reads the new card
first) unless `"through": true`, and the answer is ONE compact result: the final snapshot, a line per
action (`3. fill "Name" = "Lavatory": ok · typed "Lavatory" into "Name"`), the step transitions and
where it stopped. `{"action": ...}` still works. `"obsMode": "diff"` (on `/episode` for the episode,
or on one `/act`) sends, after the first snapshot, only the fields that changed; the card text only
when it changed. Measured on the plumbing tour's chain step, ten actions on a first-timer: the
calibration's way is eleven calls answering 11,205 bytes, the new way two calls answering 2,392
(1,377 of them the list's answer), and one model turn in place of eleven.

**The no-work detector.** No model: a cooperative reader never notices a false pass, so the harness
does. A doing step that turns Done or moves on while the reader's actions since entering it were
none, or only Next / Back / Skip / Show me where / wait / screenshot / scroll, comes back as
`passedWithoutWork: [{ step, i, why, actions }]` in the answer and the episode's JSONL. `/episode`
gives the landed step ~1.5 s with no action first. Against b312145 (the calibration's commit) the
returning device's `counter` (K4) and `linetype` (K5) episodes come back flagged, and a Skip into
`linetype` flags it at `/act` ("done on arrival"); against main none of them is, and no first-timer
episode is. A step reached by Back, or one the reader already did work on, is never flagged. The
logic is pure (scripts/lib/persona-batch.js) and pinned by persona-harness.test.js.

**The prober.** `scripts/persona-prompts/prober.md`: per doing step, up to three probes on fresh
episodes, each with exactly one thing wrong (nothing at all, the wrong item, a value off by one, a
click just outside the circle, half the work, a stray mark), and a `false-pass` finding when the
step accepts it. `false-pass` is a kind in persona-merge.js. Scripted through `/act`, a ×2 Multiply
Zone around Women 108 passes the zone step on b312145 (zone -> rfi, K12) and is held on main with
`wrong-value`. The text-pass and live-pass prompts moved out of the calibration's workflow script
into `text.md` and `live.md` beside it (the live one now works one step with a list and diff
snapshots), with the persona kinds, seeds and finding format in the folder's README.md;
`node scripts/lib/persona-prompts.js` renders any of them and refuses one with a hole in it.

**The text pass's dialogs.** labels.json is now `{ sources, labels: [[label, source, ...]] }`: `shell`
(read from the served app's own index.html, so an `--app` at another commit is listed with its
labels, not this checkout's), `target` (the engine manifest's resolved targets), `dialog:<name>`
(every dialog's controls in the booted page, the Set Scale presets its tab builds, and on a walk
every dialog the walk saw open) and `card` (the tour card's buttons). The calibration's false
"control not on screen" leads were `Open the sample plan` (C10, a card button) and `1/8" = 1'`
(C11, a script-built preset); both are on the list now, on b312145 and on main.

**The merge.** `persona:merge -- <dir> --manifest <file>` renames a step written as a number (the
manifest's 0-based `i`, also "step 3") or as its title to its id, per set, before grouping. On the
calibration's 247 findings it renames the same 11 the hand fix did and gives the same 173 groups.

Found while measuring, not fixed here: on main, the Chain panel's `+ New counter` makes the counter
and leaves the plain counter tool armed with the panel closed, so the three circles tick "3 of 3
done" while the chain step stays undone with no hint (pressing T again and clicking them passes it).
A lead for PERSONA-FIXES' triage.

## fix(learn): what a lesson or tour made leaves with its sheets (LEARN-LEAK, 2026-09-25)

The owner's call on LEARN-LEAK: sweep all of it. A reader who made counters and line types by
hand inside a lesson or course ("HB Hose Bibb", "1.5in Copper") kept them in the palette after
leaving, and they rode into the next real bid. Worse than the row said: the lesson's OWN items did
too, because they were only swept when the next lesson opened; closing the lesson project keeps the
palette (the Artboard rides into the next plan), so every counter a course made went along.

Now features/lessons.js records, by id, every counter and line type that appears while a lesson or
course set is open (`syncLessonPalette`, which app.js `updateUI` calls first through
`App.onLessonPaletteSync`), and removes exactly those when the open plan stops being a set: Close
project, or a saved bid loaded over the sheets. A toast says how many went. The palette that stood
when the sheets opened is never touched, and neither is a loaded project's own palette (only the
recorded ids go, which is why it records as they appear rather than diffing on the way out). The
record rides localStorage (`clickcount-lesson-palette`), so a reload mid-lesson still sweeps on the
way out; a boot with no plan yet, while the restore offer is up, does not count as leaving.

**The tours too**, at the owner's ask in review: the three five-minute tours' sample plan and the
blank tour's sheet are watched the same way. `openSamplePlan` (features/tutorial.js) and
`openBlankSheet` (tour-blank.js) call `App.beginTeachingPalette()` when they open their sheet, the
same entry the lessons' `openSheetsFor` uses; the tour's "Water Closet" and "1in PEX" leave with the
sample plan. A tour has no seed, so its sheet counts as in once the first page is drawn with no
Trim your set up for half a second, the lessons' own settle test.

Two things found building it: Trim your set rebuilds the pages under "Untitled" after the set's name
is already up, so the set only counts as open once it has settled (the moment the lesson lays its
seed, `seededFor`); and an upload onto the lesson sheets adds a page to the set rather than opening
a new plan, so Close project is the way off them. Pinned by lessons.spec.js ("what a lesson made…
leaves with its sheets"): the lesson's Floor Drain and a hand-made counter and line type go on
Close project, the reader's own counter stays, the next plan opens with their palette alone, and a
project loaded over a second lesson's sheets keeps its own palette. tutorial.spec.js pins the tour:
the plumbing tour's Water Closet goes on Close project, the reader's own counter stays.

---

## feat(persona): the seams simulated readers run on, and the rules a lesson teaches named (2026-09-25)

PERSONA-PLAN build items 1 to 7 ([journeys/plans/PERSONA-PLAN.md](journeys/plans/PERSONA-PLAN.md)):
personas find gaps cheaply, and what decides whether a gap is real is never a persona. Built on
three branches at once and merged here.

**The engine** (features/tutorial.js). `App.tutorialIds()` lists every registered tour (44: the
three tours, the blank sheet, 13 lessons, 27 course chapters). `App.tutorialManifest(id)` gives
each step as one compact record (the raw card text with its `[[chips]]`, the lit controls by
label, how many sheet targets, which of hint / progress / action / hold it has, its `rules`). All
44 come to 373 steps, about 190 KB. `App.tutorialObserve()` is the card and the screen as a few
hundred characters of JSON (title, card text, status, the miss and its reason code, Next, the
lit control and its box, the open dialog, the sheet targets in screen pixels). A hint may now
return `{ code, text }`, with codes not-armed, outside-zone, wrong-page, wrong-scale, wrong-item,
wrong-value, dialog-closed, not-yet, other. The card shows the same text as before. The first
time a code shows on a step it rides the existing `tour_step` event as `hint`, so real readers'
stalls can be counted the same way as the personas'. The plumbing tour and the shared helpers
(measureProof, boxMiss, pagesFoldedHint) carry codes. The other sets still return strings and
move over one set at a time. lessons.js's Prove the zone step read the proof's hint with a
regex, and now reads its code.

**The harness** (scripts/persona-harness.js, scripts/lib/persona-driver.js,
scripts/persona-devices.js, scripts/persona-manifest.js, scripts/persona-merge.js). The harness
runs one headless Chromium with an isolated context per episode, behind a localhost JSON
endpoint. An episode fast-forwards to its step through the specs' seam, and after that every
action is a real mouse or key event. A click by label reports ambiguity rather than guessing.
Every engine seam is feature-detected, so the harness can also drive a commit from before them:
it reads the card's DOM and walks the manifest with Skip. The named devices (first-timer,
returning, laptop, tablet) are the fixture tutorial.spec.js's returning-estimator tests now seed
from. teaching-labels.test.js's label reader moved to scripts/lib/shell-labels.js.
persona-merge groups findings by set + step + control + code and ranks them by how many
independent persona kinds hit the same spot; `--score` measures recall against a known list.

**The lesson rules check** (scripts/check-lesson-rules.js, step twelve of `npm run check`). A
step that teaches a rulebook value names it (`rules: ['plumb.hanger.pex']`) or says why not
(`rulesExempt`). espree reads the six teaching files. The check fails when a rules id does not
exist, when a card cites a code or states a value in a rule's unit about that rule's subject
without naming a rule, or when the number differs from every value the named rule holds. 37
steps name rules, and the 36 numbers they state all agree. `--gaps` lists the 29 course steps
that cite a code section the rulebook has no entry for: the RULEBOOK-GAPS row.

Found and sent on: the course-plumbing `stack` and `rows` steps cite IPC Table 1002.2 for the
trap arm, and PC-TRADE already asks a tester about that citation. On the plumbing tour's
`counter` step, the Icon tab's symbols carry no names, so "Pick the Toilet symbol" can only be
found by name on Custom Icons. That goes to the persona triage.

## fix(lessons): the card wording that did not match the screen (2026-09-24)

COURSE-WORDING, from the same read as the stalls: step cards that described the screen wrongly or
gave no hint for a common miss (the list, with where each came from, is in LEARN-PLAN.md "Card
wording that does not match the screen"). Every claim was checked against app/index.html, the
feature code or a walk before it changed.

**The plumbing tour** `size`: the water card is at the bottom of the sheet, not "above" it; "Pick
1in PEX" says it is the active line type and where to click if not; "1in holds, 3/4in would do"
says the smaller pipe that still holds is the one to bid; the card says the size list closes before
it sends the reader to circle 2. `wsfu`: the chip's public word is explained (the IPC table's
public and private columns) and named as the thing to click.

**The HVAC course**: the Quick tab offers Size, Type and Material (not Mounting); the room schedule
step says to open PAGES if it is folded (the Quick Add Counter a step before folds it); a room is
edited by clicking its row under ROOMS (there is no pencil), in the body and the hint; the group
field is Static available (the schedule's ESP); designed air is on RTU-1's row under GROUPS, not
the DUCT header, in both cards that sent the reader there; the Duct dialog's select is Insulation;
the kitchen branch says to check the size reads 16x10 (it fills from the printed size nearest the
last click) and gets a hint for a branch committed at another size; the main's hint no longer goes
quiet once a run at the wrong sizes is committed; chapter 9 seeds the two fire dampers its Bid
Check reveal cites; the hand-off no longer promises a hood RFI no step writes.

**The electrical course**: `RE.panel` is `/panelboard|\blp-/i`, because the Quick tab names the
meter "Meter Panel" and `/panel/i` took it for the panel; chapter 9 lays chapter 7's shunt-trip
RFI (`flagShuntTrip`, shared with that step) so Copy RFI Flags has the question the hand-off names;
`gear` says when the Meter landed on the MDP or the Disconnect on the meter (17 pt apart);
`conduit:chain` says why a chain wrote no verticals (no ceiling, or a counter with no mount height).

The tour, lesson, course and tag-reader specs walk green (78).

## fix(lessons): the courses' Prove it steps and the blank tour's Measure on measureProof (2026-09-24)

The six course steps that prove a sheet's scale (the plumbing course's P-101, P-601 and P-401, the
electrical course's E-101, the HVAC course's M-101 and M-601) and the blank-sheet tour's Measure
step now use the kit's `measureProof`, as the tours' Prove the scale and the Scale lesson already
do: the dimension drawn as a dashed line between its two circles, a circle that ticks as its click
lands, a reading that counts only from a click in each circle, a hint that names the miss (Measure
not on, a click outside a circle, or the scale itself), and the card holding on "You measured
31'-8", the same as the drawing" until Next. Their hints had said "Try the two tick marks again"
for every miss. The electrical and HVAC courses' first Prove it opened with "the same string" as
the plumbing course, which a reader who started there had not seen; they now say what the string
is. The course steps that measure a run rather than prove a scale keep their own checks: a wrong
reading there is the wrong points, not the scale. Each course builds its proofs on first use
(`proof(key, make)`), because the tour kit registers after the course files load.

## fix(lessons): the stalls from the 2026-09-24 read of the courses and the plumbing tour (2026-09-24)

A read of every course step against the sheets and the code, and a live walk of the plumbing tour,
found steps a reader could not finish, steps that passed on their own, and red hints shown to a
reader doing it right. The trade questions went to PC/EC/HC-TRADE and the card wording to
COURSE-WORDING (PUNCHLIST.md); this is the rest.

**The engine** (features/tutorial.js):
- **Actions number straight through** a paragraph between them (`bodyHtml` gives the next `<ol>` a
  `start`): the size step read 1, 2, 1, 1.
- **`onEnter`**, run when a step is entered moving forward (never on Back), and the kit's
  `foldBidCheck`. Bid Check stayed open from one chapter to the next, so every "click BID CHECK to
  expand it" step after the first passed untouched, and the click the card asked for closed it. The
  twelve such steps (the electrical and HVAC tours, the blank tour, the Bid Check lesson, the three
  courses) now fold it on the way in and `hold` on what the rows say.

**The plumbing tour**: `wsfu` said the app "has read 2 WSFU… Leave it", but the box is empty and
the 2 is a suggestion under it, so a reader who left it waited forever; it now says type 2, then
Done. `size`'s "still one size" hint waited for nothing: it showed in red after the first two right
clicks, and now waits until the run is finished.

**The plumbing course**: chapter 3's seed makes L-1 for the chain step (chapter 2's is swept with
its set); `linetypes` waits for all three copper types (it passed at two, and the chain then wanted
the third) and names the ones left; `hot`'s hint waits for a finished trace that misses; `two`
takes a restroom floor drain as a right answer (it was told "that fixture carries grease");
chapter 9's seed carries chapter 6's RFI so the Notes ledger button it asks for is on screen.

**The electrical course**: the homerun is the type with Homerun on, whatever its name (the Quick tab
cannot write "HR", so a reader who used it had a homerun the course never found), and the card says
to name it on the Create tab; `panelpoles` clears the 42 poles the chapter's own Panelboard came
with (the step passed on arrival); chapter 4 no longer seeds the four west-wall receptacles the
reader's chain places (Summary read 15).

**The HVAC course**: a Quick-made `6" Fire Damper` counts as a fire damper; the diffuser schedule
waits for all five CFMs it lists; "Hang the diffusers" names the dish pit's and the storage room's
too (the check waited for them); the schedule question asked for a room that exhausts more than the
unit supplies (none does) and now asks for the most.

**All three "Finish the takeoff" steps** promised "the button lays whatever is left", and no button
shows (a lesson never does a step for the reader); they now say it is by hand, and that Skip this
step goes to the reference.

tutorial.spec.js pins the numbering and the folded Bid Check; the tour, lesson, course and restore
specs walk green (80).

## fix(tour): the by-hand walk of the four tours (2026-09-25)

The sixth and last round: the electrical, plumbing and HVAC five-minute tours and the blank-sheet
tour, on the returning estimator's device, by real clicks. Pinned in tutorial.spec.js ("The tours,
by hand on a returning estimator's device").

**The engine.** The tours had no idea of the reader's palette: the plumbing tour's Make a Water
Closet counter ticked itself on a standing Water Closet, and A line type in two clicks on the
palette's first line type. A tour now snapshots the palette when it starts; a step names the tour's
own item, or a standing one once the reader has used it. The tours clear the sidebar search words
while they run and type them back when they stop or on the next load (a word in COUNTERS hid the
reader's new counter, the lesson bug wendi found, now in the tours). A dialog the step names is kept
open only when one of its named controls shows in it (the fixture-units step kept the 1in PEX details
open over the lavatory's pencil).

**Plumbing.** Quick is a link at the top of the + Add dialog, not a tab; the ring goes Size, Material,
Add. The drop palette's 3 ft may not be among the recents: choose or type. Hangers wanted a rule on any
line type; now the branch's. A second "1in PEX" left by an earlier tour is named when it took the
setting. The typical floor wants ×3 (a ×2 zone passed, and the proof card said ×3).

**Electrical.** The conduit step's ring named another dialog's fields and lit nothing: it goes Name,
Create Line Type, the new type's pencil, raceway, size, conductors. Make it a circuit sent the reader
to a GROUPS section that is not there with Groups off: it says to turn them on. The chain takes the
reader's own twin of the receptacle.

**HVAC.** Sign off asked for a tick on Fits the roof, which the room's deck height makes an AUTO row
with no box: it ticks Curb & power coordinated. Name the system told the reader to click RTU-1 to
select it, which put down the selection Done had made. The room dialog's ring follows its fields and
the group dialog's too, and Groups get the same turn-them-on line.

**Blank sheet.** The Duct step turns Groups on, so the Groups card's "turn on Use groups" turned them
off: it says if GROUPS is not there. Save status waited for a bell that only shows signed in: signed
out it reads the status bar. Close this project is in Project Settings on a device-only sheet (the
header's Close shows only on a cloud project being viewed). The sidebar card named a logo; the control
is the header's panel button.

## fix(learn): the by-hand walk of the HVAC course, chapters 1 to 9 (2026-09-25)

The fifth round of the by-hand walk: the HVAC course on the returning estimator's device, real mouse
and keyboard, never the step's own button. Wording that PR #201 already rewrites (Quick's Material,
the PAGES heading, Edit Room, the DUCT header, the kitchen branch's size) was left to it. Pinned in
course-hvac.spec.js ("The HVAC course, by hand"), room-labels.spec.js and tag-reader.spec.js.

**The app.**
- The Schedule tool took only clicks, though its toast, its status and the chapter say drag: it was
  missing from the press-drag tools. A drag over a schedule now draws the box.
- Read a schedule from the sheet was hidden on HVAC projects until some counter carried a tag, so
  chapter 3's first step could not be done by hand. It is offered on HVAC like plumbing.
- A room boxed around the kitchen was named FRYER: the room-name reader ranks by print size, and it
  measured a word printed sideways along its length. It measures across.

**The tour engine.** Wherever a step lights the pages list, PAGES' ▶ follows it when PAGES is
folded (its heading opens Page Settings, not the list), with a `pagesFoldedHint` status. The last
measure reads at the scale it was taken at on any sheet: a proof passed a moment before read "the
scale is off" once the reader changed sheets before Next.

**The course.** Chapter 1's RTU hint said the counter was armed before the reader had made one (the
standing "RTU Roof"), and so did the plumbing course's hose bibb and RPZ and the electrical course's
panel: `armedNamed` asks what is actually armed. The ring follows each form the card walks through:
Edit Room (Room type, Target CFM, Save, on the room's own row, not a pencil), Add Group (Name,
Equipment tag, Capacity, ESP, Done), the Duct dialog (shape, size, airside, material, then Start
Tracing), the diffuser schedule (M-501, a boundary on the table while the box is drawn, which also keeps
the card off it at 1280 × 720, then the pencil of the next counter short of its CFM), and the SD-1 total. The M-501 highlight and the dining and Bid Check steps
send the reader to the sheet first. Arm the Duct tool says how the dialog comes to read the plan's
size (the pointer on it as U is pressed; from the header it is the default). SD-1 "again" became
SD-1 is still armed. The depth measure is a measure proof. The make-up air's register has its
circle. The schedule copy says why there is no DUCT section after a skipped takeoff.

Found and left alone: the Quick tab's Size has no "none", so an RTU or a fire damper made there is
named 6" RTU. A Quick-creator question for every trade, not the course's.

## fix(learn): the by-hand walk of the thirteen Learn lessons (2026-09-25)

The fourth round of the by-hand walk: every Learn lesson, on the returning estimator's device (a
standing palette with some of the lessons' own names in it, words left in the sidebar searches),
with real mouse and keyboard events and never the step's own button. Pinned in lessons.spec.js
("a returning estimator walks the lessons by hand"), restore-last-session.spec.js,
bid-check.spec.js, bend-fittings.spec.js and summary-detail.spec.js.

**The app.**
- Discarding the "Project from Last Session" offer left the declined session's project settings in
  memory (the boot pre-applies the backup under the offer): groups, Groups on, trade, codes, Bid Check
  ticks, rooms, Quick Keys, the ceiling. The next PDF opened inherited them; a lesson set opened with
  Groups already on and its switch locked. Discard now takes them back out, and a backup with no PDF
  (no offer at all) lends only its palette. The palette stays either way.
- Bid Check's "Hangers on every supported run" and "Fittings counted on every pipe run" read every
  palette line type, so an Artboard's unused "4in PVC old" held both rows open forever. They read the
  types with a run in scope.
- A Quick Key or a sidebar row deselected a counter (line type) that was selected but not armed:
  after M, pressing 1 left nothing armed. A second press puts down only what is armed.
- The Multiply Zone dialog opened with 2 in its box and no caret, so "type 4" typed into nothing. It
  opens with the multiplier selected (mouse opens; touch keeps the keyboard away), and Enter applies.
- Groups turned on from Project Settings left the GROUPS section collapsed at the foot of the sidebar,
  its + Add hidden; it opens like the duct tool's turn-on. The group dialog's Name took no focus (it
  was focused before the dialog showed). Choosing New empty layer or Duplicate moves the caret to Name.
- The count breakdown captioned every thumbnail "document.pdf" once sheets carry real names; it shows
  the project's name.

**The tour engine.** A step's target may be a function. The Create Counter steps (Counting, the
plumbing and HVAC tours, the blank tour) light Name until the name is typed, then Create Counter:
on a 900-px window the tour scrolled the dialog to the button and hid Name. "In view" now respects a
scrolling box around the target. `pencilOf` / `summaryRowOf` light the pencil or the Summary total the
card names, not the first in the list (Measuring, Chain, Fixing, Check; the plumbing tour; the
plumbing and electrical courses). A card for a top-bar control goes below it, off the rest of the bar.
Circles take an array of counters.

**The lessons.** Scale: Prove the zone ticks per click and no longer passes on a 4'-0" read anywhere
on the sheet, and says nothing about the last step's 12'-0" on arrival. Counting: Make a counter
waits for the reader's own (the standing "Floor Drain 4in" passed it); the key card names the
counter the reader made ("Floor Drain 2" beside a standing "Floor Drain") and says so when a key holds
the other. Chain: the circles take the reader's own Lavatory; the hanger steps (Chain, Check) follow
the PEX the runs are on. Repeats: TYP. OF 4 wants ×4, and a ×2 zone is named. Organizing: the Groups
step reads the app's own gate; Assign to group, then Kitchen, then Done (the Done was missing, here
and in the electrical course); the Urinal is "a counter nothing on this sheet uses". Fixing: Undo
counts a mark made with any floor drain counter; the right-click menu no longer claims to move a mark
to another counter. Notes: every note step here, in the plumbing tour and in the plumbing and
electrical courses says to click Done and lights it; the ledger step points at the open drawer, and
says what the ledger does (sheet by sheet, an RFI chip; its badge counts open flags). Working faster:
the status bar's shortcuts opens Keyboard Shortcuts, and the step waited for the standalone Keyboard
Map only its seam opened. A reload mid-lesson puts the reader's filter, snap and searches back (the
snapshot rides localStorage; the first lesson's snapshot wins over a second started on top).

The HVAC course's note steps have the same missing Done; they are left for the open wording PR (#201).

## fix(learn): the by-hand walk of the plumbing course, chapters 2 to 9 (2026-09-25)

The third round of the by-hand walk, on the same returning estimator's device, driven in a
headless Chromium with real mouse and keyboard events (the browser pane was hidden). Findings,
each fixed and pinned in course-plumbing.spec.js ("by hand on a returning estimator's device"),
which fails on main's code:

- **The sheet moves its circles out from under the card** ([features/tutorial.js](features/tutorial.js)
  `nudgeSheetFromCard`): the kitchen step's card kept off FD-1 in the sidebar and sat on the
  kitchen-exit hand sink and the east floor drain, so both clicks landed on the card. Once per
  step, when the placed card covers circles, the sheet pans sideways (then up or down) to clear
  them.
- **A question after a zoomed step gets the whole sheet back**: the interceptor question opened
  on the east wall the downhill step had zoomed to, with the restrooms off screen. A step with
  no circles of its own now fits the sheet when the last step's circles moved the view.
- **Fixed-position panels count as shown** (`shown` in the engine): the Chain and Drop panels
  have no offsetParent, so the ladder skipped them and the card sat on the Chain panel.
- **The lesson's own counter wins over the reader's standing one**
  ([features/lessons.js](features/lessons.js) `named`, `isStanding`): chapter 3's setup adopted
  the standing "Lavatory" instead of making L-1, and the card's "choose L-1" named nothing.
  The kit records the palette standing when a set opens; lookups prefer a fresh match, and the
  courses' `pick` never adopts a standing counter.
- **The Quick Keys steps wait for both keys and the closed dialog**, with a hint naming what is
  missing (both courses): on key 1 alone the step advanced and the engine closed the dialog
  under a reader who had not reached key 2.
- **The cleanout and vent questions keep their answers quiet** until the first mark: the status
  line listed all four cleanout places before a click.
- **Layer cards say Layers, then + Add layer**: on desktop the footer's "+" is hidden by the
  stylesheet (it always was), so three cards (plumbing, the lessons, the blank tour) named a
  button that is not on screen. Their specs passed because the action clicks the hidden button
  in code.
- **Cards match the dialogs**: the hot-water return is made in the plain Create Line Type
  dialog (it has no Create tab); plumbing's and HVAC's chapter 8 say what Skip does; the "Arm X"
  and "click X in the sidebar" steps name their list so the card keeps off it.

- **The circles come back after a dialog closes** (`drawZones`): the zone layer cached its last
  drawing and, emptied while a dialog was up, kept the cache, so the same circles compared equal
  when the dialog closed and were never redrawn. The gas drops lost their circles after Create
  Counter; any step lost them after any dialog until the view moved.
- **A run or a setting on any same-named line type counts** (the kit's `lineTypesMatching` /
  `someLineType`; the trace collectors and the line-type setting checks in both courses and the
  lessons): a reader whose palette already has "4in PVC" sees two once the chapter seeds its own,
  and the riser's stack traced with the reader's read "0 of 2 done".
- **The gas trace card no longer tells the reader to click the type the last step left active**:
  a sidebar click on the active type turns it off, and P then opens New Polyline preset to another
  type. The stack step names the line-types list, so the card keeps off its row.

- **Export PDFs does not hold a reader who skipped the takeoff**: chapter 8's Export PDFs button
  shows only once the sheet carries a mark, so after the takeoff step's Skip the step asked for a
  hidden button. It passes on an empty sheet and the card says why.

Chapters 1, 7 and 9 walked clean. Found and set aside: counters a reader makes by hand inside a
lesson are never swept and stay in the palette for the next bid (punch row LEARN-LEAK, a product
call).

## fix(learn): the by-hand walk of the electrical course, chapters 3 to 9, on a returning estimator's device (2026-09-24)

The second round of the walk that found wendi's panel-step bug: every step of chapters 3 to 9
done with the real controls, never the action button, on a device with sixteen standing
counters, five line types and a group from an old job, and words left in the sidebar searches.
Eleven findings, each pinned where its code lives:

- **The tag reader's reach** ([features/tag-reader.js](features/tag-reader.js)): `HINT_RADIUS_PT`
  18 → 24. A 2x4 troffer at 1/8" is 36 pt wide and its letter sits 20 pt from the centre the
  reader clicks; at 18 the ten B troffers on E-201 read no tag and landed on the armed A.
- **The tag on the click's line wins** ([tag-model.js](tag-model.js) `nearestTag`): among the
  candidates in reach, the ranking distance doubles the vertical offset, because a tag is
  written beside its symbol. The emergency light 12 pt above a troffer had its EM 18 pt from
  the click and the troffer's own B 22 pt; by plain distance the click read EM. Pinned in
  tag-model.test.js.
- **The card keeps off every element a target matches** ([features/tutorial.js](features/tutorial.js)
  `otherControlBoxes`): `#lineTypesList .edit-btn` names the pencil beside the type the step
  talks about, the sixth pencil on a standing palette, and the card beside the first sat on it.
  When no corner is clear, the corner covering the fewest named controls wins, then the fewest
  sheet targets (a control cannot be moved out from under the card, a sheet target can be
  panned; at 1280 × 720 nothing was clear and the card stayed on the row).
- **Steps that say "click X in the sidebar" name the list** (the five "arm it" steps across the
  three courses now carry `#countersList`, hvac's `designed` carries `#groupsList`, and the four
  electrical steps that say "the pencil beside" carry `.edit-btn`), so the card keeps off them.
- **A step change closes the Chain and Drop palettes** the last step left open unless the new
  step names them (`closeStrayDialogs`): the Drop palette from the rise step sat on COUNTERS
  + Add, which the gear step asks for.
- **The plain Create Line Type dialog has a door to the Quick creator** (app/index.html
  `#lineTypeQuickLink`, Shift+Q from that dialog too): six cards send the reader to the
  sidebar's + Add and then to a Quick tab it never had, and with exactly one line type the
  header's Quick Line arms it instead of opening the chooser (T2-08), so the Quick tab had no
  door at all. The six cards now say "+ Add, then Quick"; the two that said "the Create tab"
  say what the dialog shows. Pinned in choose-create-line-type.spec.js.
- **The Quick tabs keep what was picked when a size, type or material is added** with +
  (features/quick-line.js, features/quick-modals.js): the repopulate reset every select, so
  0.75in picked before EMT was added made "0.5in EMT". Pinned in both Quick specs.
- **A word that repeats its neighbour is said once** in the Quick counter's name
  (`composeName`): Category Disconnect + Variant Disconnect named "Disconnect Disconnect".
- **Chapter 5** ([features/course-electrical.js](features/course-electrical.js)): the panel step
  covers a device whose own panel counter the chapter adopted; the homerun step says to click
  the circuit first so the run joins it; the voltage-drop step has a hint while the row reads
  "not applicable" (a held step with Next dark and no word was the by-hand stall: the homerun
  never joined the circuit).
- **Chapter 8**: the takeoff card says what Skip does and how to have the app lay the sheets;
  the report card says Show Report appears once the sheets carry a mark (after a Skip it is
  hidden).

Walked green afterwards: chapters 3 to 9 by hand on the dirty device, the searches cleared on
open and typed back at every Finish. The full spec set for the changed files (courses, lessons,
tour, tag reader, the two Quick tabs, chain, water runs, footer hint) is green.

## fix(tag-reader): two counters carrying one tag, the armed one takes the click (2026-09-24)

Found by hand on the electrical course's J-box step, on a device with a standing palette: the
reader adds "J-Box Junction Box" from the Quick tab and clicks the six J-boxes, and every mark
lands on the palette's "J-Box 4x4". tag-model's `tagOfCounter` reads the tag J off both names (the
leading token before a hyphen), the plan prints J beside each box, and `counterForTag` took the
FIRST counter with the tag. The toast even said so, "Plan says J → J-Box 4x4". It now takes the
ARMED counter when it carries the tag (the reader chose it), else the first as before, so the
"one tool for every type" swap still fires when the armed counter is a different letter. Pinned by
tag-reader.spec.js ("two counters carry the same tag: the armed one takes the click").

## fix(tour): the card keeps off every control a step names, not only the one it points at (2026-09-24)

Found by hand at 1440 × 900 on the electrical course's GFCI step (and chapter 1's panel step, the
same shape): the step points at the sheet, its first line says click COUNTERS [[+ Add]], and the
card, sent to the top-left corner by `cardAt`, sat on that button. The engine placed the card
beside the ONE target it points at and, for a corner, checked only the on-sheet zones. It now
also gathers the step's other named controls that are on screen (`otherControlBoxes`, inside the
open dialog when one is up, never the sheet) and, when the chosen place covers any of them or the
pointed-at control, takes the first corner clear of all of them; none clear, it stays. Pinned by
course-electrical.spec.js ("the card keeps off every control a step names"), which reads
`apart: false` on the old engine.
## fix(status-bar): Measure and Line say "Click" to a mouse, "Tap" to a finger (2026-09-24)

The status bar already chose its verb by the device in hand (B9: `App.isCoarsePointer`), but the
Measure hint ("Tap first point (or hold to aim)" / "Tap second point…") and the Line hint ("Tap
start point" / "Tap end point") were written with "Tap" and skipped the switch, so a mouse read
touch wording; it is the one line a new estimator reads mid-way through the tours' Prove the scale.
Both now use the same `press` word as Set Scale and Polyline. "(or hold to aim)" stays: holding
aims with a mouse too (`enterAiming`'s mouse path). footer-hint.spec.js reads "Click" on its mouse
runs and pins both verbs for both tools.

## fix(tour): prove the scale shows what to measure, ticks as you click, says what went wrong, and shows the reading (2026-09-24)

A new estimator got lost on the tours' "Prove the scale" step (the plumbing, electrical and HVAC
tours share it). Walked on the sample plan, five things were wrong: circle 1 sits where the 24'-0"
and 20'-0" strings meet and circle 2 where the 20'-0" meets the 3'-8", so "the tick mark" named two;
a click in a circle before pressing Measure did nothing and the card said nothing; "0 of 2 done"
did not move on the first click (both circles lit only on a finished 20 ft reading); a right
reading advanced the tour within a second, so the "footer should read 20'-0"" the card asked the
reader to check was never shown on the card; and a wrong reading always said to set the scale
again, even when the clicks had missed the circles and the scale was fine.

The step is now built by a kit helper, `measureProof` (features/tutorial.js, on `App.tourKit`):
- **The dimension is drawn**: a new `span` zone, a dashed orange line from circle to circle over
  the drawing's own dimension line (the drawing's written length sits beside it, so the span has
  no label). A guide, never counted in "N of M done".
- **A circle ticks as its click lands**: the first click of a measure under way (`scalePointA`)
  lights its circle, so the card reads 1 of 2.
- **The reading counts only from the circles**: `state.lastMeasure` now carries the two clicks
  (`a`, `b`; in memory only), and the check wants one in each circle.
- **The hint names the miss**: "Measure is not on yet" (the engine records the last click on the
  sheet with the tool armed at the time, `lastSheetClick`, cleared per step); "a click missed a
  circle"; or, with both clicks in, "the scale is off. Click Back and set it again".
- **It holds on the result** (`hold: true`): the card says "You measured 20'-0", the same as the
  drawing: the scale is right" (or "within a click of the drawing's 20'-0"" for a 20'-1" hand
  click), then the real-sheet advice, and Next lights.
- **The body is three actions**: Measure, circle 1 at the top of the dimension, circle 2 at its bottom.

The Scale lesson's "Prove it" (features/lessons.js) uses the same helper for the 12'-0" string on
P-401. The course chapters' measuring steps keep their own code for now. tutorial.spec.js pins the
three hints, the first-click tick, the span and the hold; the specs that walk a tour through the
step click Next there (`doAndGo`).

## style(tour): the click zones on the sheet are orange, not the accent yellow (2026-09-24)

The circles and drag boundaries a tour, lesson or course step draws on the plan (`.tour-zone*`,
features/tutorial.js `#tourZones`) were the app's accent yellow `#e8c547`. Walked on the plumbing
tour: under the spotlight's gray dimming the yellow boundary nearly vanished (about 1.1:1 against the
dimmed sheet, 1.6:1 on white); yellow already means an app control (the armed tool, Export PDFs,
the card's step numbers) and the default counter; and a scale zone is dashed gold `#c9a227`, so the
Scale lesson's boundary and the zone the reader draws inside it looked alike. The zones now read two
new `:root` tokens in styles.css, `--zone` `#f97316` (about 2.8:1 on white) and `--zone-ink`
`#9a3412` for a boundary's label; the tag numbers stay near-black (about 7:1). The done state stays
green, and the spotlight ring around a control stays the accent yellow, so yellow means a control
and orange means a spot on your plan (the owner's call: zones only). A deeper `#ea580c` was tried
and passed over, too close to the lessons' red counters. `guides/img/lesson-targets.png`
regenerated. No spec reads the colour (they count zones).

## fix(lessons): a lesson clears the sidebar search boxes when its set opens, and types them back when it stops (2026-09-24)

The second half of wendi's report: the Counters search box still held "FD" from her last bid (the
three sidebar searches, Counters / Line types / Lines, persist per device in localStorage), so the
Panelboard counter she made in the lesson never showed in the list and she could not tell it
existed. The lesson kit already remembers two device settings when teaching begins (the sidebar
filter scope and Snap to 45°) and puts them back when the lesson stops; the three searches now ride
the same `rememberDevice` / `restoreDevice` pair (features/lessons.js `setSearches`): cleared, in
state, storage and the input, when the set opens (`openSheetsFor`, which every lesson and all
three courses go through), and typed back on stop so the reader's own bid is as they left it.
Pinned in lessons.spec.js's clean-sheets test: "FD" typed before the lesson, gone with the set
open, the Floor Drain counter visible in the list, "FD" back after Leave.

## fix(lessons): a lesson reads the counter the reader made, not the first palette item that shares its word (2026-09-24)

Reported by wendi on the electrical course's "Where is the panel?" step: she added Panelboard from
the Quick tab, clicked LP-1, and the card kept saying "The counter is armed: click LP-1" with Next
dark. The lesson kit's `counterNamed(re)` (features/lessons.js) took the FIRST counter whose name
matched the step's word, and the set opener keeps the Artboard, so a standing palette counter with
"panel" in its name and no marks sat ahead of her fresh "Panelboard Panel" in the list and every
check and hint read that one. `counterNamed` / `lineTypeNamed` now choose, among the matches: the
lesson's own (lesson-flagged) item, else the one the reader has armed (`activeCounterType` /
`activeLineTypeId`), else one that carries marks or lines, else the NEWEST match. No course file
changed: every `counter(RE.x)` / `circlesFor` / hint goes through the kit. Pinned by
course-electrical.spec.js ("the panel step passes on the counter the reader made, not an
Artboard counter that shares the word"), which fails on the old lookup.

---

## fix(sample-plan): the corridor's dimension string reads what the corridor measures (2026-09-23)

SAMPLE-A hand-off, one polish item done. On the design-build sample plan (A-101, candidate A in
scripts/sample-plan-candidates.js) the corridor between the two office rows is drawn 44 px at
12 px/ft, which is 3'-8", and its dimension string said 5'-0". The hand-off offered widening the
corridor or relabelling; 44 inches is the IBC 1020.2 minimum corridor width, so the drawing was
right and the string was wrong. Relabelled to 3'-8" and samples/sample-plan.pdf regenerated. No
wall moved, so features/tutorial.js's targets and the sheet-reading specs are untouched
(copy-tooling-feet and scale-modal-clamp re-run green on the new PDF). The guide screenshots that
show the string pick it up at the next manual `build:screenshots` pass. The rest of the SAMPLE-A
row (door swings, Break 104, fixture counts against IPC 403.1, room names) still wants the trade
eye and stays open.


## feat(water): rung 6, Bid Check rows, the gate, the guide and the tour (2026-09-23)

Punch row P4-WATER, the last rung of [WATER-PLAN.md](journeys/plans/WATER-PLAN.md) §6,
stacked on rung 5. The ladder Will chose on 2026-09-14 (fixture-unit sizing, IPC first,
water only) is built; the row closes.

- **Bid Check** ([features/water-bidcheck.js](features/water-bidcheck.js)) gains five auto
  rows once a project has a water run, water-model's `WATER_BID_CHECK_ROWS` over the
  schedule: *Every water run sized for its fixture units* (an over-the-cap run named with
  the size that passes, unsized types named), *Fixture supply minimums* (a run under a
  directly-served fixture's Table 604.4 minimum: "WC flush valve on Cold main (3/4″); needs
  1″"), *Every fixture served* (the strays per side, with the fix), *Water service at least
  3/4″* (a run named *service* or *meter* under IPC 603.1, na until one is named;
  `plumb.water.distribution-min` goes applied) and *Scale set on every water sheet*; and
  four manual rows (pressure available checked per Appendix E, backflow at hose bibbs and
  equipment, water heater sized, recirculation), ticked like the duct ones.
- **The gate.** The duct export gate's scope now includes a project with water runs: the
  badge on Copy to /Tooling and Export PDFs, the "Review · Export anyway" toast and the
  acknowledgment memory serve water unchanged; the water schedule's copy toast carries its
  own ⚠ count, so the advisory stays quiet there.
- **The tour.** The plumbing walkthrough's fourth step set, *Size the branch at S*: give the
  1in PEX its water (Cold), the lavatory its fixture units (the table's 2), trace the main
  from the riser as a polyline and take the 3/4″ the card offers at S, the next run starting
  from the last click. Each step has its zones, check, hint and a do-it-for-me action.
- **The guide.** The plumbing takeoff guide names the rows and the gate.
- **Telemetry** (§8): `water_run` (side, size, material, segments, the load and flow at the
  run's head, whether the S moment sized it) on every committed water-sided polyline and
  `wsfu_prefill` (accepted or overwritten) on counter create, behind the `water-telemetry`
  feature flag until migration `20260927194932_log_user_event_water.sql` is on prod (punch
  row WATER-TELEM applies it and flips the flag).

[water-bidcheck.spec.js](water-bidcheck.spec.js) walks the rows, the ticks, the badge, the
toast and the report; tutorial.spec.js walks the new steps with the rest of the plumbing
tour. Open after the ladder: WATER-TABLES (a tester with the trade reads the six rules
against the printed IPC), WATER-TELEM.

## feat(water): rung 5, the Water Sizing schedule (2026-09-23)

Punch row P4-WATER, rung 5 of [WATER-PLAN.md](journeys/plans/WATER-PLAN.md) §6, stacked on
rung 4. The schedule prices like a bid, the Duct Schedule's twin.

- **The schedule.** One row per committed water run: the run and its type, the size read
  off the type's name, the fixture units it carries at its head (its own attached fixtures
  plus every branch tapped off it, water-model `waterDownstreamByRun`), the design flow in
  the column its fixtures call for, the velocity at that size (the bores of
  `plumb.water.pipe-id`), and the check: ✓; ⚠ over the side's cap with the size that passes;
  ⚠ under a directly-served fixture's supply minimum (IPC Table 604.4, a flush-valve WC on
  a 3/4 in branch); or unsized when the name carries no material or size. Cold and hot
  totals, and the fixtures no run of a side reaches, with the fix named (trace past it, or
  Attach to nearest run). [features/water-schedule.js](features/water-schedule.js); the
  opener is a *Water* button on the Line Types header, shown once a type has a side.
- **The knobs** at the foot stick with the project: the velocity cap per side
  (`state.waterSettings.capFps`, 8 / 5 fps from the rulebook, normalized by
  `normalizeWaterSettings` on every intake `ductSettings` rides) and the occupancy column
  (the codes blob, one writer). The foot stamps *"sized at 8 fps cold / 5 fps hot, practice
  not code; the pressure check is Bid Check's"*.
- **The exports.** Copy Schedule (tab-separated, the pre-copy scale gate); the Show Report /
  Export PDFs table; the `--- Water sizing ---` block in Copy Summary and Copy to /Tooling,
  which the paste summary reads back as its own unit ("water sizing (3 runs, 1 ⚠)").
- Four rules go **applied**: `plumb.wsfu.demand`, `plumb.water.velocity`,
  `plumb.water.pipe-id`, `plumb.water.fixture-supply-min` (their § chips head the columns).

[water-schedule.spec.js](water-schedule.spec.js) and a report.test.js case walk it. Not in
this rung: telemetry (`water_run`, `wsfu_prefill`), one migration with rung 6.

## feat(water): rung 4, the S moment (2026-09-23)

Punch row P4-WATER, rung 4 of [WATER-PLAN.md](journeys/plans/WATER-PLAN.md) §6, stacked on
rung 3. The ductulator suggestion, for water: the size an estimator would pencil in, at the
cursor, while the main is traced.

- **The card.** While a polyline of a water-sided type is traced, a card above the footer
  (the duct hint card's twin, [features/water-size.js](features/water-size.js)) reads the
  fixture units still to serve beyond the tip and the smallest size of the type's material
  under the side's cap: *"3/4″ suggested · 6 WSFU downstream · 5.1 fps · S accepts"*; *"1/2″
  holds · 6 WSFU downstream · 6.8 fps ✓"* when the run's own size passes; the flow alone when
  the type's name carries no material. The number is water-model's
  `waterDraftRemainingLoad`, the duct rule per side: fixtures of the side attached to the
  draft at or past its tip, on committed runs that branch off it (`waterChildLinks`), or
  attached to no run of the side at all; fixtures the trace has passed, and fixtures on
  unrelated runs, are served elsewhere. A flush valve among them picks the demand column.
  Placed vertices only, so the number changes on clicks, not on hover.
- **The popover.** `S` (or a tap on the card) opens it, the duct size popover's markup: the
  suggested size as a chip, the material's whole ladder with each size's velocity (✓ / ⚠,
  the run's own size marked), the flow and the column, and the note that a size change is a
  new run. Escape closes it first on the polyline ladder, costing no vertex. With nothing in
  reach S says so instead of opening Set Scale; a plain polyline keeps S as Set Scale.
- **A new run from here** (WATER-PLAN Q1). Taking a size commits the draft as it stands,
  finds or makes a line type of the new size (the name with its size swapped,
  `replaceSizeInName`: *3/4in PEX cold* → *1-1/2in PEX cold*; the side, curve and bend
  fittings carried; hanger rows re-read from the rulebook for the new size; a palette color
  no type uses) and starts the next draft at the last point in it, so drops and hangers
  count once. A size the draft already has is a no-op.

[water-size.spec.js](water-size.spec.js) walks it; the polyline, duct-tool, scale, hotkey,
bend-fittings and render-pixels specs still pass. Not in this rung: the Quick Line trace
(one segment) gets no card; `water_run` telemetry waits for rung 5's knobs.

## feat(water): rung 3, water runs and the fixtures they serve (2026-09-23)

Punch row P4-WATER, rung 3 of [WATER-PLAN.md](journeys/plans/WATER-PLAN.md) §6, stacked on
rung 2. A line type can now say which water it carries, and the fixtures counted in rung 2
attach to its runs.

- **The Water field** (—, Cold, Hot) on the four line-type surfaces: the sidebar Add Line
  Type modal, the Choose Line Type modal's Create and Quick tabs, and the line type's details
  modal. Prefilled from the name (*3/4in PEX hot*, *1/2in CW*, *Domestic cold water*) while
  the estimator has not picked; a pick wins over a later name; set-only on create, so a
  waste line keeps its shape; the details radio writes at once and — deletes the key. Shown
  on a plumbing-shaped project, or whenever the type already has a side.
  [features/water-runs.js](features/water-runs.js).
- **Attachment per side.** Every quick line and polyline of a sided type is a water run
  (water-model `waterRunsFromAnnotations`). A fixture-unit mark attaches, for each side it
  loads, to the nearest run OF THAT SIDE within the duct tap snap (12 sheet points): a
  lavatory ties to its cold run and its hot run separately, a WC to cold only. Its loads per
  side come from the table row for its name (the counter's own column, else the project's)
  scaled to the number it carries, so a typed-over 3 on a lavatory still splits half and
  half; a fixture the table does not know counts its whole number on each side it touches.
  Multiply zones ride in the loads. Derived from geometry on every read, never stored, the
  duct model's rule.
- **The leaders.** An attached side paints a dashed tie from the mark to the point on its
  run, in the run's color, under the strokes and the glyphs (canvas-draw.js, the flex-leader
  idiom); a stray paints nothing, its bare glyph is the tell. Plain renders stay
  byte-identical (render-pixels.spec.js).
- **The strays rescue.** The shared *Attach to nearest run* context row now serves water
  too: a fixture with a side no run within snap serves, and a run of that side within reach,
  is moved onto the nearest one (app.js `strayDeviceAttachTarget` asks
  `App.waterStrayTarget` after the CFM rule).
- **The readouts.** The line type row reads "cold · 12 WSFU served · 2 fixtures" under its
  name; the Lines list reads "cold · 6 WSFU" per run. `App.getWaterServed(pageIdx)` is what
  rung 4's S moment reads for the load still to serve.

[water-runs.spec.js](water-runs.spec.js) walks the attachment, the readouts, the leaders,
the zone factor, the rescue and the field on every surface; the line-type, lines, details,
polyline, chain, duct and pixel specs (39 tests) still pass.

## feat(water): rung 2, fixture units on counters (2026-09-23)

Punch row P4-WATER, rung 2 of [WATER-PLAN.md](journeys/plans/WATER-PLAN.md) §6, stacked on
rung 1. A counter now carries its water supply fixture units the way an air device carries a
CFM, and the app reads them off the counter's name.

- **The field.** *Fixture units* on the Counter modal's Create tab, its Quick Count twin and
  the counter's details modal, shown on a plumbing-shaped project (or whenever the counter
  already carries a number). [features/water-fixtures.js](features/water-fixtures.js) owns
  the three as registered forms with one rule: while the estimator has not typed in the field
  it is prefilled from the name for the project's occupancy; type over it and the counter
  keeps yours. Set-only like the CFM, so a counter with no water keeps its shape.
- **The read.** water-model's `wsfuFixtureFromName` knows the trade's names (Lav, WC, UR,
  hand sink, mop sink, 3-comp sink, EWC, DW, tub, shower, washer…) and the control words
  (flush valve, tank, flushometer tank, a 1 in urinal valve); a floor sink, a floor drain, a
  hose bibb or a water heater is not a fixture. A bare public water closet reads as a flush
  valve (10), a private one as a flush tank (2.2), a public urinal as a 3/4 in flush valve
  (5), the table's first row per column. A chip beside the field says what was read,
  "→ 2 WSFU · public lavatory, faucet" with the § chip of `plumb.wsfu.fixtures` (applied
  now, `used_by: [quickCreate]`).
- **The flip.** The chip's occupancy word is a button: it flips THIS counter to the other
  column (`wsfuOccupancy` on the counter, absent = the project's) and re-reads the table,
  WATER-PLAN Q3's per-counter flip, and in the details modal writes the counter at once.
- **The override.** *WSFU for this one…* on a placed mark's context menu, the D15 CFM modal
  twinned: a positive number is `marker.wsfuOverride`, cleared deletes the key. The sidebar
  row's hover and the details modal show "(WSFU override 4.5)".
- **The Summary.** A *Fixture units* line at the foot of the Summary totals every placed
  mark's number (override, else the counter's), multiply zones honoured, per sheet in the
  hover; it names the project's occupancy.

Counters and markers serialize wholesale, so nothing in save/load, export/import or the
Artboard changed. [water-fixtures.spec.js](water-fixtures.spec.js) walks all of it; the
counter, quick, summary, details, duct and rules specs (67 tests) still pass. Not in this
rung: the `wsfu_prefill` telemetry (§8) waits for rung 4's `water_run` so the allowlist
migration is applied once.

## feat(water): rung 1 of the water-sizing ladder, the rulebook slice and the occupancy toggle (2026-09-23)

Punch row P4-WATER, the first of the six rungs in [WATER-PLAN.md](journeys/plans/WATER-PLAN.md)
§6 (Will's 2026-09-14 sequencing call: fixture-unit sizing, IPC first, water only, all six
mockup questions decided the same day). Nothing in the app sizes a pipe yet; this rung is the
numbers and the one project setting the rest of the ladder reads.

- **[water-model.js](water-model.js)**, a pure module in the support-model mold, holds every
  number the ladder will apply: `WSFU_LOADS` (IPC Table E103.3(2), per fixture the private and
  public columns, the supply control, cold / hot / total), `DEMAND_CURVE` (Table E103.3(3), the
  flush-tank and flush-valve columns) with `demandGpm` interpolating on a straight line between
  the printed rows, `WATER_VELOCITY_CAP_FPS` (8 cold / 5 hot, design practice, not a code
  table), `PIPE_ID_IN` (PEX SDR 9, copper Type L, CPVC CTS, Schedule 40 galvanized) with
  `velocityFps` and `suggestWaterSizeIn` (the smallest size under the side's cap),
  `FIXTURE_SUPPLY_MIN_IN` (Table 604.4) and `WATER_SERVICE_MIN_IN` (603.1). The plan's worked
  example reads right off it: 8 gpm cold wants 3/4 in PEX at 7.3 fps, hot wants 1 in.
- **Six rules** in `content/rules/plumbing/` (`plumb.wsfu.fixtures`, `plumb.wsfu.demand`,
  `plumb.water.velocity`, `plumb.water.pipe-id`, `plumb.water.fixture-supply-min`,
  `plumb.water.distribution-min`), all **draft** until their app surfaces land, every one of
  their 225 values carrying a `code:` pointer into the model so `build:rules --check` fails
  the moment a number in code and its rule disagree (275 pointers checked across the book now,
  up from 50). The four table rules were emitted from the model's tables so rule and code
  started equal; the transcription itself is punch row WATER-TABLES's to check against the
  printed code, the gate the plan set before the S moment is offered.
- **Occupancy** in Project Settings, one word in the Codes row's hint ("Fixture units read the
  public column") that flips to private and back, so the card keeps its height: the column the
  fixture-unit table is read in. It rides `state.codes` as `occupancy` (so every
  intake, the export and the device default carry it for free, `normalizeProjectCodes` keeps
  only the two values) and `getProjectCodes()` resolves it to public when a project never chose.
  [codes.spec.js](codes.spec.js) walks the segment, the state, the device default and the
  hydrate shapes; [constants.test.js](constants.test.js) pins the normalizer.

Next: rung 2, the counter's WSFU field with the prefill by name and the chip.

## test(view-only): the viewer's Hide marks eye, pinned across the matrix (2026-09-22)

Punch row VIEWER-HIDEMARKS, closed with no defect found. The 2026-08-31 cloud walk left the
view-link recipient's eye "check-later" and the two specs that touched it ran as the owner.
[view-only.spec.js](view-only.spec.js) now walks it as the viewer: the desktop header eye is
there (it is not an editing tool, so `viewerHideIds` leaves it), blanks the overlay and flips its
label and `aria-pressed`; the choice is written under `view:hideMarks:<token>` and survives a
reload of the same link; on a phone the eye is consolidated into the ☰ whose Hide marks / Show
marks row toggles the same state. Everything behaved; the row was a check, not a bug.

## test(ci): the specs wait for the app's own ready signal; Playwright's quiet-network wait loses a request on a slow machine (2026-09-22)

Punch row CI-NETWORKIDLE, closed, on the third diagnosis; the first two are recorded so they are
not tried again. The flake: on CI the boot's `page.waitForLoadState('networkidle')` timed out
inside the test budget (all 19 flaky errors and the one hard failure on PR #161's five runs; the
same four tests twice on PR #169; 35 to 48 minutes a job). Wrong diagnosis one: the service
worker's precache kept the network busy. Blocked, the same wait timed out 27 times. Wrong
diagnosis two: the two-core runner is starved and the boot takes the whole budget. With a 90 s
budget the same wait timed out 25 times at 90 s, and the traces of those failures show every
request finished within seconds and the page fully loaded while the wait sat for 85 s. The cause,
reproduced on a laptop with the CPU throttled four times: Playwright's quiet-network bookkeeping
loses a request and never reports idle, on a fresh boot, one time in five (12 throttled boots:
`networkidle` hung 5, mean 14.4 s; `App.bootSettled` hung 0, mean 6.0 s). Nothing in the app is
busy; the question itself is unreliable there. So every boot wait in every spec, 311 of them,
is now `waitForFunction(() => !window.App || window.App.bootSettled === true)`: the app page
waits for its boot to settle (the signal tutorial.spec.js and lessons.spec.js already used and
never flaked on), a static page (the landing, a guide) is done at load. The four specs that boot a
view link wait for `load` instead, since that boot awaits the email gate before it settles. The
test budget is 90 s on CI, 30 s locally, so a boot that takes 6 s throttled has room on a worse
runner, and the service worker stays blocked (pwa.spec.js and the rulebook precache test opt
back in): a spec should not install what it does not test. Measured: the full suite locally, 4
workers, 787 of 790 passed in 14.5 minutes and the three that failed under that load pass alone; the CI e2e job, 2 workers, five runs on 2026-09-22, every one green: 26.1 to 36.6 minutes, 773 to 777 passed,
no failures and no flaky tests, the first clean runs since the row was opened (before: 39.7 to
47.8 minutes with 2 to 4 failures).

## fix(load): Load Project opens on the device's PDF when the cloud has none (2026-09-22)

Punch row LOAD-DEVICE-PDF, closed. A PDF upload cut short by a reload leaves the marks autosaved,
the row with no `pdf_path` (or an object that is empty or missing) and the device backup holding
the blob. The restore prompt learned to use that copy on 2026-09-20; Load Project, the door most
people use, still went straight to "This project has annotations but no PDF" without looking at
the device. features/load-project.js `loadCloudProjectRow` now asks `devicePdfIfOnlyCopy` in
both branches (no `pdf_path`; `pdf_path` but the download came back empty or missing), by the
restore's rule: the backup's blob unless both sides carry a hash and they disagree. It opens the
sheets on it (`openOnDevicePdf`), hands the copy to the engine (`state.pdfBuffer`, no
`pdfStoragePath`) so the autosave tick uploads it, takes the backup's hash when the row has none,
and marks the last save as PDF-less. No device copy, or a disagreeing hash: the canvas-only
door as before. Spec: [load-device-pdf.spec.js](load-device-pdf.spec.js), signed out against a
fake row through the registered `App.loadCloudProjectRow` (both branches, the hash conflict,
no copy). Not changed: copy-project.js's `resolvePdfBufferForCloudProject` keeps its
marks-side gate for Copy project; a copy of a project whose only PDF is on this device is a
smaller door and can follow.

## fix(lines): the run stays painted while it is edited (2026-09-18)

Edit Polyline splices the run out of the page's annotations into `state.editingPolyline`
(`enterEditMode`), so the unified draw core stopped painting its stroke the moment editing
began: the estimator saw the yellow vertex dots and, since BEND-OVERRIDE, the bend chips, but
not the segments between them. The live overlay's edit block (app.js `renderAnnotations`, the
`state.editingPolyline` branch) now paints the run's segments first, the way the draw core
does for a committed run: the run's colour, the line type settings' stroke width and opacity,
a closed run closing back to its first point, solid (polylines carry no dash style), under the
dots and chips. Live path only; the export path never sees a run mid-edit. Test: a sixth case
in bend-fittings.spec.js reads a pixel on `#annCanvas` at a segment midpoint before, during and
after editing, and at the closing segment of a closed run while edited.

## feat(tour): every button, once, on a blank sheet the tour makes itself (2026-09-21)

[BLANK-TOUR.md](journeys/plans/BLANK-TOUR.md). The fourth tour, on the other axis from the
three trade tours: no plan, no trade, no numbers to get right, and every control in the header,
on the sheet, in the footer and in the sidebar pressed once, 37 steps in about fifteen minutes.
It came out of an audit of what the tours, the lessons and the courses actually press (the table
in the plan file, generated from the code): twelve header and footer controls had never been
pressed by any step (Move, Ghost, Grid overlay, Drop sizes, Save status, Export project, Close
this project, the sidebar fold, the sheet arrows, + / Fit, Redo, Clear Page); all are now.

- **The sheet is made in the browser** ([features/tour-blank.js](features/tour-blank.js)): two
  ANSI B pages from the vendored pdf-lib, a border, a title block that says 1/8" = 1'-0", and on
  SK-1 one 20'-0" dimension to prove the scale on, fed to `#pdfInput` like a dropped file so the
  intake, the sheet-size analysis and the local backup run for real. Project `blank-sheet`;
  features/lessons.js treats it as a teaching set (reset without asking), and the tour resets the
  teaching sets the same way; the reader's own plan goes through Close project, which asks.
- **A step is one button.** Sheet work sits in the engine's circles and boundaries; a toggle is
  done only once pressed and pressed back (a latch); a dialog step holds until read. No trade
  is stamped (Fixture, Pipe, Area A), so Duct sits behind ⋯ on a plumbing device and Polyline
  on an HVAC one, exactly as on a real bid. The palette baseline is taken when the sheet opens,
  because an Artboard's counters ride into every new project, and the same baseline is the sweep on
  stop: the Fixture, the Pipe, Area A and the key binding never follow the reader onto a real bid.
  Snap to 45° is the device's and goes back on stop. The sheets name themselves SK-1 and SK-2 off the
  title block, the way a real set does.
- **Doors**: the empty canvas ("or press every button once on a blank sheet", hidden once the
  tour is done on this device: `clickcount-tour-done-blank`), Learn → Every button, Project
  Settings → Help → every button, `/app/?tour=blank`.
- **Pick up where you left off**: the step the reader is on is kept on the device and the next
  start offers **Pick up where you left off** (the sheet opens fresh with every earlier step laid
  down through the same doors, then lands on the saved step) beside **Start over**. **Precision
  where it counts**: the Quick Line step's circles are tight and its check reads the footage,
  because a run is measured between the two clicks. **Share and Copy view link** have a step of
  their own that says what they do and how to reach them for real; they stay unpressed, because
  they do nothing off a cloud project and pressing them would mean saving the practice sheet into
  the reader's account.
- **Engine** (features/tutorial.js): `?tour=<id>` resolves when the link fires against every
  registered tour; a registered tour may carry `onStart()` and `onStep(id, index)`; a step may
  carry `progress()`, the neutral status line for guidance on a step with several parts (`hint()`
  stays red for misses), and `alt`, a second action button; the card's step number no longer
  wraps under a long row of dots.
- **Walked on a tablet** (768 × 1024, touch), which found engine bugs every tour had there: the
  "narrow" test was `< 768` while the app's breakpoint is 768 inclusive (an iPad in portrait), so
  the sidebar-drawer wording and the ☰ fallback never fired; the header strip scrolls sideways
  and tools past the edge were never lit (they are scrolled in now); with no control to light the
  card sat on the sheet targets; the docked card covered the targets the engine had centred under
  it. The blank tour's steps say where each control lives on a tablet (Quick keys under Settings,
  Snap in Line Type Settings, Polyline in the sidebar, Add canvas under Layers, Hide marks, Drop
  sizes, Export and Close project under ☰, the sidebar behind ☰, zoom by pinch) and light that
  door. The walk also found an app gap: the Notes ledger's header button is consolidated away
  on a tablet and nothing mirrored it, so the ☰ (features/burger-menu.js) gained a Notes ledger
  row, gated like the button.
- Spec: [tutorial.spec.js](tutorial.spec.js) walks all 37 steps through the seam and asserts the
  real state after each; the doors; the reset over a teaching set; snap restored; a tablet
  viewport walk with touch.

## feat(duct): the grease duct's cleanouts and listed wrap are priced on their own lines (2026-09-21)

The line the grease-duct reveal used to hand to the bid is now on the Duct Schedule. When any run
carries a grease material, a **Grease duct** block sits under the flex rows, outside the bid weight:
**cleanouts** by the piece, one at each change of direction (each elbow on a grease run) plus one
per 12 ft of horizontal run (NFPA 96 7.4; duct-model.js `DUCT_GREASE.cleanoutIntervalFt`,
drift-checked from the grease-duct rule), and the **listed wrap** by the square foot of duct
surface, straight duct only, since fittings are wrapped by the piece. The block reads
"1 at a change of direction + 0 along 10' of horizontal run, one per 12'" so the count explains
itself. Copy Schedule, the copy rows Summary and /Tooling append, and the report carry both lines.
`greaseDuctExtras(runs, fittings, distFt)` is the pure seam, null on a galvanized takeoff. The HVAC
course's chapter 7 reveal now reads the block (one cleanout, 47 sq ft on the sample) and the compare
card names it; the welding labor stays with pricing.

## feat(duct): the grease duct is a real run, and the fire damper is counted (2026-09-21)

The two gaps the HVAC course named on the day it merged. A duct run now has a **material**
(duct-model.js `DUCT_MATERIALS`, D25): galvanized by default and keyless on the run, or welded
black steel or welded stainless for a hood's grease duct, from the Duct dialog's Material select or
the run's right-click menu (which also gained an Airside chip). A grease run prices on its own row
of the Duct Schedule at the gauge the code fixes (IMC 506.3.1.1: 16 ga carbon steel, 18 ga
stainless) and that metal's sheet weight, its fittings the same way, and the per-size gauge override
never reaches it; the sidebar, the schedule, the copy rows, the report and the canvas chip all name
the metal. New rule page: [grease-duct](content/rules/hvac/grease-duct.md), drift-checked against
the table. The HVAC Quick tab has a **Fire Damper** type (the Fire/Smoke Damper symbol).

- **The set**: M-101 draws the grease duct darker from the hood collar to a roof curb, sloped with
  a cleanout at its elbow, and dots the kitchen's hall wall as 1-hr rated with an FD at each of its
  two duct penetrations (the kitchen branch, and the main above the kitchen door). The legend and
  keynotes say so, and that nothing goes in the grease duct.
- **The course**, chapter 7: trace the grease duct with its material (a galvanized trace is sent to
  the run menu), read what the Schedule did with it, count a fire damper at each penetration (a wall
  that is not rated is refused with the keynote), and why the grease duct would still get none.
  Chapter 9 ticks the fire-damper row as a count you can defend. The reference grew to 26 marks and
  a ninth duct row.
- Specs: course-hvac.spec.js checks the grease row (16 ga, 11.78 lb/ft, 10.1 ft, its elbow in black
  steel), the two dampers, both refusals; duct-model.test.js covers the material end to end.

## feat(course): the HVAC course, nine chapters on how a restaurant gets its air (2026-09-21)

[HVAC-COURSE.md](journeys/plans/HVAC-COURSE.md). The third course, the same way as the two before
it: the engineer's drawing is the answer key, a question is answered with a click the check refuses
when wrong, and this time the app's arithmetic carries most of the teaching, because the HVAC side
already knows a room's air, a system's capacity, a run's gauge and pounds, and whether it fits the
roof and the fan.

- **The set** (scripts/sample-hvac.js, `npm run build:sample-hvac`): M-101 the mechanical plan on
  `restaurantShell` (24 devices tagged by the schedule with their flex dashed, the main drawn at
  width with its size printed where it steps and a 2" wrap, four branches, the restroom exhaust, the
  hood's grease duct and its keynote, the roof equipment keyed outside the east wall), M-501 the
  equipment, diffuser and room air schedules, M-601 a building section at 1/2" = 1'-0" with the
  wrapped main dimensioned in the plenum.
- **The course** (features/course-hvac.js): which unit moves the most air (the hood fan, not the
  RTU), which room breathes hardest and why, rooms boxed with the schedule's type and CFM and the
  deck height, the palette from the diffuser schedule with a CFM per tag and 24 devices placed by
  tag, why the kitchen necks are bigger, RTU-1 as a system with its capacity and ESP and why 3,000
  for 2,650, the main traced at 24×12 stepping at S where the plan prints it, the diffusers hung on
  the runs and what that changes, the fittings the run counted for itself, the section measured and
  *Fits the roof* answered by the deck height, *Static path* read as a lesson in ESP, the grease duct
  noted (NFPA 96) and why it stays out of the gauge table, the restroom exhaust as an exhaust run,
  make-up air and the interlock, the whole set against a reference by size with the bid weight, the
  duct rows of Bid Check with the ones the set already answers.
- **Runs laid through the model.** Seeds lay a run with duct-model's `makeDuctRun` and
  `App.reinferDuctFittings`, synchronously, because the lesson kit seeds before it switches the page;
  the reader traces by hand with the tool. Attach is its own step: a diffuser counts toward a
  system's designed air and the static path only once a run reaches it.
- The Learn menu holds three sections; the empty-canvas line offers "plumbing or its power or its
  air"; Project Settings → Help has all three.
- Specs: [course-hvac.spec.js](course-hvac.spec.js), twelve tests: every chapter through the seam
  with the numbers its bodies quote (the main 32.5 / 11.67 / 10 ft by size, designed air 0 before
  the runs and 2,350 after, the plenum's two rows auto and ok, the exhaust 27.58 ft of round), the
  wrong roof key and the wrong grease duct refused, the main traced at the wrong sizes named, the
  doors and three courses in one menu.
- Open: HC-REVIEW, a trade read of chapters 2 to 7 and M-501's numbers. No fire dampers (no rated
  wall in the set), the grease duct is a note not a run, chapter 9 says so.

## feat(course): the electrical course, nine chapters on how a restaurant gets its power (2026-09-21)

[ELECTRICAL-COURSE.md](journeys/plans/ELECTRICAL-COURSE.md). The plumbing course's sibling, built the
same afternoon, the same way: the engineer's drawing is the answer key, a question is answered with
a click the check refuses when wrong, the explanation and its section on the next card, and this
time the app's own arithmetic teaches too.

- **The set** (scripts/sample-electrical.js, `npm run build:sample-electrical`): the same Main St
  Restaurant as P-101 on the same shell, which was factored out of P-101's drawing as
  `restaurantShell(opts)` (lights, plumbing tags and drains as options; P-101 proved unchanged element
  for element). E-101 the power plan, E-201 the lighting plan with every fixture's letter beside it,
  E-501 the fixture and panel schedules, E-601 the one-line. Every device sits at a P-101 coordinate.
- **The course** (features/course-electrical.js): which receptacles must be GFCI (NEC 210.8(B), a
  duplex clicked as one is told it has no sink within 6 ft, and the one the engineer drew plain in the
  kitchen has to be found and flagged), the working clearance measured in front
  of LP-1 (110.26), the dishwasher's row highlighted and read (240.4(D), 310.16), the palette from the
  fixture schedule and 36 fixtures placed by the letter, the fixtures with a battery (700.12, IBC
  1008), occupancy sensors (IECC C405.2.1), a raceway that knows its conductors and the chain that
  writes the verticals, fill judged against Chapter 9 Table 1, the voltage-drop row warning at the
  default 12 A and clearing at the 6 A the engineer scheduled (210.19 informational note), the
  three-phase J-box found, the shunt-trip RFI, the feeder traced with 4 #3/0 + #6 G and judged for
  fill, the whole set against a reference of 69 marks and three runs, the circuit schedule in the
  report, the electrical rows of Bid Check.
- **The lesson kit opens a named set** (`lesson.set` in features/lessons.js: url, name, page count,
  trade), so the plumbing set stays four sheets. **The Learn menu holds a section per course**
  (`App.courseSections`; the plumbing section moved to `#learnCourseList-plumbing`). The empty-canvas
  line offers "plumbing or its power"; Project Settings → Help has both. The plumbing course's
  ARCHITECTURE row, lost in the targets merge, is back.
- The schedule reader's descriptions also stop at a bare integer column (volts, watts).
- Specs: [course-electrical.spec.js](course-electrical.spec.js), twelve tests: every chapter through
  the seam with the numbers its bodies quote (the chain 60.5 ft with four 9.5 ft verticals, the
  homerun 84.17 ft, the feeder 12.33 ft, fill on the feeder in the thirties), the wrong GFCI click
  refused, the voltage-drop row's warn-then-clear, the doors and both courses in one menu.
- Open: EC-REVIEW, a trade read of chapters 2 to 7 and the panel schedule. Fire alarm is absent from
  the set on purpose; chapter 9 says so. The HVAC course is next.

## feat(course): the plumbing course, nine chapters on how a restaurant gets its plumbing (2026-09-21)

[PLUMBING-COURSE.md](journeys/plans/PLUMBING-COURSE.md). The owner's ask: "a short tutorial, and a long
tutorial where we use the opportunity to coach the user how plumbing, electrical and HVAC work, and
the rules, and why things are where they are." The short one is the tours and the lessons; this is
the long one for plumbing, built first because only plumbing has an engineered sheet. Decisions:
plumbing first, the engineer's drawing is the answer key, the drawing may change to teach better.
Two rounds the same day: a first cut, an honest "is this the best we can do" (no: the coaching told
with a delay, the drawing was thin, the app's unique features were mentioned not used), and the
rework below.

- **The course** (features/course-plumbing.js) is nine chapters on the tour engine, each the length
  of a lesson, resumable, ticked on the device: Read the sheet, The fixtures and where they sit,
  Water, Waste and vent, The riser, Gas, The enlarged plan and the typical, The whole sheet, Check
  it and hand it off. It runs on the lesson set and reads `App.lessonKit` (features/lessons.js, now
  exposed) at call time; chapters stand alone the way lessons do. Merged onto the on-sheet targets
  engine the same day: every sheet step declares its circles or boundary and counts only inside
  them, a QUESTION step deliberately draws none (a circle on the answer would be the answer), and
  each step's action is the engine's seam, `App.tutorialDoStep`, for the spec and the finish button.
- **A question is answered with a click.** "Which hand sink serves the cook line?" passes only on
  the sink by the range and tells a wrong click which sink that was. "Put a note on a fixture whose
  waste must never enter the interceptor" passes on a water closet, a lavatory or the mop sink and
  says a hand sink carries grease. "Where must a cleanout be?" counts four and names the missing
  ones by room. The explanation, with its section (IPC 604, 608, 704, 708, 709, 710, 802, 901, 903,
  1002, 1003; FDA Food Code 5-202.12 and 5-204.11; IFGC 402 and 409.5; NFPA 96), opens the next
  card. Where nothing can be clicked, the engine's `reveal` holds the answer behind "Show the
  engineer's answer". Every count step's hint names what is still missing, by room.
- **The app's own features do the work**: the schedule reader builds the eight counters from P-501's
  table (chapter 2), the waste goes on its own layer (chapter 4), the hot water return is traced as
  its own type, the FD counter carries a Trap primer child count, Summary Legend, Export PDFs and
  the notes ledger each get a step.
- **The whole sheet, against a reference** (chapter 8): "Finish the takeoff for me" lays every fixture
  and every run; the reference is computed from the same flat geometry (seven line types, twelve
  counts, thirty-four marks) so it cannot drift from the drawing; the compare card is a body that
  is a FUNCTION, rendered live, with the reader's feet beside the reference's and the run a short
  one is missing.
- **The drawing**: P-101 gained its waste side (a 4" sanitary line under the restrooms that joins the
  sewer DOWNSTREAM of the interceptor, a 3" grease line from every kitchen, dish and bar fixture,
  four cleanouts, two VTRs, an RPZ, a hose bibb, general notes naming materials and slope) and a
  hot water return with its own dotted line; P-501 gained WSFU and DFU columns and a note adding
  the drainage load to 47 DFU against a 4" sewer's 180 and a 3" sewer's 36; **P-601 is new**, the
  restrooms' waste and vent riser as an elevation at 1/4", to scale, so a trap arm can be measured
  against Table 1002.2 and the stack traced from the drain to a foot above the roof. Nothing that
  was on P-101 moved (the tours' and lessons' specs ran unchanged); the one dimension string that
  lied, 36'-0" over a 35'-10" wall, says what the wall measures. The lesson set is four sheets.
- **Engine** (features/tutorial.js): `reveal` / `revealLabel`; a body may be a function; `cardAt`
  places a card with no control.
- **Three small product changes**: a tag may carry a hyphen or lead with a digit (tag-model.js
  `TAG_RE`, so WC-1 and 3CS-1 read as tags; the unit test grew); the schedule reader's link is
  offered on plumbing projects too (features/tag-reader.js); Copper and PVC join the Quick creator's
  default materials (constants.js `LINE_DEFAULTS`).
- **Doors**: the Learn menu's third section (progress, ticks, the next chapter lit; the card scrolls
  as one region now), the empty-canvas "plumbing course" link, Project Settings → Help,
  `/app/?course=plumbing`, `/app/?chapter=plumbing:<id>`. The learning guide lists the chapters;
  the plumbing guide points at the course.
- Telemetry rides `tour_step` (`tour: 'course:plumbing:<id>'`). No new event type.
- Specs: [course-plumbing.spec.js](course-plumbing.spec.js), fourteen tests: every chapter's path
  end to end on real state with the numbers its bodies quote (the trunk 99.17 ft with its riser,
  ten hangers and three 90s; the return 40.42 ft; the sanitary line 66.25 ft and the stack 17 ft;
  the gas 35.5 ft with one 90 and four drops), the wrong click refused with its hint, the schedule
  reader's eight tagged counters, the reference and the live compare card, the doors, the reveal.
  teaching-labels.test.js reads the course file too, which is why its point lists are flat.
- Open: PC-REVIEW on the punch list, a trade read of chapters 2 to 6 before the course is offered on
  the landing. The electrical and HVAC courses wait on E-101 and M-101. Fixture-unit sizing in the
  app (WATER-PLAN) would let chapter 3 confirm the engineer's sizes instead of reading them.
## fix(boot): the boot no longer outruns the feature scripts (2026-09-21)

Found chasing a CI failure on the on-sheet targets PR. app.js's async boot calls into
features/*.js (`App.openLastSessionRestorePrompt`, `App.initViewOnlyMode`), and those scripts sit
AFTER app.js in the shell. The boot normally loses that race, but with a warm cache and a quick
IndexedDB read it can win, and then a reload onto a device holding a saved session threw
"App.openLastSessionRestorePrompt is not a function": the boot died before `updateUI`, the saved
session was never offered, and the page never went network-idle. Timing-dependent, so it showed up
as scattered 30 s `waitForLoadState` timeouts across unrelated specs in CI (5, 13, 19 and 22 flaky
tests on four runs this day) and, locally, in two of three reloads after a tour.

`shellScriptsReady()` resolves at DOMContentLoaded, by which point every classic script has run;
the boot awaits it before the view-link path and before the silent pre-apply. It sits BEFORE the
pre-apply on purpose: the pre-apply-to-offer stretch must stay free of awaits so no backup write
can interleave. Spec: restore-last-session.spec.js "BOOT RACE" serves the feature file 1.5 s late
and expects the offer; it fails without the fix. The three whole-tour specs also got the 90 s
budget their siblings have.

It was NOT the main source of the CI flakes, though: the next run still had 16. Every one of
them, and the run's one hard failure, was `page.waitForLoadState('networkidle')` timing out. A
fresh context installs the service worker and precaches about 155 files, so a slow runner's
network does not go quiet inside a test's budget. tutorial.spec.js now waits on the app's own
signal (`App.bootSettled`) the way lessons.spec.js always has (zero flakes across the runs);
the rest of the suite is punch row CI-NETWORKIDLE.

## feat(learn): the reader does every step, inside targets drawn on the sheet (2026-09-21)

The owner, after a morning with Learn: "Instead of being able to click through it, I would like
circles on the page, or boundaries, where a user has to do those actions within those boundaries.
The boundaries could be quite gracious, and they also clarify where the user should make those
actions." Mocked first, then built for all sixteen walkthroughs (the thirteen lessons and the
three trade tours).

- **Targets on the sheet.** A step that works on the plan declares `zones` in the sheet's own
  points: a **circle** on each thing to click, a shaded **boundary** around anything to drag a box
  over (with the thing it must wrap dotted inside). They are drawn over the plan in `#tourZones`
  (an SVG that never takes the pointer, redrawn every frame from the sheet canvas's own box, so it
  rides pan, zoom and resize with no hook into either), numbered, and turn green with a tick as
  each is satisfied.
- **The check counts only what is inside.** `markZones` gives each mark to its NEAREST circle, so
  close fixtures never both light from one click; `boxZone` wants a box that holds the inner
  rectangle and stays inside the outer one; `pathZones` wants a corner in each circle in order and
  ticks them while the trace is still in progress. Measure steps keep their true test, the
  reading, with circles on the two tick marks. A miss is named on the card in plain words ("A
  mark outside the circles does not count. Press Ctrl+Z…", "That box misses part of what it should
  wrap…", "That drop is on another end…") and nothing is ever deleted for the reader.
- **Gracious by construction.** A circle is a foot or two of plan and never under 26 px on screen
  (`zoneR`: the radius that counts is the one drawn). On entering a step whose targets would draw
  small or off screen, the sheet zooms to them once (`focusOnZones`, never past 3x, never under
  the fit): the plumbing tour's water closets are 30 pt apart and now arrive at 292%.
- **The card no longer does steps.** "Do it for me" is gone. **Show me where** pulses the target
  or the lit control (and turns to the target's sheet). **Next** is disabled until the step is
  really done; a quiet **Skip this step** link keeps anyone from being stuck and logs
  `tour_step { skipped: true }`. The one exception is a step nobody can do by hand, `handsOff`
  (fetching the sample sheets): its button still does it. Each step's `action.run` survives as a
  spec and screenshot seam, `App.tutorialDoStep()`, with `App.tutorialStepInfo()` and
  `App.tutorialZoneScreen()` beside it.
- **The card keeps off the targets**: it takes the first viewport corner that covers none of them
  (it sat on circle 1 of the prove-the-scale step), and while targets show the spotlight's dim
  drops to a veil so the drawing under a boundary stays readable. Its buttons are two rows now.
- Specs: by REAL clicks, a click outside a circle does not advance and says why while one well
  off-centre inside does; a half box is refused and a wrapping one passes; a trace ticks its
  circles corner by corner; the plumbing tour's circled water closets and its typical-floor
  boundary (tutorial.spec.js, lessons.spec.js: 35 tests with restore-last-session).
## fix(legend): the corner grip sizes the legend, smaller as well as bigger (2026-09-21)

Grace's field report: "you can move it but can't shrink it." The legend's bottom-right grip
set the box's width and height with a floor at the rows, so dragging inward snapped back and
dragging outward grew a bare white patch past the rows. The Summary Legend dialog's size
slider did shrink the block, but nobody looks for a slider when there is a grip, and its
50% floor on a D sheet (the legend follows the sheet since 2026-09-19, about 2× there) only
got the block back to where it had been.

- The grip scales the legend as a whole: the pointer's travel along the box's diagonal
  multiplies `legendSettings.legendScale`, the same knob the size slider sets (the slider
  reads the drag when the dialog opens next). Inward shrinks, outward grows, and the rows
  follow; the box always hugs its rows in drawLegend. `userResized` is retired: a box an
  older save grew past its rows snaps back to them. The range is 25%..400% in both places
  (`LEGEND_SCALE_MIN` / `LEGEND_SCALE_MAX` in constants.js; the slider's floor came down
  from 50).
- Undo puts the size back: the full undo snapshot carries `legendSettings` (the grip pushes
  one at the press, as it always did, but the box it restored no longer decided the size).
- Every knob on the Summary Legend dialog marks the project dirty now; only the style
  segment did, so a size or opacity change alone was never saved. The sliders mark it once,
  at the release.

canvas-draw.test.js pins the box at half and twice the scale and the snap-back of a legacy
oversized box; [legend-resize.spec.js](legend-resize.spec.js) drags the real grip both ways,
undoes, and reads the slider.

## fix(turn-in): the edit button holds a beat after it acts (2026-09-21)

Punch row **R1-RECLICK**, decided and closed. `[Check out to Edit]` and `[Turn In]` are one button
in the same pixels of the header (and its copy in the sidebar), and the label flipped the instant
the first action landed, so a second click undid the first: checked out, then turned straight
back in. The field report's pair was 16:36:01 then 16:36:04, a second click by someone who had
not seen that the first one worked. The decision: a brief hold, no confirm on Turn In (a confirm
would tax the many deliberate turn-ins a day to stop a mistake that is cheap to undo).

- After a checkout or a turn-in succeeds FROM THE BANNER, it reads **"Checked out ✓"** or
  **"Turned in ✓"**, disabled and in the quiet colour, for 3 s, then offers the opposite action as
  before. Three seconds because the reported second click came three seconds later; nobody checks
  out and turns in on purpose inside that.
- features/turn-in.js owns it: `holdEditBanner` after a successful action,
  `App.applyEditBannerHold(bannerEl)` called by updateUI (app.js) just before the sidebar copies
  the header's markup, so both banners hold alike. updateUI rebuilds the banner on every call, so
  the hold is re-applied each time and a timer's updateUI ends it.
- Only the held action is held. A project turned in here and checked out again from the admin
  notice or Project Settings offers a working `[Turn In]` at once (the first cut swallowed every
  banner click during a hold; turn-in-self-release.spec.js's new timeout report named it on its
  first run). Expired, Unsaved / Save and "someone else is editing" are never held. Project
  Settings' own Check Out and Turn In are separate buttons and are unchanged.

reclick-hold.spec.js (cloud-gated): a double-click on each label acts once and the state stays; a
click two seconds into the hold does nothing; the sidebar holds too; the hold ends by itself.
Gates: that spec with turn-in-self-release, close-project, save-status, header-strip-trade and
view-only, `npm run check`.

## feat(learn): Learn, thirteen short lessons for every part of the app (2026-09-21)

LEARN-LESSONS and LEARN-FLIP, phases 3 to 5 of [LEARN-PLAN.md](journeys/plans/LEARN-PLAN.md). The
owner's ask: "a tutorial where they can go through and use all parts of the app."

- **Learn** is a menu (`#learnModal`) of thirteen lessons, two or three minutes each, beside the
  three five-minute trade tours: Sheets, Scale, Counting, Measuring, Chain and child counts,
  Repeats, Organizing, Fixing mistakes, Notes and questions, Check and prove, Deliverables, Working
  faster, and a guided read of the cloud half (a lesson cannot run on a cloud project). Same engine
  and the same rules as the tours: every step checks REAL state, every doing-step offers Do it for
  me through the app's own doors, controls are named as they look on screen.
- **Doors**: "every tool, one short lesson at a time" on the empty canvas, Project Settings → Help →
  lessons, `/app/?learn=1`, and `/app/?lesson=<id>`. Thirteen guides gained a **Try it** line that
  opens their lesson; the plumbing guide links two.
- **The lesson set**, `samples/sample-lessons.pdf` (`npm run build:sample-lessons`): the engineered
  sheet could not teach pages, a second scale, a scale zone or a typical, so two sheets were drawn
  for the purpose. P-401 has the restrooms at 1/4" with 12'-0" strings to prove it, and a hand sink
  station detail at 1/2" that is TYP. OF 4 with a 4'-0" string inside it; P-501 is the fixture
  schedule scanned sideways. The engineered sample plan and the hero films are untouched.
- **A lesson stands alone and costs nobody their work.** Its first step opens the sheets fresh and
  seeds what it takes for granted; over the reader's own plan that goes through the app's one Close
  project question, over the last lesson's sheets it just resets; a lesson's palette items are swept
  before the next, an Artboard palette is left as it was. A finished lesson is ticked on the device
  (`clickcount-lessons-done`) and hands back to the menu with the next one lit.
- **Shipped on, not behind a flag.** The plan staged it behind `?ff=learn` with a flip to follow.
  The owner approved turning it on, the whole path is pinned by spec, and the feature is additive
  (two links and a dialog), so the dormant stage bought a second 34-minute CI run and nothing else.
- **Engine** (features/tutorial.js): `App.registerTour`, `App.tourKit`, `onStop`, links in step
  bodies, and three fixes found by walking the lessons: the card sat ON the button it pointed at
  (Trim your set's Open), so it now tries right, below, left, above, then the far corner, takes the
  bottom-left when the sheet itself is the target, honours a step's `cardAt`, and drags by its head;
  two rasters back to back on a page switch left the sheet blank, so a lesson lands with one.
- **An app bug found on the way**: a dialog's × re-dispatches Escape on `document`, and the keydown
  handler called `e.target.matches` on it: a console error on every × of a dialog with no Esc rung
  (the proof breakdown, Export PDFs). Guarded.
- Telemetry rides `tour_step` (`tour: 'lesson:<id>'`), so there is no new event type and no migration.
- Specs: [lessons.spec.js](lessons.spec.js), 16 tests: each lesson's do-it-for-me path end to end with
  the takeoff it claims (the gas main reads 39.5 ft with two 90s; the zone's 4'-0" reads 4'-0" on a
  1/4" sheet; one mark reads 4 under a x4 zone), the doors, the reader's plan, the card.

## docs(guides): the plumbing, electrical and HVAC guides follow their tours (2026-09-21)

LEARN-GUIDES, phase 1 of [LEARN-PLAN.md](journeys/plans/LEARN-PLAN.md). Every claim was walked in
the app first; every picture is the takeoff the trade's own tour builds.

- **Plumbing** is rewritten end to end around what its intro always promised: prove the scale,
  count, Chain a battery, Drop for the risers, hangers from the rulebook with the § IPC 308.5 chip,
  Fittings from bends and the vertex menu's "No fitting here", multiply and scale zones, RFI notes
  and Copy RFI Flags, the plumbing Bid Check rows, the proof breakdown, the hand-off.
- **HVAC** no longer says to trace duct with Line and Polyline. It is rooms and CFM targets, air
  devices that carry their CFM, a system with a capacity, the Duct tool sizing itself at `S`,
  strays and Attach to nearest run, fittings that count themselves, the Duct Schedule and Bid
  weight, Bid Check and the export gate, the compact M-sheet legend, and the Duct block in
  Copy to /Tooling. The long form stays in duct-takeoff-by-the-pound.
- **Electrical** gains the tour pointer it never had, Fittings from bends, the § chips and code
  edition, the compact E-sheet legend (the old sentence said a tally), and a Bid Check picture
  with the warning the tour really ends on: three counted receptacles on no run. The tour's Bid
  Check step now says what the reader sees there rather than what the section can do in general.
- All three link straight into their tour (`/app/?tour=<trade>`).
- `scripts/build-screenshots.js` gains `tourSetup(tour, stopAt, after)`: a shot that presses
  "Do it for me" through the tour and frames the result, so a tour change re-shoots its guide.
  Six new shots. `[[chain]]` and `[[drop]]` join the guide icon shortcodes.

## fix(tutorial): a tour starts clean, leaves no dialog over its next step, and fits a phone (2026-09-21)

LEARN-ENGINE, the engine half of [LEARN-PLAN.md](journeys/plans/LEARN-PLAN.md). All four were seen
in a live walk, not read off the code.

- **A `?tour=` link no longer gets the restore offer on top of it, or the last tour's marks inside
  it.** Three holes, one cause: a tour link starts the tour 600 ms after load, and the boot did not
  know one was coming. `App.isTutorialPending()` covers that gap; the restore offer's blocker and
  the boot's silent palette pre-apply (`bootSessionBusy`) both read it. And
  `maybeReapplyLocalBackupMarks` (features/pdf-intake.js) stands down while a tour runs: every tour
  opens the same sample PDF, so the last tour's backup hash-matched it and its water closets landed
  in the HVAC tour. The offer still comes when the tour ends, as before.
- **Entering a step closes the dialogs the last one left open** (`closeStrayDialogs`): the ladder
  only lights a control inside an open dialog, so the plumbing Hand it off step sat dark under the
  proof breakdown. A dialog that holds one of the new step's targets stays (the ladder follows the
  reader into it); the restore offer and the app's confirm are never touched. It dismisses the way
  the dialog's own × does, so each modal's cleanup runs.
- **`hold: true`** on a step: done lights Next, nothing advances by itself. The proof step has it;
  it used to move on 0.9 s after the breakdown opened, before anyone could read it.
- **On a phone** (under 768 px, or a coarse pointer) the "(or press S)" asides go, a sidebar step
  says where the sidebar is and lights the ☰ until the drawer is open (the ladder now skips a
  control parked off the side of the screen, which `offsetParent` alone does not catch), and the
  card docks full-width to the far edge from its control, capped at 40% of the height with its
  buttons pinned.
- Specs: tutorial.spec.js gains the link-after-a-tour case and the phone case, and pins the proof
  hold and the lit export button.

## docs(learn): the teaching surfaces name the app's real controls; LEARN-PLAN (2026-09-21)

A docs pass plus a live walk of the plumbing and HVAC tours, ahead of the trade-guide rewrite and
the lessons ([journeys/plans/LEARN-PLAN.md](journeys/plans/LEARN-PLAN.md), the plan of record).

- **"Copy to PipeTooling" is gone from every teaching surface.** The button has read
  "Copy to /Tooling" since the hand-off grew a second destination; five guides and the plumbing
  tour's Hand it off step still used the old name.
- **Two tour steps said the wrong thing.** The plumbing step that counts Women 108 was titled
  "Count the Men's room" (now "Count the water closets"); the HVAC tour's last reading step named
  a "Legend Settings" dialog whose title is "Summary Legend".
- **The guard is a test, not a convention**: [teaching-labels.test.js](teaching-labels.test.js)
  (Node, in `npm run check`). Every `[[control]]` a tour step names must be text, a title or an
  aria-label in app/index.html, an action's own label, or a label a feature file renders (proven
  by a file + literal pointer in `RENDERED_IN_JS`); and no guide or tour may contain a label in
  `RETIRED`. Rename a control and the test names every surface still teaching the old one. It
  found the "Legend Settings" miss on its first run.
- GUIDES-PLAN.md re-stamped (all fifteen articles are published); four LEARN rows on the punch list.
## fix(sign-in): signing in no longer wipes the takeoff made signed out (2026-09-20)

Found while checking whether unsaved on-device work survives a sign-in. It did not: a plan opened
and marked signed out, then a sign-in from inside the app, ended with the page reloading itself
onto an empty canvas, the marks and the device backup gone and nothing offered back. That is the
try-it-then-sign-in path, not an edge case.

The cause was the admin force-reload. `checkGlobalForceReload` (save-engine.js) runs at sign-in
and reloads when the server's `force_reload_after` stamp is newer than the browser's own. A
browser that had never been through one has NO stamp, which read as 0, older than everything, so
the first sign-in on any browser always fired it. And `doGlobalReloadNow` cleared the device with
`indexedDB.deleteDatabase('clickcount-pdf-cache')`, the database that also holds the takeoff
backups, the one copy of work that is not in the cloud.

- **A browser with no stamp adopts the server's stamp and does not reload** (a
  `global_reload_baseline` save-status event). It loaded this shell moments ago, so there is no
  broadcast it can have missed; one made AFTER this still reloads it. The takeoff stays on
  screen through the sign-in.
- **A force reload keeps the takeoff backups.** It writes one last backup, then
  `idbClearCachesKeepTakeoffBackups` (idb.js) empties every other store exactly as before (the
  PDF cache, view PDFs, zoom rungs, icons, logs, upload-resume) and leaves `takeoff_backup` and
  its meta alone. The clear is awaited, capped at 2 s each, because a transaction still open at
  unload is aborted. After the reload the work comes back through "Project from Last Session".
- **It keeps the `clickcount-last-project` pointer too.** Signed in with unsaved marks, autosave
  can create the cloud project in the moment before the reload; without the pointer the fresh
  document would offer nothing, though the work was safe in the cloud. Reasoned from the code,
  not reproduced. Advanced's "Clear cached data and reload" is the user's own button and is
  unchanged.

signin-keeps-takeoff.spec.js (cloud-gated, against the real project's stamp): no stamp, no
reload, the plan and three marks still there, the stamp adopted; a stale stamp, the reload
happens and Keep brings the three marks back. Engine unit tests: the clear replaces
`deleteDatabase`, and a browser with no stamp takes the baseline and reloads for a later
broadcast. idb.test.js pins the selective clear. upload-then-save.spec.js's stamp seeding still
holds. Gates: the full local suite, `npm run check`.

## fix(restore): Keep uses the device's PDF when the cloud has none, and uploads it (2026-09-20)

Asked: when someone continues from a file that is on the device but not in the cloud, is the
next step, uploading it, available, and does it still auto-sync? Walked end to end on the test
account rather than read off the code.

**What already worked.** Signed in, nothing has to be clicked: the moment a plan has a mark, the
engine's autosave CREATES the cloud project ("Autosave: creating project in cloud"), syncs the
marks, checks the project out to the user, and then uploads the PDF on its own
(`uploadLocalPdfToCloudIfNeeded` on the autosave tick). Later edits autosave. Signed out, the
header's Unsaved / Save is the door, after signing in.

**What was broken.** A reload before that PDF upload lands leaves the cloud row with marks and no
`pdf_path`, and the file only in the device backup. Keep on "Project from Last Session" then
failed with "Failed to restore project: No PDF available for this project", over an empty canvas,
with the PDF sitting on the device. `doRestoreLastProject` only used the backup's PDF when the
backup's MARKS were newer than the cloud's (`useIdbBackup`), and the marks had already synced.

- **The device's PDF is used when it is the only copy** (`!proj.pdf_path`, and no hash conflict),
  whichever side has the fresher marks. The cloud's marks still win when they are newer.
- **Then it goes up by itself.** The restore hands that copy to the engine as `state.pdfBuffer`
  (it used to null it), so the autosave tick uploads it with no Save click, and the project
  keeps autosaving.
- **When the PDF is nowhere** (the reload beat the device backup's first write too), Keep hands
  the row to `App.loadCloudProjectRow`, whose "this project has annotations but no PDF" dialog
  asks for the file, lays the saved marks on it, and the engine uploads it. It used to be a
  dead-end toast. `pendingRestore` is cleared before the hand-off, so no backup write is held
  behind a hidden prompt.

restore-device-pdf.spec.js (cloud-gated, two cases, storage uploads held with `page.route` so the
cut-short upload is deterministic). Found on the way, punch row **LOAD-DEVICE-PDF**: Load
Project's no-PDF branch has the same blind spot. Gates: the new spec, restore-last-session,
esc-ladder and the load-project specs, `npm run check`.

## fix(restore): a last-session offer no longer lands on a plan opened meanwhile (2026-09-20)

Punch row **RESTORE-LATE**, closed. The "Project from Last Session" prompt is offered when boot's
sign-in resolves, and deferred (retried on every dialog close, with a 1 s poll) while a tour or a
dialog is up. Nothing checked whether the user had opened a plan in the meantime, so on a slow
connection they could upload a plan, answer Load Annotations, and have "reopen your last
project?" land on top of their Save dialog.

The rule, decided with the trade-off laid out: **drop the cloud offer, keep the on-device one.**

- A **cloud** offer (`{ cloudLast }`) is only a pointer. Once a plan is open
  (`state.pages.length > 0`) it is dropped, whether it arrives then or a deferred retry finds it
  so. Nothing is consumed: `clickcount-last-project` stays, the project is in Load Project, and
  the offer returns next boot. The drop is a `restore_prompt_dropped` save-status event.
- A **local** offer (unsaved on-device work) still shows over an open plan, as before. It is the
  only way back to that work: the open plan's own backup outranks the held record at the next
  boot (save-utils.js `pickBootRestoreCandidate`), so dropping it would lose unsaved work without
  the user ever being asked. The offer after a tour ends is unchanged for the same reason.

One check at the top of `openLastSessionRestorePrompt` (features/restore-last-session.js), which
the deferred retry also goes through. The T1-01 write hold is untouched: a dropped offer never
became `pendingRestore`. Gates: restore-last-session.spec.js (6, the new case covers the deferred
retry, the on-the-spot drop, and the local offer still showing), the full local suite,
`npm run check`.

## test(turn-in): the flag-on Turn In wait reports why it timed out (2026-09-20)

Punch row **TURNIN-FLAKE**, worked and still open. Once, in about sixteen parallel runs of the
five cloud spec files, turn-in-self-release.spec.js's flag-on Turn In never showed "Project turned
in." inside its 15 s wait, and the failure said nothing else. Six more parallel runs were green,
so it was not reproduced. What changed: that wait now fails with the save-status log since the
click, the visible toasts, the open dialogs and the banner's text, so the next occurrence names
its cause instead of timing out mute. The candidates, from reading `doTurnIn` (save-engine.js):
its refusals end in a plain toast, not the turned-in card: the pre-probe reading the connection
as offline (likelier with four workers on one account), "Sync in progress, try again in a
moment", and "Turn In is already running".

Found while stressing it (every Supabase call delayed 2.5 s, test-only): the "Project from Last
Session" prompt opened over the spec's Save Project dialog. The prompt is deferred while another
dialog is up and retried every second, but nothing checks that the user has opened a plan in the
meantime. That is a real hazard on a slow connection, in backup-sensitive code, so it is punch
row **RESTORE-LATE** rather than a drive-by fix.
## fix(film): a room drag no longer misses in a full render (2026-09-20)

Punch row **FILM-DRAG**, closed. Two of three full HVAC renders stopped at `boxRoom`'s wait for
the Room Size dialog; the quick `--chapters-only` pass never did. The cause is the app's own
gesture rule, not the script's logic: on a rect tool a press that sits still for 280 ms becomes
hold-to-aim (app.js `AIM_PRESS_MS`), and only a move past 6 px first promotes it to a drag
(`RECT_DRAG_MIN_PX`). A rendered frame costs 100 ms or more and the film's eased move starts
with sub-pixel steps, so under a render the hold fired before the drag armed and the release
placed one corner instead of closing the box.

`boxRoom` (scripts/build-hero-video.js) now nudges the real mouse 8 px right after mouse-down,
before the first frame is shot, so the drag claims the gesture at once; the drawn cursor is
`R.cur` and does not move. Frame counts are unchanged (3,086), so the committed film and its
chapters file stand. Three of three full renders ran clean with it. The gotcha in
journeys/plans/LANDING-REFRESH.md now carries the cause instead of the workaround.

## feat(intake): sheets name themselves from the title block (2026-09-20)

Punch row **SHEET-TITLE**, closed. A page's default label was the file name and a page number,
"bid-set.pdf, p24", until somebody typed a better one in Prepare PDF. The app now reads the sheet's
number and title off its own title block, the way D24 reads room names off the plan, and labels
the page "P-101 · Plumbing Plan". The label already flowed to the sidebar, the report headings,
the legend title, a line type's "on pages" list and Prepare PDF's tiles and Page Name tab, so this
is the reader plus one default.

- **The reader** is pure, sheet-title-model.js (`readSheetTitle`, unit-tested). The NUMBER is a
  whole text item shaped like a sheet number (A-101, M2.01, FP-101, E001) inside the title-block
  zone (the bottom 28% of the sheet or its right-hand 22%): the tallest wins, a SHEET / DWG NO
  caption and the bottom-right corner break ties, so a panel tag on the plan ("LP-1") or a
  referenced sheet in a keynote is not it. The TITLE is the line a TITLE caption points at, or
  one that names a kind of drawing (PLAN, ELEVATIONS, SCHEDULES…) nearest the number; the value
  under a PROJECT or CLIENT caption is never it; two or three stacked lines are joined; a shouted
  title is calmed to "First Floor Plan" (HVAC, RCP and numbers stand). No title: the number alone.
- **Conservative on purpose.** A label nobody typed must be right or absent: no text layer (a
  scan), no title block, or no sheet number reads as nothing and "file.pdf, pN" stands.
- **The intake** (features/pdf-intake.js `applySheetTitles`) reads each NEW page once, on a fresh
  upload and on Add pages, before Prepare PDF opens, so the trim grid shows the read names. It
  replaces only the intake's own default (`isDefaultPageLabel`), never a typed name or a saved
  project's label. A sheet stored sideways is tried in the other three rotations from the same
  text fetch. Sequential under a 2 s budget: thirty sheets read in about 0.3 s, and a huge set
  stops reading rather than holding the upload (the rest keep their file names).
- features/tag-reader.js publishes its pdf.js-content conversion as `App.textItemsFromContent`,
  which the intake shares; its own read is unchanged.

Both sample sheets read ("A-101 · First Floor Plan", "P-101 · Plumbing Plan"). The project is
still named for the file. The hero films type the sheet's name on camera as before; the field
now arrives already filled. Gates: sheet-title-model.test.js (11), sheet-title.spec.js (3, a
sideways sheet and the Page Name tab among them), the full local suite, `npm run check`.

## fix(landing): no hero caption sits under two seconds (2026-09-20)

Punch row **CAPTION-DWELL**, closed. A few captions in the hero films were on screen too briefly
to read, even in the scroller: "Open sheet…" (1.2 s) and the closing hand-off line (1 s) on all
three films, and four quick HVAC beats (the unit placed 0.8 s, the third and fourth diffuser
1.9 s and 0.9 s, the static-path row 1.75 s, the thermostat tick 1.1 s).

- **The opener is one line.** "Name the working sheet P-101 · Plumbing Plan, then open it." covers
  the naming and the sheet opening; the separate "Open sheet…" caption is gone.
- **The closing caption starts with the hand-off**, at the first move toward Copy to PipeTooling /
  Open in TakeoffTooling / Copy Schedule, not a second before the end. It reads for 3.7 s or more now
  and "Hide the marks…" keeps 2.4 s.
- **HVAC's quick beats hold.** Placing the unit rides the RTU-1 caption ("…then place it over the
  corridor."); the third and fourth diffuser, the static-path row and the thermostat tick each
  hold longer. The film is 128.6 s (was 124.9 s).

Shortest caption now: plumbing 2.25 s, electrical 2.38 s, HVAC 2.21 s. Plumbing and electrical
needed no render (a caption costs no frames): `--chapters-only` rewrote their chapters files
and the footage stands. HVAC was rendered, on Playwright's Chromium; two of three full renders
missed a room drag, which is written up with the workaround in LANDING-REFRESH.md's gotchas.
The landing's numbers follow from the chapters files. Gates: landing-trade.spec.js and seo.spec.js
(18 of 18, the HVAC chapters file against its mp4's length among them), landing-assets.test.js,
`npm run check`.

## chore(landing): the spotlight frames follow the films again (2026-09-20)

Punch row **SPOTLIGHT-SYNC**, closed. The electrical and HVAC films grew into a whole room and a
whole floor, and the twelve spotlight frames under them were still cut from their own small
takeoffs, so six captions quoted numbers the films no longer show ("174 lb", "600 of 2,000 CFM",
"6 rows", "2.3%").

- **The seeds are the films' layouts.** scripts/build-screenshots.js: `electricalBase` builds the
  three circuits off LP-1 (chained through `App.commitChainPoint`, each with a square home run
  flagged `homerun`, the panel a counter named LP-1); `hvacBase` seeds the six rooms, RTU-1 at
  3,000 CFM and 0.8 in. w.g., EF-1 and every device, and `hvacRun` traces the film's duct with
  real clicks (the main stepping down, five branches, the return main, the exhaust run). `PB()`
  quotes the films' plan coordinates as they stand.
- **Twelve frames re-cut** with `--set spotlight`; no film render. They read the films' numbers
  now: 13 runs and 202 ft of EMT, voltage drop 1.3% / 1.5% / 0.3% across circuits 7, 9 and 11,
  14 rows to TakeoffTooling; six rooms served, 2,400 of 3,000 CFM, 19 flex drops, 244 ft of
  straight duct at 1,082 lb. The trace frame shows the main leaving RTU-1 (880×660, so the unit
  and the hint card are both in frame).
- **Six captions in index.html** quote the new frames, and the trace frame's `width`/`height`
  follow its new pixels (landing-assets.test.js pins them).

Gotchas for the next re-cut are in journeys/plans/LANDING-REFRESH.md (SPOT-7): the legend over
the Break room, the Duct button's toggle, and why the trace frame shows one leg. Cut with the
system Chrome, since Playwright's browsers are not downloaded on this machine. Gates:
landing-trade.spec.js and seo.spec.js (18 of 18), landing-assets.test.js, `npm run check`.
## chore(punchlist): DEV-AUTH closed, the cloud specs run green (2026-09-20)

The test account signs in again: `config.local.js` carries new dev-auth credentials, and
`/app/?devAuth=1` on localhost lands signed in with a clean console. With that, the five
cloud-gated spec files ran against the cloud for the first time since the 2026-09-19 sitting:
turn-in-self-release, indexeddb-backup, load-project, load-project-delete and
load-project-empty-pdf, 10 of 10 green. That confirms **SPEC-TURNIN** (the `#preparePdfName`
fill) and **SPEC-DUPES** (`createNamedCloudProject` saves once), both landed unrun.

One fix on the way: turn-in-self-release.spec.js runs 29 to 30 s (a cloud upload, two turn-ins
and a checkout) against Playwright's default 30 s, so its first run here timed out at 30.1 s
with every step passing. It sets `test.setTimeout(120000)` now, like the other long cloud cases.

Seen once and not reproduced: in one of three parallel runs of the five files (4 workers, all
on the one test account) the flag-on Turn In never showed "Project turned in." inside the
spec's 15 s wait. Four serial runs and the other two parallel runs were green. Not diagnosed.

Run with the system Chrome (`channel: 'chrome'`), since Playwright's own browsers are not
downloaded on this machine. `config.local.js` is gitignored, so it lives in the checkout that
made it: a second worktree or the main checkout needs its own copy.

## feat(landing): the captions are a three-line scroller the page draws, in plain sentences (2026-09-20)

Will: the films' captions read too fast the way they were shown (one pill baked into the frame,
gone in a second or two), and they were estimator shorthand ("Cold in.", "Hot back.", "Rise.")
that a first-time visitor has to decode. Decided on a mock (`--no-captions` footage):

- **The scroller.** The bar under the film carries the captions as three rows: the beat on
  screen in the middle beside a gold caret, the one before it above and the one COMING below,
  both dimmed and a touch smaller; the list slides up a row at each beat and the caret nudges.
  A reader sees what is about to happen and has the whole beat, plus the row before it, to read
  it. Two lines a row on a phone. Reduced-motion readers, who keep the still, do not get it.
- **The films carry no baked caption now.** `build:hero-video` renders without the pill by
  default (`--baked-captions` restores it); every caption and its time still goes to
  `img/hero-<film>.chapters.json` as `beats`, which is what the scroller reads. So rewording a
  caption is the one-minute `--chapters-only` pass, not a render.
- **Plain sentences.** All fifty-odd captions rewritten to say what is happening and why:
  "Trace the cold water piping, from the meter out to the fixtures.", "The app adds the pipe
  hangers at the spacing the plumbing code requires.", "Chain from device to device. Each click
  adds the conduit and its 9.5 ft vertical drop.", "It checks the unit's fan can push air down
  the longest duct path." The one-second "30 sheets." and "30 sheets. Keep 3." merged into one
  sentence. "Nothing missed." became what the estimator DOES ("Hide the marks, then show them
  again, to check the sheet for anything missed."), which is also true where the old claim was
  not (the plumbing sheet's mop sink, prep sink, dishwasher, water heater and interceptor are
  still uncounted). The spec holds every caption to a sentence of at most 100 characters.
- **Chapters are marks, not caption text.** A film calls `R.chapter('Pipe')` where a chapter
  starts; the old table matched chapters to caption wording and would have broken on this
  rewrite. A film that does not mark exactly four fails the pass.

The three films re-rendered for this and for the sheet-naming beat below: plumbing 47.0 s,
electrical 79.1 s, HVAC 124.9 s.

## feat(report): the report names its project and its sheets (2026-09-20)

Will, reading the takeoff report the landing now shows: "Takeoff Report" over "Page 1:
sample-set.pdf, p24" looks unfinished, and it was the same title on every report from every
project. The title is the project's name now, "Main St Restaurant Takeoff Report" (plain
"Takeoff Report" when nobody named the project), over a date line. A sheet someone NAMED stands
as its own heading, "P-101 · Plumbing Plan"; only the intake's default label (the file name and
page number) keeps its "Page N:" prefix, since there it is the only thing saying where the sheet
sits in the set. `reportTitleFor` and `pageHeadingFor` are pure, in report.js, unit-tested. The
hero films name their working sheet on camera (Prepare PDF, the Page Name tab:
`nameWorkingSheet` in scripts/build-hero-video.js), so the report picture at the end of each
film reads properly and so does every place the app names a sheet ("P-101 · Plumbing Plan: 2
runs" in a line type's details). Punch row SHEET-TITLE: read the sheet number and title off the
title block's text layer, the way D24 reads room names, so nobody has to type it.

## feat(landing): the HVAC film takes off the whole floor (2026-09-20)

Will, on the three-room cut: incomplete, on all four counts offered (rooms left unserved, no
return or exhaust, no controls, an ending that flashed the result). Third cut, **121.9 s** (was
65.8), and the bar's question, "duct an office suite", is finally literal.

- **Every occupied room** is boxed and served: Open Office, Lobby, Office 101, Office 102,
  Conference, Break. The two offices get their numbers typed in the Room dialog, because the
  plan calls both "OFFICE" and the app would otherwise keep them as one room with two boxes.
- **One system, one main.** RTU-1 is 3,000 CFM with 0.8 in. w.g. of external static (the ESP
  arms the static-path check), its unit over the corridor's east end. One supply main starts ON
  the unit (the deck height writes its riser), runs the corridor west and turns into the Lobby,
  stepping 26x16, 22x16, 20x14, 16x14, 16x8, 12x8 past each takeoff: the app's ductulator sizes
  for the air left on each leg, typed in the S popover's Custom row. A branch taps off into
  each room; the last one traced is sized BY S, which by then reads exactly its own room's 600
  CFM. Sixteen 150 CFM diffusers, a foot off their duct, each on a flex leader.
  *Found while building it:* two trunks leaving one point do not work. A run that starts on
  another run is its branch, so two mains sharing the unit's point (and a return main ending
  there) are each other's children, the system has no root, and its designed air reads 0. The
  guard did not catch that (0 of 3,000 is "within capacity"), the audit line did.
- **The return:** two 24x24 return grilles in the corridor on a 24x14 return main to the unit's
  side, kept 17 pt off the supply main so it is not read as a branch of it.
- **Controls:** one thermostat, and the ending ticks Bid Check's "Controls / stat locations
  set", the one manual row the film has earned. Fire dampers, OA and curb power stay unticked
  and travel with the hand-off as open items, which is the honest state of this takeoff.
- **Exhaust:** EF-1, its own system (300 CFM), a 75 CFM grille in each restroom and the
  janitor's closet on a 12x6 exhaust run that starts on the fan.
- **The ending reads the result out:** the Duct Schedule by size and gauge, the fittings that
  counted themselves, the flex by the drop, the one bid weight (1,422 lb); then Bid Check row
  by row: 6 rooms served, RTU-1 2,400 of 3,000 and EF-1 225 of 300, and "Will it blow?": the
  static path, 0.21 in. of 0.80 in. over a 141 equivalent-foot critical path.

Marks draw at 44 rather than the hero 72 in this film (twenty-four devices bury the duct
otherwise). Counters named on the Create tab take their colour and M-sheet symbol off camera,
as the other films' recolours do; without it a named counter keeps the palette's default icon,
which was a water closet on an RTU. The landing speaks past 99 seconds in minutes ("Two minutes
and two seconds, from start to sent for pricing."), with the teens spelled too.

## feat(landing): the films end on what they made: the marked-up sheet and the takeoff report (2026-09-20)

Will: present the result of the work at the end, the takeoff sheet, tastefully; perhaps two
images to click. (In the app "Ledger" is the Notes ledger; the takeoff sheet is Show Report.)
When a film holds, the end card over the frame now carries two thumbnails above Play again and
the other two films: **The sheet, marked up** and **The takeoff report**. A click opens either in
the spotlight's lightbox, which zooms and pans; the arrows go between the two. Both pictures are
the film's OWN result, not a seeded look-alike: `captureResults` in scripts/build-hero-video.js
runs at the end of every film's script (on a render and on the one-minute `--chapters-only`
pass alike), turns the film's chrome, cursor and toasts off, frames the whole sheet and shoots
it (`img/hero-<film>-sheet.jpg`), then renders `buildReportHtml` for that sheet in its own page,
the way the app prints it, and shoots the whole report (`img/hero-<film>-report.jpg`: counts,
footage, hangers or derived wire, notes, and the Bid Check table). The chips swap the pair with
the film. On a phone the frame is too small to carry them, so the results and the buttons sit in
the flow between the film and the bar. The lightbox opens any `[data-lb-set]` now, and fits a
TALL image to its stage (it only bounded width, which the 4:3 spotlight frames never tested).
Pinned by landing-trade.spec.js (both files served, the lightbox opens on "The takeoff report",
2 / 2, Escape closes) and landing-assets.test.js (both files beside each film). Known rough
edge: the report titles its page "sample-set.pdf, p24"; naming the sheet P-101 is a Prepare PDF
step the films do not take.

## feat(landing): the electrical and HVAC films finish the room (2026-09-20)

Will: both bids should be more realistic. An audit of the two films against what an estimator
expects, then a rewrite of each film's middle ("complete the room": finish the bid on screen,
no warning left, about 65 to 75 s). Both scripts now END WITH A GUARD: the render reads the
app's own `getBidCheck()` and throws if any auto row warns, so a film cannot ship a warning
under a caption that says "computed".

**Electrical, third cut, 76.1 s (was 52.6).** The second cut wired 3 of 8 receptacles, left the
switch and four troffers on no circuit (Bid Check warned "10 devices on no circuit" at the
end), ran its home run as a diagonal through the janitor's wall, and never placed the panel.
Now every device in the open office is on a circuit. Devices are made on the Quick tab
(receptacle 18 in, switch 48 in, troffer, panelboard); the panel is placed at LP-1 and NAMED in
its details, which is what makes a counter the panel mark. Three circuits, each the same three
moves: a group with panel, number and load; T chains device to device, every click writing its
drop; P draws the home run square to the panel and Line Properties flags it the homerun.
Circuit 7 is the north wall's four receptacles at 6 A (4 x 180 VA), circuit 9 the south wall's
four at 6 A, circuit 11 the switch and the four troffers at 2 A (the chain keeps its anchor when
the device type changes mid-run). Three, because one cannot carry it: prototyped first against
the app, eight receptacles on one run is 145 ft at 12 A, 5.7% on #12, and the app's
voltage-drop row says so. On camera: fill 10%, voltage drop 1.4% / 1.6% / 0.3%, all devices
reached. The panel-schedule row stays neutral on purpose: it compares circuits on plan with the
panel's pole count, and one room cannot honestly match a whole panel. The bar's question reads
"wire an open office" (it was "an office suite"; the film wires one room).

**HVAC, second cut, 65.8 s (was 49.8).** The first cut boxed three rooms and served one (the
bid ended on "2 of 3 rooms under-served"), traced a 27 ft main that started at a wall with no
unit, and ran the trunk straight over its diffusers. Now RTU-1 is made as a system (2,000 CFM)
and its unit placed over the corridor's east end (a counter with no CFM in the group, named on
the Create tab: the Quick tab would prefix a size). Nine 150 CFM diffusers: four in the open
office (the "fourth turns it green" beat kept), three in the conference room, two in Office
101, each a foot off its duct so it hangs by a flex leader. The trunk starts ON the unit, so
the deck height writes its riser; S takes the ductulator's 20x14 for the system's 1,350 CFM,
and the Custom row steps it to 14x12 and 12x8 where the branches leave (the app's own sizes for
900 and 300 CFM: mid-trunk the suggestion still reads the whole system, because a branch only
takes its air once it is committed); it turns north into Office 101. Two branches start on the
trunk (the taps count themselves): Conference at 16x8 typed in the dialog, the Open Office
sized by S, which reads exactly that room's 600 CFM because it is the last air unserved. On
camera: 3 rooms served, RTU-1 1,350 of 2,000, 9 flex drops within 6 ft, 694 lb. "Fits the
roof" names the 12x8 because only duct inside a boxed room with a ceiling is judged, and the
corridor is not boxed.

Both films use the blank-sheet set. Their chapters files carry the new lengths, so the landing
reads "Seventy-six seconds" and "Sixty-six seconds" without a copy edit. The spotlight frames
keep their own smaller seeded takeoffs and the numbers their captions quote.

## fix(landing): the plumbing film counts the lavatories and the floor sinks (2026-09-20)

Punch row FILM-FIXTURES closed (Will, watching the film). Over the pull-back the plumbing film
says "Nothing missed.", and it had missed four fixtures the restaurant sheet draws: the
wall-hung lavatory in MEN 102 and in WOMEN 103, and the two floor sinks (in front of PREP, where
the prep sink drains, and by the clean table in DISH). `recordPlumbing` seeds two more counters,
Lavatory on key 5 and Floor Sink on key 6 (the sheet's own square symbol), and clicks the four on
camera after the 3-comp sinks: 21 marks, six counters. Re-rendered: 44.25 s (was 43.0). The
landing's numbers followed by themselves through `img/hero-plumbing.chapters.json` ("Forty-four
seconds, from start to sent for pricing.", Fixtures 8s, the "Plumbing, 44 s" pill), which is what
the chapters file was for. The spotlight's `plumbingBase` seeds the same two counters; five of
the six plumbing frames were re-cut (the riser frame is byte-identical) and the hand-off
caption's "5 counts" is the toast's "7 counts" now. landing-trade.spec.js's strip case reads its
seek points, its answer and its end clock from the chapters file instead of hardcoding 43
seconds, so the next re-render cannot break it. The fast `--chapters-only` pass settles longer
between frames (it flaked about one run in four at the hanger dialog). The thirty-sheet set is
realistic now too (Will): `buildSampleSet` takes the film's keep list and only those three
sheets carry the drawing; the other twenty-seven are blank drawing sheets (the banner, a border,
a title block), so Trim your set shows thirty different sheets with the trade's three standing
out instead of thirty copies of one plan. Same clicks, same 44.25 s. The electrical and HVAC
films pick this up at their next render. Not counted, and named
by the sheet's keynotes: the mop sink, the prep sink, the dishwasher, the water heater and the
grease interceptor.

## feat(landing): the hero chapters, a bar under the film (2026-09-19)

Punch row HERO-CHAPTERS closed. Under each hero film sits a two-line bar on the page's own
surface: a question in the site's serif ("How long does it take to count a restaurant?") with
the film's own clock counting beside it in real time, and four chapters as a rail, each its own
track filling in turn, each a button that seeks the film, each naming its length: Scale 7s,
Fixtures 7s, Pipe 23s, Pricing 6s (Devices and Wire on the electrical film, Rooms and Duct on
HVAC). Over the last two seconds the question resolves into the answer, "Forty-three seconds,
from start to sent for pricing.", and the clock turns green with "real time · no cuts". The
film no longer loops or hands over to the next trade: it plays once and holds on its finished
takeoff (the still beneath the video is the film's last frame, so the hold is a cross-fade to
it and never the encode's fade to black), with Play again and the other two films, lengths
included, over the held frame. The chips work as before. Reduced-motion readers keep the still
and get the four names as a static row. Decided on the real page with Will, which moved it off
the plan of record in five places (under the film rather than over it, two lines, Pricing for
Bid, the trade's own counting word, seconds per chapter); journeys/plans/LANDING-REFRESH.md
records each. "Pricing" is the honest word: the films end at the hand-off, counts sent on for
someone else to price. The times are the footage's, not copy: the film generator gains
`--chapters-only` and writes `img/hero-<film>.chapters.json` (it re-times a film in about a
minute without rendering), and the landing reads the answer's number, the chapter boundaries
and the pills' lengths from it, so a re-render cannot leave "fifty seconds" on a 52.6 s film.
No film was re-rendered for this. landing-trade.spec.js plays the films for real (seek, answer,
hold, Play again, Next takeoff, the bar's geometry, the seconds adding up, each file against
its mp4); landing-assets.test.js requires a well-formed chapters file beside each film.
Found on the way, punch row FILM-FIXTURES: the plumbing film misses two lavatories and two
floor sinks under a caption that says "Nothing missed."

## chore(punchlist): the five agent rows, worked in one sitting (2026-09-19)

**CONFIRM-ROUTE.** Delete zone and Delete room were the last two confirms with dialogs of their
own. Both are `App.confirmDialog` calls now: app.js's `openDeleteZoneForRect` builds the same
title, preview line and "Delete N marks" button and awaits the answer (it returns the promise;
`state.pendingDeleteZone`, the zone-modals.js handlers, the `App.performDeleteZone` publish and
two Esc-ladder rungs are gone), and features/room-sizer.js's Delete button asks with the room's
name and its box count, then deletes. `#deleteZoneModal` and `#roomDeleteConfirmModal` left the
shell (75 modals). Esc and Cancel keep the marks; one undo still brings a delete back. Specs
drive `#confirmOk` / `#confirmCancel` / `#confirmBody` (zone-modals, rect-drag, duct-b19b,
room-sizer); build-screenshots' `delete-area` shot clips `#confirmModal`.

**SPEC-TURNIN.** turn-in-self-release.spec.js filled `#preparePdfProjectName`, an id that never
existed; the field is `#preparePdfName`. Not run green here: the dev-auth test credentials on
this machine are rejected by Supabase (punch row DEV-AUTH), so the spec self-skips.

**SPEC-DUPES.** The cloud specs' setup saved twice: signed in, Prepare PDF's Save & open already
creates the cloud project, and the helper then ran Save Project half a second later. The save
engine picks insert or update on `state.currentProjectId`, which is null until the first insert
lands, so the second save could insert again: two rows per setup, the first under the PDF's
default name, identical on every run. `createNamedCloudProject` (cloud-test-helpers.js) names
the project in Prepare PDF, saves once, and waits on the project id and the green dot;
indexeddb-backup.spec.js uses it too. Found on the way: the helper still waited for
`#settingsAdvancedModal`, which the modal pass removed the same day, so on an empty test
account every cloud spec would have skipped with "Setup failed". It opens the Advanced
disclosure now. Same caveat as above: not run against the cloud here.

**TELEM-D7.** The day-7 `duct_run` read, recorded in journeys/plans/_INDEX-DUCT.md: 723 events
from 4 signed-in users since 2026-09-12, zero `duct_run`, zero `bend_fittings_toggle`, zero
client errors; prod's allowlist carries both events. Nothing to fix forward.

**FILM-HOMERUN.** Verified on the shipped film first: at 0:42 the caption read "The checks,
computed." over a voltage-drop row saying "Needs a circuit with a panel mark or a homerun".
The electrical film gains beat 8b: a right-click on the home run, Line Properties, the Homerun
toggle, Done (the recorder gains `rightClick()`), so the row computes on camera.
`img/hero-electrical.{mp4,png}` re-rendered.

## feat(brand): the C-reticle mark and a real tab favicon (2026-09-18)

The tab favicon was an inline data-URI yellow square with nothing on it, repeated in every
page head, and it didn't match the header logo or the home-screen icons (a yellow tile with a
thin-stroked takeoff reticle that smeared at 16px). The mark is now a C-reticle: the ring is
opened on the right so it reads as a C for CountTooling, with three ticks and a center dot,
strokes weighted for tab sizes. One source, [scripts/lib/brand-mark.js](scripts/lib/brand-mark.js),
feeds the header logo (index.html, 404.html, the guides/rules template in
[scripts/lib/site.js](scripts/lib/site.js)), the PWA + apple-touch icons, the share card
([scripts/build-og-image.js](scripts/build-og-image.js)), and the new favicon files:
`icons/favicon.svg` plus a root `favicon.ico` (16/32/48 PNG-in-ICO, written by
[scripts/build-pwa-icons.js](scripts/build-pwa-icons.js) with no new deps). Every head links
both (ICO first for Safari, SVG for the rest); sw.js precaches them; pwa.spec.js asserts the
links resolve. Regenerated: guides, rules, og-image.png, the SW stamp.

## feat(legend): the sheet legend, compact by default for electrical and HVAC (2026-09-19)

The on-plan legend can draw the way an E-sheet or M-sheet draws its own: a ruled block with
a title ("ELECTRICAL LEGEND · THIS SHEET", the custom sheet name when there is one), the
symbol in its own column, the description in caps, the column the trade reads (mount height
for devices from `mountHeightIn`, neck · CFM for air devices from `cfm` and duct-model's
neck table), the count on the right; a conduit row draws its line sample with the conductor
spec beneath and reads linear feet; a room row carries floor area in the column and volume
on the right; the footer names the panel (or the unit) with the device and LF totals.
Three styles, `legendSettings.style` (per project like the other legend knobs, a segment on
the Summary Legend dialog): `compact`, the standard for electrical and HVAC projects (one
title line, no column header, a spec line only where no column carries the fact, a footer
only when it names a panel or a unit); `full` (the column header, every spec line, the
totals footer); `tally`, the original icon · name · [count] list, still the default for
plumbing, whose icons are pictures rather than symbols. Resolution is the setting, else the
trade (`App.resolveLegendStyle`). Two things reach the tally too: the legend follows the
sheet size (canvas-draw `legendSheetFactor`: an ANSI B sheet draws at 1×, a D sheet at
about 2×, capped at 3×, so a plot reduced to B still reads; letter test pages and the
sample sheets are unchanged at 1×), and the PDF export path draws the block in ink with a
thin colour tab per row (`drawLegend(..., { ink: true })`), so it survives a monochrome
plot. The hit test and the resize grip are unchanged. canvas-draw.test.js pins the
resolution, the sheet factor, the compact and full texts and the byte-identical tally;
[legend-sheet.spec.js](legend-sheet.spec.js) drives the app.

## style(modals): the review's last fifteen asks (2026-09-19)

The Modal Review's per-dialog suggestions that the polish pass left short. Copy and counts:
Delete zone names the mark count in its title and button (`countCanvasMarks`, published on
`App`, is the one counter the confirms share), Delete room names the room and says its boxes
go while the marks inside stay, Clear page says how many marks it removes and puts the number
on the button, Load annotations says how many cloud projects match the PDF, Edit layer shows
a facts line (marks, sheet, layer). Controls: the zone dialogs' label position is a segment
that mirrors its select (`.select-segment[data-for]`, built by app.js from the options and
written back on click, so the features keep reading the select), Line Properties attaches
its ±1 / ±10 steppers to the drop field with Clear as a small link, New polyline shows the
chosen type's swatch above the override presets, the bid board's estimator filter has a
label, Load project's search sits under the title, the admin lists have empty states.
Project Settings: Advanced is a disclosure inside the footer (the same five buttons, the
same ids; `#settingsAdvancedModal` is gone, 77 modals), Edit session expired lost its Cancel
(the × is the way out). Two asks stayed deliberately: Room Size keeps its room list (six
specs and the HVAC tour drive `.room-picker-item`), and the activity overview already had a
stat-tile row.

## style(modals): the polish pass, seven primitives and fifty-two dialogs (2026-09-18)

The Modal Review (the old-versus-new page built off the Modal Gallery contact sheet) found
that most of the 78 dialogs shared seven problems, so this pass fixes the primitives in
styles.css once and then touches the dialogs the review marked Tune or Rework. The
primitives: (1) `input[type=range]` is the app's own slider, an accent track and thumb
with the fill driven by a `--fill` custom property that app.js syncs on `showModal` and on
input, and the value pinned to the label's right edge (`label.range-label` / `.range-val`);
(2) `input[type=color]` is a 38px swatch beside a hex read-out (`.color-field` /
`.color-hex`, synced the same way); (3) action buttons carry a ROLE class (`ghost`,
`primary`, `danger`, `danger-ghost`, `link`) and a middle button is ghost by default, so a
Delete on the left or a third button never falls through to a white default (Room Size,
Edit Room, Add Group, Unsaved Changes, Edit session expired, Project turned in, Prepare
PDF); (4) every dismissible dialog has a × (`data-modal-close`; app.js dismisses it by
dispatching Escape so the ladder's per-modal cleanup runs, then hides the overlay if no
rung took it) and a title-block + `.modal-card-sub` for the dialogs that carried a link in
the title row; (5) the confirms read as one template: a question title, a `.modal-lead`
consequence line, a verb on the danger button (Delete sheet, Clear page, Delete user with
`.choice-cards`), and the warnings that were accent-coloured body text are `.modal-callout`s;
(6) `.setting-row` / `.setting-label` for label-left control-right rows (the wrapping
"Show only counters used", "Snap counters to grid", "Verbose mode"), `.section-rule` for
the uppercase group headings, `.form-grid-2/3` and `.field-unit` (the unit inside the
field: the Duct Schedule knobs no longer truncate "0.08"), `.radio-seg` for the Straight /
Curved radios, and a styled `select` chevron; (7) `.empty-state` for the cloud lists and the
palette pickers. The reworks: Set Scale's 22 full-width preset rows are two chip grids under
Architectural / Engineering rules (features/scale.js); the Counter details modal folds the
icon grids and the air fields into `<details class="modal-section">` disclosures; Project
Settings keeps one primary (Save, in a footer `.actions`), moves Add pages / Download PDF
into a Sheets row and Close project into the footer links; Line Type Settings pairs its
sliders under Drops / Lengths rules; Edit session expired reads as two actions plus a quiet
discard link. Import canvas and Counters-from-schedule lost their redundant Cancel (the ×
stays); My Standards' primary moved from the header to the footer; Assign to group's
"+ Add group" is the last chip. Ids are unchanged throughout, so the specs and the tours
drive the same controls. Verified across all 78 in the Modal Gallery.

## feat(dev): the Modal Gallery, every modal on one page (2026-09-18)

A developer view for styling passes. `/app/?gallery=1` reparents every `.modal-overlay` in the
shell (78 on this date) into a grid, overriding only the overlay's fixed positioning and the card's
width under `body.modal-gallery`, so the markup, the handlers and styles.css are the app's own:
edit the stylesheet, Reload CSS, and all of them update together. Toasts and the fixed popovers
get sections of their own. Per tile: `app/index.html:<line>` and the owning feature file (found
by fetching the shell and the loaded feature files), Populate through the registered opener
(variants get a button each), Open live on the real backdrop with the app's Esc ladder closing
it. Load sample opens the sample plan through the intake and lays build-screenshots' takeoff plus a room and a group;
Mobile embeds the `&narrow=1` page in a 375px iframe because the media queries key off the
viewport. The file is injected by the boot only on the param, never a shell script tag, never
precached. Phase 2: `npm run build:modal-gallery` shoots one PNG per tile at both widths into a
contact sheet, with `--baseline <dir>` for a before/after. The spec doubles as the assertion
that every overlay in the shell renders with a real height.

## fix(edit): undo while editing a run no longer loses the run (2026-09-18)

Found by the BEND-OVERRIDE test round. A run in Edit Polyline is spliced out of its page into
`state.editingPolyline`, so every undo snapshot taken mid-edit (a vertex delete, a fitting
choice, and Done Editing's own) captured the page WITHOUT the run; an undo then dropped the run
outright and left the tool in edit mode with nothing to edit (Done Editing still showing).
Predates the menu (the old right-click delete took the same snapshot) but the menu made it easy
to reach. Now app.js's snapshot wrappers put the run home for the length of the copy, undo and
redo do the same for the snapshot they take for the opposite stack, and an undo or redo applied
mid-edit leaves edit mode cleanly (tool, Done Editing button, canvas cursor class, the vertex
menu). Done Editing homes the run as it was when editing BEGAN, so one undo after Done reverts the
whole edit session, drags included (drags take no snapshot of their own). Regression: the fifth
case in bend-fittings.spec.js, which also covers the menu's Delete vertex, a closed run, outside
click dismissal, screen-edge placement, the touch long-press, and a save/import round trip of the
override.

## feat(lines): the edit-mode vertex menu for fittings from bends (2026-09-18)

Punch row BEND-OVERRIDE, the follow-up to BEND-FITTINGS below. In Edit Polyline, a right-click on
a vertex of a run whose line type counts fittings from bends now opens a small menu instead of
deleting the vertex: the heading says what the angle reads ("Vertex 2 · reads as 90°", and the
override once one is set), then "No fitting here" (a jog drawn to route around text),
"Count as 45", "Count as 90", "Read from the angle" (only while an override is set), and
"Delete vertex" (the old action, kept reachable). An endpoint of an open run is never an elbow,
so it offers Delete vertex only. The choice writes `points[i].fitting` on the vertex, which the
model already honoured, so it rides save, load, export and the Artboard untouched; each edit is
one undo step. A run whose type has the option off keeps the old right-click-deletes behaviour
exactly. The bend chips now paint on the run being edited too (they were only on committed runs),
through a helper shared with the draw core, and an overridden "no fitting" vertex shows a grey
dashed "no" chip so the choice stays visible. The status bar's edit hint names the right-click.
New: `features/bend-override.js` (the menu, the tool-context-menu dismissal pattern),
`drawBendFittingChips` in canvas-draw.js; a fourth case in bend-fittings.spec.js. Tees and wyes
still wait for the water plan's attachment rung.

## feat(landing): SPOT-6, the spotlight lightbox (2026-09-18)

Robert's ask: a click on a spotlight frame should make it bigger, so a visitor can read the Bid
Check rows and the schedule and zoom in and out. Every frame is now a button that opens a
`<dialog>` lightbox with the frame at full size (the JPEGs are rendered at 2×, so they hold the
detail), its value title and description under it, and the trade's other five a key or a tap away
(arrows, ← →). Wheel, pinch, + / − and double-click zoom to 5×, drag pans; Escape, the Close
button or a click on the backdrop returns focus to the frame that opened it. No library; the
hero's inline-script idiom. `landing-trade.spec.js` opens a frame, walks to the next, zooms and
closes. Plan: journeys/plans/LANDING-REFRESH.md, SPOT-6.

## feat(lines): fittings from bends, a line type option that counts its own elbows (2026-09-18)

Punch row BEND-FITTINGS (Robert's ask; mockup https://claude.ai/artifact/6Gj27nuq1uYh9BZjeSPm82).
A line type's details gain "Fittings from bends": a toggle, off by default, and one row per bend
class naming the fitting it produces and how many (bend nearer 45°, bend nearer 90°, drop at an
end; defaults from the type's name, so "2in Cu" earns "2in Cu 45° elbow" and "2in Cu 90° elbow").
With it on, every run of the type derives its elbows from its own geometry: each interior vertex
of a polyline by its direction change (the duct tool's angle function, nearer of 45 and 90:
22.5° / 67.5°; a smaller wobble counts nothing) and each drop at a run's end as a 90 (the Chain
tool's device verticals included). The rows are child counts (per bend / per drop, tagged
derived) so they ride the Summary, Show Report, Copy Summary and Copy to PipeTooling exactly as
the hangers do, and never become marks; a small "45" / "90" chip at each bend shows what the
tally will say, live and in the exported markup. Bid Check gains "Fittings counted on every pipe
run" beside the hangers row: informational while the option is off everywhere, a warning once
some pipe types count and others do not. Telemetry: `bend_fittings_toggle` { on, lineType } on every toggle, allowlisted by
`supabase/migrations/20260918053207_log_user_event_bend_fittings.sql` (applied to prod through the
Supabase MCP 2026-09-18 from the deployed body; the drift test pins it). New: `fitting-model.js` (pure, node-tested),
`bend-fittings.spec.js`; the model honours a per-vertex `fitting` override whose edit-mode menu
is punch row BEND-OVERRIDE. Tees wait for the water plan's attachment rung.

## feat(landing): SPOT-5, tighter spotlight frames and value captions (2026-09-18)

Robert's review of the first spotlight cut: the eighteen frames were a fixed 1200×900 window with
the surface small in the middle, and the captions described rather than sold. The generator's
`frame` became a per-frame `crop` (a 4:3 window sized to the surface and aligned to an anchor
element, with an optional per-shot `css`, the Bid Check and Summary frames on a 420 px sidebar),
the riser camera tightened to the meter corner, the electrical handoff hides the sheet legend
behind the toasts. Each figure's caption is now a value title plus a one-line description that
quotes the numbers in the frame; the ledes say "six things the app does for…". Every `<img>`
carries its JPEG's real width/height and `landing-assets.test.js` pins that. Plan:
journeys/plans/LANDING-REFRESH.md, SPOT-5.

## feat(landing): SPOT-4, the trade spotlight under the hero (2026-09-18)

Punch row SPOTLIGHT closed. A section right after the hero, "Your trade, in the app", shows six
frames of the real app for the trade the chips have selected: three `.spotlight-set` blocks shown
through `html[data-hero-trade]` (the switch the film and the proof panel already follow), each
with a heading, a lede naming the sheet, and six lazy 4:3 JPEG frames with one-line captions; a
3 × 2 grid on desktop, a snap strip under 900 px; no new JavaScript, and a hidden set's frames
are never fetched. The eighteen frames come from `scripts/build-screenshots.js --set spotlight`
(SPOT-1 to SPOT-3). `landing-assets.test.js` joins `npm run check` as the drift guard;
`landing-trade.spec.js` pins the visible set, the lazy loading, the chip swap and `?trade=hvac`.
The three ⚑ decisions were built with their recommended defaults (six frames, plain headings,
quiet captions) and remain Robert's to change. Detail in LANDING-REFRESH.md.

## feat(landing): SPOT-3, the six plumbing spotlight frames (2026-09-18)

Punch row SPOTLIGHT, third rung. `scripts/build-screenshots.js` takes a per-shot `plan` (the
restaurant sheet for plumbing), `dropSizes` and `clipboard` flags; `plumbingBase` seeds what
"Kitchen, Tuesday" makes on camera (the four counters, `2in Cu cold` and `1-1/4in Cu hot` with
their rulebook hangers, the four traced runs, the 3 ft riser at the meter). Frames: the Quick tab,
the "From the rulebook" hanger offer, the riser, the scale check at 0.1%, Bid Check's hangers row,
the copy toast. All eighteen frames now exist; SPOT-4 ships the section.

## feat(landing): SPOT-2, the six electrical spotlight frames (2026-09-18)

Punch row SPOTLIGHT, second rung. `electricalBase` in `scripts/build-screenshots.js` seeds what
the "Circuit 7" film makes on camera and `--set spotlight` writes `img/spotlight/electrical-{1..6}-*.jpg`:
the Quick tab on the Electrical profile, the Chain panel over the chained run with its drops, the
conduit's raceway and conductors, the derived #12 THHN rows, Bid Check with conduit fill and
voltage drop computed (the home run is flagged as the homerun, which a circuit needs to know where
its panel is), and the TakeoffTooling hand-off toast. No landing change yet.

## feat(landing): SPOT-1, the spotlight screenshot set and the six HVAC frames (2026-09-18)

Punch row SPOTLIGHT, first rung. `scripts/build-screenshots.js` gains `--set spotlight`: a second
catalogue written to `img/spotlight/` as JPEG (quality 85) in a fixed 1200×900 window centred on the
surface, so a trade's six frames share one aspect on the page; `frameRegion` frames a sheet region
like the hero film's camera. The HVAC set is built: the Quick tab with a 150 CFM diffuser, Room Size
naming CONFERENCE 103 off the plan, the traced main with its chip and hint card, the S popover, the
Duct Schedule at 174 lb, Bid Check's HVAC rows. No landing change yet (SPOT-4 ships the section once
all three sets exist). Detail in LANDING-REFRESH.md.

## feat(landing): the landing for a shop owner: ?trade= link, a proof panel that follows the trade, the shop section (2026-09-18)

Five changes for one visit (Robert: an HVAC shop owner in Houston and Dallas landing on the page).
`/?trade=hvac` lands on the HVAC film, pinned (plumbing and electrical likewise; unknown values
fall back to plumbing, unpinned). The Bid Check proof panel follows the selected chip through
`html[data-hero-trade]` with three row sets; HVAC's are the rows the app computes (every room
served, systems within capacity, bid weight with its gauge citation). A new section before the
testimonials, "For the shop, not the seat": the All Bids board from the Overseer guide, read-only
enforced on the server, and four rules a shop runs on. The HVAC card names plan-and-spec and
design-build and says the gauge is a simplified SMACNA schedule cited by rule. "Austin, Texas" in
the footer. No HVAC testimonial invented. Pinned by `landing-trade.spec.js`. Detail in
LANDING-REFRESH.md.

## fix(landing): the trade chips sit directly above the film they select (2026-09-18)

Robert, from the live page: the chips read as a headline ornament above the h1 while the film they
control sat a screen below. They now sit under the CTAs and the phone line, directly above the hero
media (44 px above it, 16 px gap). Same buttons, same behaviour, same spec.

## fix(duct): the suggestion sentence is a card above the footer, not a label on the cursor (2026-09-18)

Punch row DUCT-HINT (Robert, from the HVAC hero film). The Duct tool's one-line suggestion
("600 CFM downstream · suggests 12"Ø or 16×8 @ 0.08″/100′. S accepts") was painted centred under
the cursor size chip; the offsets put its middle on the cursor's own row, so it ran both ways
across the cursor and along the line being traced, over the diffusers being aimed at, and at hero
scale it was 1.5× larger still. It now rides `#ductHintCard`, a toast-look card fixed above the
footer inside `.canvas-wrapper` (screen pixels, so the same size at any zoom; pointer-events off,
so never a click target; the leading CFM bold, the S a keycap), filled and toggled by
`syncDuctHintCard` from the overlay draw and hidden with the draft. Only the "24×12 ▾" chip stays
at the cursor as the tap target it already was. Pinned by a DUCT-HINT case in duct-suggest.spec.js.
The HVAC hero film is re-rendered; its two trace-beat captions ride the top of the canvas so the
card stays clear. `npm run build:sw` re-stamped the shell.

## feat(landing): the trade chips select the hero film; the three-trade take retires (2026-09-17)

Punch row HERO-EHVAC closed. The three chips above the headline are buttons now: the pressed
chip is the film selected, the lit one the film playing, a click swaps the film and its poster in
place (the `<source>`, the `poster`, the SEO still and its alt), and with no click the three
films play in turn (the plumbing film first; `ended` selects the next; a click pins a trade and it
loops). Reduced-motion readers keep the stills, which the chips still switch. Playback still
starts when the hero scrolls into view. `img/landing-hero.{mp4,png}` are deleted and the
generator loses `--film trades`, its seeds, its `record()` and `loadApp` (the act-time sync
`index.html` hardcoded is gone with them); `img.hero-shot` is plumbing's poster now. AGENTS.md,
DECOMPOSITION_MAP.md and the build-screenshots comment follow.

## feat(landing): the HVAC film, "Pounds, not feet", first cut (2026-09-17)

`npm run build:hero-video -- --film hvac` writes `img/hero-hvac.{mp4,png}` (49.8 s, 3.4 MB) from
the office sheet, on camera: the set lands and Prepare keeps three; the scale proved; `V` and three
Room Sizer drags, each dialog naming its room off the plan (ceiling, deck, type); a 150 CFM
diffuser made on the Quick tab, three leaving the open office short and the fourth turning its tag
green; the system RTU-1 at 2,000 CFM made under Groups; `U` and the main traced at 24×12 with `S`
stepping it to 16×8 and 12×8 on the rectangular suggestions; the Duct Schedule's bid weight; Bid
Check read honestly (two rooms still short; "Fits the roof" computes itself once the deck is
known); the pull-back; Copy Schedule with its toast pinned. Generator: `recordHvac`,
`seedOfficeHvac`, the room and main geometry. Not on the landing yet; the three films now exist,
so HERO-EHVAC is the chip switching and the retirement of the three-trade take.

## feat(landing): the electrical film, "Circuit 7", first cut (2026-09-17)

`npm run build:hero-video -- --film electrical` writes `img/hero-electrical.{mp4,png}` (49.9 s,
3.3 MB) from the office sheet A-101, everything on camera: the set lands and Prepare keeps three;
the scale proved on the 24'-0" bay; receptacles, the switch and the troffers made on the Quick
tab (Category / Variant, the mount height arriving with them) and counted; the conduit type made
with + Add and given its raceway (EMT, 3/4") and conductors (3 #12 THHN + 1 #12 G) in the details
dialog; the circuit group LP-1/7 made under Groups; `T` and the Chain panel, three clicks each
writing a 9.5 ft drop; `L` for the home run to LP-1; Bid Check's voltage-drop and fill rows and
the derived #12 THHN rows; the pull-back on the plan; Open in TakeoffTooling with its toast
pinned. Generator: `buildSampleSet` takes the source sheet and the unstamped sheet id;
`recordElectrical`, `seedOffice`, the A-101 geometry and cameras. Not on the landing yet.
Detail in LANDING-REFRESH.md; punch row HERO-EHVAC now reads HVAC + the chip switching.

## feat(landing): the plumbing film makes its line types on camera, third cut (2026-09-17)

Robert's ask: the film should show the estimator making the water lines, not find them made.
Nothing about the water is seeded now. "+ Add" under Line Types, the name typed in at twelve
characters a second (`2in Cu cold`, then `1-1/4in Cu hot`), the swatch, Create; a `P` keycap
arms Polyline with the new type, the sheet's own runs are traced, `Enter` commits each; the
row's pencil opens the details dialog where "From the rulebook" already names the hanger rule
from the type's name, and one tap on Add is the row nobody typed, twice, at two spacings.
43.0 s, 3.8 MB. Film-only chrome (no app change): the bid switcher hidden, a 300 px sidebar so
names do not wrap, the scale reference line off, and a pull-back camera that leaves a band
under the sheet for the caption and the Copied card. `Recorder.type` and `Recorder.keyAs`
added to the generator. Still not on the landing; HERO-EHVAC wires the chips. Detail in
LANDING-REFRESH.md.

## feat(landing): the plumbing film, second cut (2026-09-17)

Punch rows HERO-PIPES and HERO-TRIM, one render pass. The film now traces the restaurant
sheet's own domestic water, the cold service and trunk on `2in Cu` (blue) and the hot supply
leg and trunk with its recirc return on `1-1/4in HW Cu` (red), so the legend gains a second
row and the hangers row appears twice (120 in and 72 in, IPC 308.5). 29.5 s, 3.0 MB; the
Prepare beat, the scale dialog and the count were trimmed to pay for the hot beat. Two
first-cut bugs fixed in `scripts/build-hero-video.js`: `bigMarks()` set a `lineWidth` key the
canvas never reads (the stroke is `lineTypeSettings.lineSize`, now 7), so the runs had drawn
as 2 px hairlines; and the film's overlay hides `#toastRegion`, so the Copied confirmation had
never been in frame. The copy beat lets that one card back in at the canvas's bottom left,
parks its 1.5 s self-hide, and holds it 1.3 s before "Done.". Still not on the landing page;
HERO-EHVAC wires the trade chips to the films. Detail in LANDING-REFRESH.md.
## fix(sample-plan): the 67'-4" overall measures exact (2026-09-17)

The D26 re-walk found the design-build sample sheet's overall dimension drawn 810 plan px,
which is 67'-6" at 12 px/ft, because the first bay spanned 290 px where 24'-0" is 288; the
tour's Verify Scale on that string read "Within 0.3%". The left exterior wall `L` in
`candidateAPlan()` moved from 130 to 132, so the three bays are 288 / 220 / 300 px and the
overall 808 px = 67'-4". One constant; the grid, the right wall and every room to the right
are untouched, the scale bar follows `L`. `samples/sample-plan.pdf` regenerated. The seven
specs that read the sheet's geometry pass unchanged (20 tests); guide screenshots left as
they are, two pixels is below their resolution. Punch row SAMPLE-A stays open for the
trade-eye polish (corridor label, door swings, fixture counts).
## chore(punchlist): close four rows that were already done (2026-09-17)

A read of every open row against the ledgers found three that had shipped before the
list was seeded on 2026-09-15: **J6-G** (multiply zones multiply duct) and **J5-B** (Duct and
Polyline drafts are mutually exclusive) landed in D17 on 2026-09-13 (entries below; re-driven
live in the 2026-09-14 dossier re-walks), and **J19-RERANK** had nothing left to rank, the
duct dossier's 2026-09-14 verification reading "all fifteen rows are shipped" (1 to 3 by D17,
4 to 6 by D19; the one papercut that walk filed, the arm-time callout prefill, merged as
d4802f9 on 2026-09-14). **X6-SLOT** closed by filling the empty `[decision]` in
`_STAGE6.md` with the 2026-09-13 call and its 2026-09-14 amendment. Rows deleted per the
list's own rule; no app change.

## feat(landing): the three-trade landing page, direction A (2026-09-16)

**Addendum, the hero video (same day, same branch):** the hero screenshot became a 24 s
muted looping video of the real app doing a plumbing, an electrical and an HVAC takeoff
on the sample plan, one take, each trade on its own layer, captions in frame, the trade
chips syncing to the act. Generated, not screen-recorded: `npm run build:hero-video`
(`scripts/build-hero-video.js`) walks a frame-stepped timeline with a real mouse and a
drawn cursor, screenshots the app at 2x, and encodes `img/landing-hero.{mp4,png}`
with ffmpeg (about 1 MB of H.264; the PNG is the poster, the last frame). The
`<video>` fades in over the `img.hero-shot` still once playing, starts when it scrolls
into view, pauses when it leaves, and stays hidden under `prefers-reduced-motion`.
`build:screenshots` dropped its `landing-hero` shot. Detail in the plan file.

**Addendum, the plumbing film (2026-09-17):** the generator gained `--film plumbing`
(now the default), a 33 s per-trade film on the restaurant sheet: a thirty-sheet set
built with pdf-lib and trimmed in Prepare PDF, the scale proved in the check dialog, Quick
Count with the number row and drawn keycaps, the cold-water main traced, the riser and the
hangers row, an RFI flag, the pull-back with marks hidden and shown, Copy to PipeTooling.
Marks at counter size 72 with a 170 percent ring so they read at hero size. Written to
`img/hero-plumbing.{mp4,png}`; the landing still plays the three-trade take until the
electrical and HVAC films and the chip switching land. Plan file: "The per-trade films".

PUNCHLIST.md row LANDING-REFRESH, closed. The plan of record and the build notes are
[journeys/plans/LANDING-REFRESH.md](journeys/plans/LANDING-REFRESH.md); in one line: `index.html`
now leads with the three trade chips and "Plumbing, electrical, and HVAC takeoffs, right on the
plan.", adds a card per trade (four shipped claims each, a `?tour=` walkthrough link and the trade
guide), a "numbers you can defend" pair (the scale-check screenshot beside an illustrative Bid Check
panel with three cited rows and a rulebook link), rewrites the six feature cards, folds the
browser-not-desktop promises and the pricing hand-off into one band, tags the testimonials by trade,
and puts "What trades is it for?" first in the FAQ. Header nav gains Plumbing / Electrical / HVAC on
the landing only. Metas and both JSON-LD blocks say the three trades. Decisions taken at the review
("build it", 2026-09-16): the new headline, the Bid Check panel as drawn, direction A; plus two copy
tweaks recorded in the plan.

## chore(telemetry): R2, the log_user_event allowlist catch-up, applied (2026-09-16)

Found 2026-09-15 while running R1's spec: thirteen event types the client sends (`project_close`, `tour_step`, `trade_set`, `codes_set`, `ceiling_set`, `drop_set`, `bid_check_row_state`, `child_count_from_rule`, `rule_open`, `tag_suggestion_accepted`, `ghost_placed`, `ghost_stamped`, `restore_prompt_deferred`) are rejected by the deployed `public.log_user_event` with "invalid event type", so `user_activity` never saw a tour, a trade choice, a Bid Check tick or a Close project, and every signed-in Close logged a console 400. Two more, `client_error` and `client_unhandled_rejection` (app.js `reportClientError`'s server mirror), were in no migration either.

- **The migration** `supabase/migrations/20260916143700_log_user_event_allowlist_catchup.sql` re-creates the function from the chain-latest body (`20260913025935`, duct_run) with the fifteen added and the grant / revokes re-asserted. **Not applied**: Will's go, and the applier diffs the list against `pg_get_functiondef` on prod first (this session could not; no Supabase MCP, CLI unlinked).
- **The drift test** [log-user-event-allowlist.test.js](log-user-event-allowlist.test.js): every `logUserEvent('…')` / `reportClientError('…')` literal in the client must be in the newest allowlist migration; each re-creation in the chain must carry every earlier type (the _INDEX.md conflict-note-6 rule, now pinned); the one non-literal call is asserted to be the only one. Runs under `npm run test:unit`, so `npm run check` fails the moment a new event ships without its migration.
- Docs: SUPABASE_SETUP.md migration paragraph, ARCHITECTURE Files row, AGENTS test list, _TODO.md R2 status; punch row R2 closed.

---

## feat(bids): the header bid switcher (2026-09-16, PR #100)

PUNCHLIST.md row BID-SWITCH, closed: `claude/bid-switcher` landed as PR #100 (squash edcea00), live on counttooling.com the same hour (`CACHE_VERSION 2dd90a5d4738` verified). The plan of record and the full write-up are [journeys/plans/BID-SWITCHER.md](journeys/plans/BID-SWITCHER.md); in one line: the Export control stops impersonating Upload PDF when nothing is open, a header chip names the bid you are in and opens a menu of recent ones (`recent-bids.js`, per device), and clicking a recent opens it through the same save gate as Load Project. Known limit written down there: no chip between 769 and 1099 px.

## chore(repo): the branch sweep (2026-09-16)

PUNCHLIST.md row BRANCH-SWEEP, closed. Every merged `claude/*` topic branch is gone from origin and from this Mac, and the two worktrees that sat on merged branches are removed.

- **Remote:** `claude/boot-skew-recovery` (landed as 359fdb6 + a5f1f06), `claude/settings-modal-small-viewports` (landed as 883951a), and `claude/journey-batch-final` (the 2026-08-20 batch; every JOURNEY-MAP row it carried is marked merged 2026-08-30, so the handoff's "keep until reviewed" condition was met). `origin/claude/bid-switcher` (PR #100) is the only topic branch left on origin.
- **Local:** `claude/app-review-docs-7feac0` (PR #88), `claude/ecosystem-app-review-dfd122` (PRs #84, #87), `claude/nifty-curie-67f201` (PR #98) and `claude/punchlist` (merged 04e02dd) deleted; worktrees `musing-wu-4d8868` and `app-review-docs-4e5b52` removed, both clean.
- **Also found on the way:** the punch list merge (04e02dd) had been committed to local main and never pushed; pushed 2026-09-16.

## fix(save-engine): our own Turn In is not a force turn-in (2026-09-15)

Field report through Robert: wendi, "count tooling keeps kicking me to view only after
i check things out", with a screenshot of the force-turn-in notice ("An admin turned this
project in while you had it checked out. You're now viewing only."). Nobody had: the only
admin was idle, the project unshared, one live session. The Supabase edge logs showed her
own browser calling `check_in_project` through the Turn In path three seconds after each
`check_out_project`; reproduced on prod-identical code with the test account: a plain
click on `[Turn In]` logged `turn_in_ok` then `force_turn_in` twice and opened the notice
in the very tab that released the lock.

- **Root cause.** `doTurnIn` never clears `state.checkedOutBy`; the caller learns the
  release from `refreshProjectPermissions`, which ALSO runs from the realtime row UPDATE.
  Both refreshes saw "was the lock holder, now viewer, lock not stale", the exact shape the
  2026-09-01 classifier reserves for an external force ("only an admin can clear a live
  lock" — false: the holder can, and so can any session signed in as the same user, since
  the RPC is per user). Before the 2026-08-31 notice modal this misclassification was a
  redundant toast, so nobody noticed.
- **The self-release stamp.** `noteSelfRelease(atMs, projectId)` in the engine, stamped by
  `doTurnIn` on success (and on the already-released short-circuit) and by app.js's
  `checkInCurrentProjectIfHeld` (close / load another / sign-out) on `ok`. A demotion seen
  at `refreshProjectPermissions` while a Turn In is in progress or within
  `SELF_RELEASE_GRACE_MS` (15 s, constants.js) **of a release of that same project** is
  ours: `self_release_refresh` in the Save Status log, no notice, no toast, no flush over
  the released lock (`self_release_flush_skipped`). Outside the window the classifier is
  unchanged. The stamp records the project it released (defaulting to whatever is current
  at stamp time, which is the released one on every path) so the window cannot leak across
  projects: release A, check out B, and a genuine force on B inside the 15 s still raises
  the notice. Pinned by a node test that is red without the scope.
- **Copy.** Behind the same flag the notice stops asserting an admin: "This project was
  turned in while you had it checked out, by an admin or by another tab or device signed in
  as you." (features/turn-in.js swaps `#forceTurnInNoticeBody`; R1-FLIP moves it into the
  markup.)
- **Ships DORMANT (2026-09-15, Robert's call: a tester walks it on the real site before it
  goes live).** The classification and the copy run only when the device has opened
  `/app/?ff=self-release` once — the new **feature flags** seam in app.js
  (`featureFlagEnabled(name)`, localStorage `clickcount-ff-<name>`, `?ff=-<name>` forgets,
  a device preference that survives sign-out; the engine reads it through
  `ctx.isSelfReleaseStampEnabled()`). With the flag off, `refreshProjectPermissions`
  classifies byte-for-byte as before, pinned by a fifth node test. The tester's checklist
  is _TODO.md R1-TEST; making it live for everyone is R1-FLIP.
- **Why the banner mattered.** `[Check out to Edit]` becomes `[Turn In]` in the same spot
  the instant checkout succeeds, so a re-click releases the lock; that is the loop she was
  in. Left as is (a product call, see _TODO.md R1); the fix stops the false accusation and
  the double surfacing, not the re-click.

Tests: five save-engine.test.js cases (own doTurnIn → not a force; the app-side stamp; the
window closing → still a force; no flush over a self-released lock — all red on the old
engine — and flag OFF → the old classification, the dormant pin), and
turn-in-self-release.spec.js (cloud-gated, one project, both halves: flag off → the notice
still fires with the shipped copy; flag on → turned-in toast, no notice, `[Check out to
Edit]` works again; red on the old engine at the notice assertion). Verified pre-fix that the load-another-project path did NOT show
the notice (state resets before the UPDATE lands), so the spec pins the Turn In button.

Side findings recorded in _TODO.md, not fixed here: 13 client event types
(`project_close`, `tour_step`, `trade_set`, `bid_check_row_state`, …) are missing from
the deployed `log_user_event` allowlist and 400 on every call (needs a migration); the
2026-09-01 field report in admin-onboards-a-team.md was very likely the same estimator
and the same button.

---

## Project Settings: the layout pass, direction A (2026-09-15)

Reported with a screenshot of a real bid: the settings card had grown into a stack of
same-weight buttons, a bell floating alone in an empty row, a two-line title carrying the
project name, and two-sentence hints squeezed beside their controls until "Ceiling
height" read one word per line. Three directions were mocked (same-shape tidy, tabs,
collapsed summary rows); the tidy one shipped.

- **Header**: the title stays "Project Settings"; the project name is a subtitle line
  (`#settingsSubtitle`, ellipsised) under it.
- **Status strip**: `#settingsCheckoutSection` is one line, a dot (`#settingsCheckoutDot`,
  green yours / yellow someone else's / grey available), the checkout state in one short
  sentence (`Checked out by you · saved 9:46 PM`), and the Save Status bell at the right;
  hidden with no cloud project, so the bell never sits in an empty row.
- **Actions**: Save to Cloud is the one primary (centred, full width); Share, Turn in,
  Check out, Force turn-in, Add pages, Download PDF and Close sit in an auto-fit grid of
  same-weight secondaries (`.settings-action-grid`; hidden ones leave no hole).
- **Bid review** is a single line (`Bid review · not started` + the link-styled
  transition button). Pre-existing bug fixed on the way: `updateUI`'s `.supabase-only`
  reset resurrected the row signed-out (blank status, live button); it now stays hidden
  unless signed in with a cloud project.
- **This project** rows are a small grid: label + control on one line, a ONE-line hint on
  its own full-width line under them (`grid-template-areas: "text control" "hint hint"`;
  the long form rides the row's `title=`). Codes is three labelled selects
  (Plumbing / Electrical / HVAC, DM Mono) in one line; Ceiling height stacks like Codes
  because its control (ceiling, make-up + the § chip) is wider than the card allows
  beside a label. **Quick keys** joined the section as a row (`#settingsQuickKeysRow`:
  the first three bindings as `1 WC · 2 Lav · 3 FD · +4`, plus the Edit link that keeps
  the `#settingsQuickKeys` id).
- **Footer**: one line of links, `Load project…` (`#settingsLoadProject`) and
  `Manage projects` (admin) with a **Help ▸** disclosure (`#settingsHelpToggle` →
  `#settingsHelpLinks`: keyboard shortcuts, the three tours, the engineered sample
  plan; folded again every open) on the left, `Clear Page` and `Advanced ▸` on the
  right. Phones: stacked rows, one code select per line, 44px targets.

Specs: settings-modal.spec.js re-pinned (order, hint-under-control, three code cells on
one line, subtitle, Help toggle, review row hidden after updateUI); tutorial.spec.js and
advanced-sample-plan.spec.js open Help before their door. Guide: how-to-do-a-pdf-takeoff
names the Help row.

---

## fix(output): Everything copies every layer on every sheet (2026-09-14)

Reported through Will: "when I try to Copy to /Tooling it is not moving over all of my
counters or lines." D25 (2026-09-13) had made Everything copy what was on screen, each
page's active layer plus the peek, unless the estimator ticked the other layers in the
picker; a project with marks on a layer that was not showing lost them on the paste, and
the pasted header named only the layers that made it. Will's call: "everything be every
layer on every page."

- **Everything is every layer on every sheet again**, whatever is on screen: the option
  runs the merged-annotations getter, and on a layered project the paste header reads
  `Counts, <project> · every sheet · every layer` (single-layer projects keep the bare
  `every sheet`, so those pins hold). The menu's picker still renders for Everything, with
  every layer ticked and locked under an "Every layer" title, so the menu says what the copy
  holds and nothing narrows it.
- **This sheet keeps option D**: pre-checked to what is on screen, pickable rows, and the
  header names the layers. Its ticks now survive a hover across Everything.
- Same on all three copies: Copy to /Tooling, Open in TakeoffTooling, Copy Summary.

Spec: copy-layers.spec.js re-pinned (Everything copies 11 with the peek off, the This
sheet tick, the email line). Docs: reports-and-exports + canvas-layers guides, the
ARCHITECTURE output.js row, _STAGE6 X6.

---

## feat(samples): the advanced sample plan (2026-09-14)

Will: "use both, A as the simple plan and B as the advanced plan." Candidate B from the parked
`wip/sample-plan-candidate-b` ships as `samples/sample-plan-advanced.pdf` (a restaurant
plumbing sheet, Main St Restaurant P-101), built by `npm run build:sample-plan-advanced`. It
opens through the intake from the empty canvas ("or open the advanced sample plan") and from
Project Settings; the three tours keep today's simple plan untouched. Candidate A (the
re-numbered office TI) stays under review: adopting it re-derives every tour coordinate.

---

## feat(samples): candidate A promoted to the simple plan — the design-build sheet (2026-09-14)

Rung 1 of [journeys/plans/SAMPLE-PLANS.md](journeys/plans/SAMPLE-PLANS.md): the simple plan
teaches design-build, so `samples/sample-plan.pdf` is now candidate A (Suite 200 Office TI,
A-101) rendered on a true ANSI B sheet with the plan at 9 pt/ft (`PLAN_AT` in
`scripts/sample-plan-candidates.js`: a drawing point lands at 60 + 0.75·px, 70 + 0.75·py).

- **Inputs, no answers.** A room schedule (areas, ceiling heights, type / occupancy, deck
  12'-0"), panel LP-1 on the janitor room wall, notes naming RTU-1 (2,000 CFM), the water
  service and gas meter, and "MEP design-build by contractor". No piping, duct or circuits.
- **Drawing fixes from the review:** the entry door swings into the lobby; the drinking
  fountains sit in a recess on the corridor's south wall.
- **The three tours re-pinned** (features/tutorial.js): the 20'-0" proof is the left-edge
  dimension from grid A to the corridor; the plumbing tour counts Women 108 (three WCs in
  stalls on the south wall, three lavs on the north counter — Men 107 has two of each plus
  urinals); the HVAC room box and the electrical spots sit in Open Office 105; the RFI asks
  about the end stall's ADA clearance. `tutorial.spec.js` bounds and the PEX footage (28.00
  ft: two 3.17 ft lav runs × 3 floors + three 3 ft risers) follow; hangers stay 15.
- **Guide screenshots regenerated** (`scripts/build-screenshots.js` re-pinned to the new
  fixtures, rooms, waste line and schedule; the drawing extent is 830 × 660 pt).
- `scripts/build-sample-plan.js` is now a thin renderer of candidate A; the first synthetic
  office plan is gone.

---

## fix(settings): Project Settings reachable on small viewports; the project rows as one section (2026-09-14)

Reported from a phone-sized window: the settings sheet had grown (Trade, Codes, Jurisdiction,
Ceiling height + make-up, three tour links) past the viewport, and its top, Save Project to
Cloud, sat off-screen with no way to reach it: a flex-centred card taller than its container
overflows equally above and below, and the part above the viewport cannot be scrolled to.
(Re-applied from claude/settings-modal-small-viewports, 2026-09-08, onto today's block.)

- **Safe centring for every modal.** `.modal-card` carries `margin: auto` and `.modal-overlay`
  scrolls (`overflow-y: auto`, `overscroll-behavior: contain`), so a card taller than the
  viewport starts at the top and the overlay scrolls instead of centring it off-screen. Card
  max-height also uses `dvh` (with the `vh` fallback) so mobile browser chrome does not eat
  the bottom.
- **One "This project" section.** Trade, Codes, Jurisdiction, Ceiling height + make-up and
  Use groups move out of inline-styled `.form-group` rows into a labelled section between the
  cloud actions and the footer; the app-level links (quick keys, shortcuts, the three tours)
  and Advanced come last. Every id is unchanged.
- **Phone layout.** Rows marked `-stack` wrap their control under the label at ≤768px: the
  trade segment goes full width with 44px targets, the inputs and selects grow to 44px tall.
- `settings-modal.spec.js` (4): the card fits and scrolls at 375×812 and 820×560, the last row
  is reachable, the trade segment and ceiling input work at phone width, the overlay scrolls
  even with the card's max-height removed, and the row order holds.

---

## feat(duct): D17 — the J19 stumbles (2026-09-13)

The drift patrol's J19 walk (journeys/duct-takeoff.md) and the J5/J6 re-walks filed five
things a design-build estimator trips on; this unit closes them.

- **Groups were a hidden precondition.** The duct surfaces that said "edit in Groups" /
  "(Groups)" pointed at a section a project keeps off until Project Settings → Use groups.
  Now the phrase is the door: the create modal's equipment-first line and the Bid Check
  "Systems within capacity" hint render a **Turn on groups** link while the gate is off
  (`App.turnOnGroups` flips it, expands the section, re-renders), and the first committed duct
  run on a groups-off project turns them on with one quiet toast — *"Groups are on — assign this
  run to a system in Groups."* — once per project (it fires only while the gate is off). Non-duct
  projects: zero change.
- **Deck height before any run.** Its only writer was the Duct Schedule modal, reachable only
  after a run existed, so the RTU main never got its auto riser. The setting now sits on the New
  Duct Run dialog (beside pressure class) and the Room Size dialog of an HVAC-shaped project,
  all three routed through ONE writer (`App.setDuctDeckHeight`) that also applies the riser
  RETROACTIVELY: every committed run whose vertex 0 sits on its system's equipment marker gets
  its `{ vertexIdx: 0, auto: true }` entry added / updated / removed on clear, a manual vertex-0
  entry is never duplicated, one undo step, a toast with the run count.
- **Copy Summary and Copy to /Tooling carry the pounds.** Both texts end with a `--- Duct ---`
  block of the Copy Schedule rows (per-size `size | gauge | LF | lb/ft | lb`, straight total,
  fittings total or the factor line, Bid weight), tab-separated, only when the scope has duct
  (`App.buildDuctCopyRows`). The copied-detail mirror buckets the block as `duct` (never
  ea/ft/px) and reads "duct (1,804 lb bid weight)"; a duct-only project now exposes the copy
  buttons. Copy Schedule's own text is byte-identical.
- **Multiply zones multiply duct** (J6-G). A run follows the LINE rule (both end vertices inside
  one zone → ×N; straddling counts once, silently, like a line), a fitting follows the COUNTER
  rule (its anchor point), through pure duct-model helpers (`ductRepeatFactorForRun/ForPoint`,
  `ductRepeatStraightItems`, a `repeat` field the two fitting tallies honor). Sidebar, schedule,
  legend, report and every copy read the multiplied numbers; where placed and with-repeats
  differ the schedule heading, the copy text ("Placed (before multiply zones)"), the report row
  and the sidebar badge titles say both (the T2-11 honesty). The zone dialog's preview names
  duct runs ("…, 1 duct run") through `countItemsInRect.ductRunCount`.
- **Duct and Polyline drafts are mutually exclusive** (J5-B). Arming one settles the other by
  its OWN commit rules first — a draft with ≥2 vertices commits, fewer cancels
  (`App.settleDuctDraft` / `App.settlePolylineDraft`) — so two finish bars can never stack and
  the Esc ladder (order unchanged) always unwinds the one draft that exists.

Tests: duct-stumbles.spec.js (all five), duct-model.test.js (the multiply math),
annotation-model.test.js (`ductRunCount`), report.test.js (the duct bucket). Docs: the duct
guide (groups, deck height, copies, zones), reports-and-exports, scale-zones-and-multiply-zones,
FEATURE-CATALOG, ARCHITECTURE Files rows, AGENTS persisted-settings note.

---

## fix(tutorial): the tour shows where, Back stays, the lavs say why — and a Close project door (2026-09-10)

Estimator feedback on the plumbing walkthrough (Wendi, relayed 2026-09-10): "it should show
you where the buttons are, not just explain"; "why are we chaining the lavs?"; "it won't let
me stay Back"; "we're counting hangers now?"; and "there should be a Close project that's
easier to find — I just refresh after I turn things in."

- **The spotlight follows the reader into a dialog.** A step's `target` is now a LADDER,
  deepest control first, and the render loop no longer goes dark the moment a
  `.modal-overlay` opens — with a dialog up, only a target INSIDE it qualifies (the
  header and sidebar sit under the backdrop, so they are never lit). The trade step
  walks + Add → the Quick tab → the Electrical segment; the counter steps light Add
  Counter / Create Counter; the line-type steps the Quick or Create tab and its Add; the
  chain and drop steps their floating palettes (and the + New counter dialog); the
  hangers step the Child counts row and the rulebook's suggestion; the ceiling step the
  Project Settings field; the circuit step the group dialog; the proof step the Summary
  row. `#tourOverlay` already sat above modals (z 320 > 200) and never intercepts the
  pointer, so no new machinery.
- **Back holds.** The render loop auto-advanced 900 ms after a doing-step's check read
  true — and a step re-entered with Back is by definition already done, so Back never
  stayed for more than a second, on any completed step. `goTo` now marks a backward move
  (`heldByBack`); a held step never auto-advances, its status reads ✓ Done and Next lights
  up. A forward move clears the hold, so an already-satisfied step still skips ahead.
- **The lavs say why.** The 1in PEX step names what the type is for (the cold-water branch
  that feeds the lav battery); the chain step contrasts it with the hand-counted water
  closets — the three lavs sit on one branch that runs lav to lav, so every click places
  the fixture AND the pipe that feeds it; the hangers step opens with why hangers are
  counted at all (every foot hangs from a support the bid has to count — and the app can
  do it from the pipe).
- **Close project, findable.** One routine, `App.closeProject({ route })` (app.js, the
  former Project Settings handler), now behind four doors: Project Settings (unchanged),
  a **Close project** row at the foot of the header cloud menu (shown once a project is
  open; never for a view-link session — `loadedViaViewLink`, NOT `isViewer`, so a reader
  who was just turned in keeps the door), a **Close project** link on the "Project turned
  in." toast (`#turnedInToastModal`, a static interactive card like Set-Scale-first;
  `App.showTurnedInToast`, features/turn-in.js), and a third button on the admin
  force-turn-in notice. The confirm now fires only when there is something to lose —
  unsaved edits (`getAutoSaveDirty`) or a takeoff that lives on this device alone — so a
  turned-in project closes on the click. Telemetry: `project_close` carries the route.
- **The header [Close].** Left of the edit-status banner, shown by `updateUI` only while
  VIEWING a cloud project this session edited earlier (the in-memory `editedProjectIds`
  set, fed whenever the session holds a project as its editor; cleared by the sign-out wipe,
  kept across Close project). After a turn-in the banner reads "[Check out to Edit]" and
  the way out sits right beside it; never while editing, never for a view-link session,
  never for a project only ever viewed.
- While there: the header cloud menu opened full-width — the open handler cleared the
  inline `right` to '' so the class's `right: 0` stayed in force beside the fixed `left`,
  and the off-screen measure clamped `left` to the margin. It now sets `right: auto` and
  the menu hangs under its button at its own width.
- Specs: tutorial.spec.js pins the hold (Back on a satisfied step stays 1.5 s, Next lit)
  and the in-dialog spotlight (Create Counter lit with the counter dialog open, + Add
  again once it closes); close-project.spec.js pins the row's visibility rules, the
  local-only confirm, the view-link exclusion, and both turn-in doors closing the project.

---

## fix(restore): the "Project from Last Session" offer waits its turn (2026-09-10)

Two sightings of the T1-01 prompt fighting the user. A plumbing tour's chained runs
vanished about ten seconds in when the electrical session's backup "restored itself"; and
on a slow CI runner the prompt appeared mid-test (duct-balance.spec.js, the export → import
round trip) and intercepted the next click. Both are the async boot landing late: auth and
the IndexedDB reads take as long as they take, and by the time `init` reaches the
takeoff-backup step, a `?tour=` walkthrough or a working user can already have pages on
screen. There was never an auto-keep timer — what looked like one was boot's silent
palette/page **pre-apply** (`applyTakeoffBackupToState`) writing the backup's
`pageCanvases` onto pages that did not exist when the boot started.

- **Deferral.** `openLastSessionRestorePrompt` (features/restore-last-session.js) now
  checks what is in the way: a running tour (`App.isTutorialActive()`) or another
  `.modal-overlay.visible` (the `?signin=1` auth modal, Set Scale, a counter dialog). Behind
  either, the candidate is held in a private `deferredRestore` — not `pendingRestore`, so
  the T1-01 write hold is NOT engaged (the modal-blocks-editing premise does not hold for
  a deferred offer, and work in progress must keep backing up; the candidate is safe
  regardless, on the held key the engine never writes). `App.retryDeferredRestorePrompt()`
  re-evaluates on a macrotask when the tour stops (`stopTutorial`) or any modal hides
  (`hideModal`), with a 1 s safety poll for overlays closed without `hideModal`; the
  macrotask matters for Project Settings → "start the tour", which hides one surface and
  opens another in the same handler. A session reset drops a deferred offer like it drops
  a shown one — nothing consumed, it returns next boot. Esc-dismiss, Keep, Discard and the
  held-record lifecycle are unchanged.
- **Nothing restores without Keep.** Boot's pre-apply runs only into a QUIET session:
  skipped when pages are loaded, the project is dirty, or a tour is active. A busy session
  still gets the prompt (the old session may be worth rescuing); only Keep replaces the
  work on screen. A quiet boot keeps the silent palette pre-apply exactly as before.
- `App.bootSettled` flips in init's `finally` so a spec that reloads and then acts can
  settle the boot instead of racing it. duct-balance.spec.js does, and clears the offer
  if the 5 s backup interval happened to land a promptable backup before its reload.
- Telemetry: `restore_prompt_shown` moved into the feature (logged when the prompt is
  actually on screen) and `restore_prompt_deferred` carries the blocker (`tour` / `modal`).
- restore-last-session.spec.js pins the modal deferral (no write hold, surfaces when the
  last modal hides, reset drops it) and, through the REAL boot held at its
  storage-persist await, the tour case (offer waits, the tour's plan and marks survive,
  the prompt comes at tour end, Discard leaves the takeoff alone), the busy-user case
  (prompt comes, nothing pre-applied over the two loaded pages), and the quiet boot
  (palette pre-applied, prompt up — T1-01 as documented).

What building it changed: the brief said "auto-keep", and reading for the timer found none
— the fix moved from the prompt to the pre-apply. The brief's "never restore over a busy
session unless Keep" was read literally rather than as "never prompt a busy session": a
silently skipped offer would lose the old session to the newer backup on the next boot,
while a prompt costs one click.
---

## feat(rules): the rulebook at the agent door (2026-09-10)

A digital twin could not find the rulebook or send what it teaches: the twin-facing
docs never mentioned `/rules/`, and the import door stripped a child count down to
name / qty / per / whole feet — a rulebook hanger (`intervalIn: 32`, `ruleId`) arrived
as "1 per 10 ft" with no rule.

- `import-takeoff` accepts `intervalIn` (positive inches, ≤ 1200; wins over `ftInterval`)
  and `ruleId` (the rulebook id grammar; a 400 names the field and points at
  `counttooling.com/rules/rules.json`).
- TAKEOFF_IMPORT.md documents both fields and gains **The rulebook** — where the list is,
  its shape, and the four rules of use: derive from a rule not from memory, stamp `ruleId`,
  say when the edition is not covered, public knowledge only.
- PipeTooling's twin docs (the CountTooling bid guide served as `get_ct_guide`, the app
  directory, the estimator brief) point at the rulebook in the same words — a separate PR
  there.

---

## feat(rules): slice 4 — Codes & jurisdiction (2026-09-09)

A rule's value depends on which edition a jurisdiction adopts, so a project now says.
Project Settings gains **Codes** (plumbing IPC/UPC by edition, electrical NEC, HVAC
SMACNA) and **Jurisdiction** (free text — "Texas · Austin") under Trade.

- `state.codes` holds only what the project chose; `getProjectCodes()` layers the device
  default (the last bid's choices, remembered on every change like the trade) and the
  app's defaults (IPC 2021 · NEC 2023 · SMACNA 2020) under it. Rides every persistence
  site beside `ceilingHeightFt`: the save payloads, hydrate, the IndexedDB backup, canvas
  JSON export/import, copy / load / pdf-intake. An old save resolves to the defaults.
- The rule popover's **This project** line names the edition and jurisdiction and carries
  the two honest warnings: *not checked against IPC 2024* when the rule's editions do not
  include the project's, and *cited from the IPC — this project follows UPC 2021* when the
  project's code family differs from the citation. Amendments on file are scoped to the
  jurisdiction; none on file says so by name.
- Bid Check ends with *Rules resolve for IPC 2021 · Texas · Austin — Project Settings*.
- `CODE_EDITIONS` / `CODE_DEFAULTS` / `normalizeProjectCodes` live in constants.js;
  `codes.spec.js` pins the rows, the dirty flag, the device default, the popover lines,
  the footer, and the persistence shapes.

What the self-critique changed: the mock-up's picker listed every authority having
jurisdiction; that is a database nobody maintains, so jurisdiction is a free-text field
and "not on file" is stated rather than implied.

---

## feat(rules): slice 3 — hangers from the rulebook, inch intervals, plumbing Bid Check (2026-09-09)

The plumbing rules stop being prose. `support-model.js` carries hanger spacing as the app
applies it (IPC Table 308.5: PEX 32 in at 1 in and smaller, 48 in above; copper 6 ft to
1-1/4 in, 10 ft above; PVC / ABS / DWV 4 ft; cast iron 5 ft), and the four `plumb.hanger.*`
rules point at it — `status: applied`, 44 values now pinned by the drift check.

- **From the rulebook** in the Child counts editor: a line type whose name declares a
  supported material and size ("1in PEX", '3/4" Cu') is offered its hanger row — `Hanger ·
  1 per 32 in`, with what it matched (PEX · horizontal · 1 in) and the § chip. Add stamps the
  rule on the child count, so the Summary row, the editor row and every export carry it.
  A name with no size gets the tighter spacing; CPVC is not PVC; fix the name, not the rule.
- **Inch intervals.** A per-ft child count may carry `intervalIn`, which wins over the
  whole-foot `ftInterval` (the editor gained a ft / in unit select). 48 in reads "4 ft".
  The engine, the Summary label, the report, the PipeTooling text and the agent-door
  evaluator all honour it.
- **Plumbing Bid Check**: an auto row, **Hangers on every supported run**, warns while a
  PEX / copper / PVC / cast-iron type carries no hanger count (and cites the rule); four
  manual rows — fixture units against the drain, trap arms, waste slope, backflow and
  water-heater venting — join the trade-neutral three.
- The plumbing tour's hanger step now takes the rulebook's row (1 per 32 in, stamped) —
  the sample's two runs and riser make 15 hangers across the ×3 zone.

What the self-critique changed: the mock-up also offered a riser clamp; the app cannot
split a run into horizontal and vertical, so that row was dropped and the rule pages say
the count runs on the tally length, drops included — tighter than the vertical rule, never
looser.

---

## feat(rules): slice 2 — the § chip and popover in the app (2026-09-09)

The rulebook reaches the estimator where the number is. `features/rules.js` fetches
`/rules/rules.json` at boot (now precached, so it works in the basement) and any surface
that DERIVES a number from a rule shows a small chip: the citation for a code, standard
or recommendation (`§ NEC Chapter 9`, `§ IPC 308.5`), the word `convention` for a working
figure. Click → one popover: the values as the app applies them, the section, the editions
checked, what in the app uses it, amendments on file, and the rule page. Never the code's
text. Counts the estimator clicked never carry a chip.

- Chips on: the Bid Check auto rows (the model's rows now say `rule:` — conduit fill and
  the voltage-drop recommendation), the Chain palette foot when the counter has a mount
  height (mount heights + make-up), the Duct Schedule's Gauge and lb/ft headers and its
  Seam & waste line, and the make-up field in Project Settings.
- Escape closes the popover in a capture-phase listener, so the app's Esc ladder never
  sees the key — the tool and any open modal stay as they were.
- The Duct Schedule's own literal copy of the knob defaults now reads
  `App.DUCT_SETTINGS_DEFAULTS` — the third copy the drift check could not see.
- `rules-chip.spec.js` pins the chip, the popover, Escape, the static chip, the Chain
  palette, and the precache; the model test pins the `rule:` ids.

---

## feat(rules): the rulebook, slice 1 — rules as source, the site, and the drift check (2026-09-09)

The line the product draws is public knowledge versus company knowledge: NEC fill, the
voltage-drop recommendation, SMACNA-style gauge, hanger spacing are the drawing's side
and belong in the app; shop spacing and labor stay with pricing. Until now the public
half lived only as numbers in code. Slice 1 writes it down once and makes code answer to
it.

- **Rules are Markdown with structured front-matter** — `content/rules/<trade>/<slug>.md`:
  a stable dotted `id`, `kind` (code | standard | recommendation | convention — mount
  heights are conventions, and the page says so), `status` (applied | draft), `values[]`
  as `when` / `value` / `unit`, `source` (code, section, editions, public URL),
  `amendments`, `used_by`, then prose that says what the app does and does not do with it.
  Thirteen rules ship: conduit fill, the 3% voltage-drop recommendation, the K constant,
  device mount heights, make-up (electrical); the gauge schedule, sheet weight, the Duct
  Schedule factors, room airflow (HVAC); hanger spacing for PEX, copper, PVC and cast
  iron (plumbing, `draft` — not yet wired to child counts). Cited by section, never
  reprinted; the Chapter 9 area tables stay in code.
- **`npm run build:rules`** renders `/rules/` — a rule card per page (the values as the
  app applies them, source, editions checked, used-by chips, amendments on file), a
  searchable index with trade filters, and `rules/rules.json` for the app and any AI.
  The site chrome moved to `scripts/lib/site.js` so Guides and Rules share one header
  (both now link to each other; the landing nav too); `build:guides` keeps `sitemap.xml`
  and lists the rule pages.
- **The drift check.** A value row may point at code — `bid-check-model.js#fillLimitFor(3)`,
  `duct-model.js#DUCT_GAUGE_TABLE["1"][0].gauge` — and `build:rules --check`, now in
  `npm run check`, resolves it by walking the module's exports (no eval) and fails when
  code and rule disagree. 34 values are pinned. To make them reachable,
  `VD_LIMIT_PCT_DEFAULT` and `VD_K` joined the Bid Check model's exports and the Duct
  Schedule knob defaults moved into `duct-model.js` as `DUCT_SETTINGS_DEFAULTS` (app.js
  spreads them; two literal copies gone).
- `rules.test.js` pins the parser, the pointers, the pages, the JSON and the sitemap.

What the self-critique changed before it shipped: `kind` was added when writing the mount
heights made it plain they are not code; `status: draft` was added so the plumbing rules
could be published honestly before the app applies them; the index cites the section and
the condition but reprints no table.

---

## chore(guides): regenerate the screenshots on the ANSI B sample plan (2026-09-09)

The 44 guide images (`guides/img/*.png` + the landing hero) were still captured on the old
918 × 594 sample sheet. `scripts/build-screenshots.js` now places markup as fractions of
the DRAWING's extent (`PLAN_W × PLAN_H` = 918 × 594 pt, the plan group on the 1224 × 792
sheet) instead of the page, frames every shot on the drawing (`fitPlan`, so the images keep
their old framing rather than showing the whole sheet), and routes canvas clicks through
`planPoint`. Three shots improved on the way: the takeoff shots show the live legend the
alt text promises, the Multiply Zone dialog now comes from the real two-click path so its
"In this area" count is the app's own (8 counters in Women 106), and the annotate note sits
clear of the Open Office label. Still manual, still not in `npm run check`.

---

## fix(tutorial): the screenshot walk — panel, ⋯ menu, off-screen targets (2026-09-09)

A step-by-step screenshot pass over the plumbing tour at a 1440 × 900 desktop viewport
(same engine as electrical) turned up three things the state-level checks could not see.

- **The Chain palette stayed open** from the chain step to Finish, covering the Pages
  section and the first sidebar rows. A do-it-for-me chain now ends the run and exits the
  tool, as Enter then Esc would — both tours.
- **Multiply Zone and Note live behind ⋯ More tools on desktop**, so their steps had no
  visible target and the card sat centred over the plan — over Men 105, exactly where the
  ×3 zone had just been drawn. Both steps now fall back to spotlighting `#headerMoreBtn`,
  and the copy says where the tool is.
- **Sidebar targets can be scrolled out of view** (Summary, Export Options); the first
  time a step spotlights a target it is scrolled into view.
- Copy now names the real buttons: Create Counter, Add Line Type.
- The electrical tour's do-it-for-me receptacles now land inside Open Office 104 (the
  old spots assumed a 792 × 612 page and put two of them on the Men's room lavatories).

Estimators also reported the electrical tour's **Set the scale** step as confusing. Reproduced:
the sample PDF was 918 × 594 pt — not a standard sheet — so the dialog greeted the step with
the "compressed or re-boxed" warning and a picker defaulting to ANSI D; following the card and
clicking 1/8" applied a 0.375 correction (the 65' building measured 173 ft) and dropped the
estimator into verify mode the card never mentioned. Four changes:

- **The sample plan is a true ANSI B sheet** (`scripts/build-sample-plan.js`: 17 × 11 in =
  1224 × 792 pt, the plan group at 0.75 inside it so every fixture keeps its PDF-point
  coordinates). The title block's 1/8" is literally true; no warning, no correction.
- **Prove the scale gates.** The step passes only when the 20'-0" wall reads within 0.6 ft of
  20; a wrong reading shows in the status line ("Read 53'-4" — go Back and set the scale
  again") via the new optional `hint()` on a step. `state.lastMeasure` now carries `pts` +
  `scale` so the reading can be re-derived in feet.
- **The electrical tour gets the same proof step** right after Set Scale (14 steps now); both
  tours share `SCALE_STEP` / `PROVE_STEP`.
- **The scale step's copy says what the dialog shows** (the Architectural & Engineering tab,
  the 1/8" = 1' row), and its Do-it-for-me opens the real dialog and clicks that row, so the
  estimator sees it once; a direct write remains the fallback.

---

## feat(tutorial): the plumbing walkthrough — a second tour on the same engine (2026-09-09)

The electrical tour shipped first because that trade's features were the newest; the
plumbing tour covers the app's home trade. `features/tutorial.js` now holds ONE engine
and two step lists (`TOURS.electrical`, `TOURS.plumbing`); nothing in the overlay,
the check/advance loop or the do-it-for-me plumbing changed.

- **Fourteen plumbing steps**, each teaching one idea the electrical tour does not:
  open the sample plan → the 1/8" preset → **prove the scale** with Measure on the
  20'-0" dimension under Women 106 (the footer reads 20'-0") → a Water Closet counter
  with the plumbing set's Toilet symbol → count the three DRAWN water closets of Men
  105 → a "1in PEX" line type from the Quick tab → chain the three lavatories → a 3 ft
  riser with the Drop tool → a Hanger child count (1 per 4 ft) → a ×3 multiply zone
  around Men 105 → an "RFI:" note → the Summary proof modal → the PipeTooling hand-off
  → done. The refinement pass dropped a Groups step (the ×3 zone is the stronger
  story in that slot; groups get a sentence in the done step) and chose a water line
  over waste because the Quick tab's stock materials include PEX and not PVC — the
  two-click point would have been lost to a typed name.
- **Sample-plan geometry in PDF points.** The PDF is 918 × 594 (the SVG source at
  0.75), so the do-it-for-me marks land on the drawn fixtures: water closets at
  y ≈ 289, lavatories at y ≈ 424, Men 105 = (322, 266)–(465, 442).
- **The trade is stamped, not remembered.** A device whose last bid was electrical
  keeps that as its default trade; the plumbing welcome step sets the project to
  plumbing (`setProjectTrade`, `remember: false`) the moment the plan is open, so
  the Quick pickers speak plumbing without changing the device default.
- **Per-tour done keys.** `clickcount-tour-done` (electrical, unchanged) and
  `clickcount-tour-done-plumbing`: finishing one hides only its link in the
  empty-canvas hint (now "take the five-minute tour: plumbing · electrical"), and
  the whole offer goes when both are set. Project Settings has "plumbing tour" /
  "electrical tour"; `?tour=plumbing` / `?tour=electrical` open them on load and
  `?tour=1` still means electrical.
- One new publish-only registry entry: `App.commitMeasurePoint`, so the Measure
  step's "Do it for me" goes through the real two-point commit (toast + footer chip).
- `tutorial.spec.js` walks the plumbing path end to end and pins the entry points.

---

## fix(tutorial): the empty-canvas tour link survives a mixed shell (2026-09-08)

First report after the tutorial shipped: "take the five-minute tour" was not clickable. The
service worker serves `app/index.html` network-first and `styles.css` cache-first, so a
returning tab renders the new HTML (link present) against the previous version's stylesheet
(no `.canvas-empty-hint-tour a { pointer-events: auto }`) until the updated worker takes
control — and the hint container's `pointer-events: none` swallowed the click. Reproduced by
routing the pre-tutorial stylesheet under the live page: the click landed on `#canvasWrapper`.

- The `<a>` now carries `style="pointer-events:auto"` inline in the HTML, so the link is
  clickable whichever stylesheet the shell paired it with. The CSS rule stays for the
  z-index and colour.
- `tutorial.spec.js` gains a mixed-shell guard: the current stylesheet with that rule
  stripped, a real mouse click, the tour starts.
- The general one-load mismatch is already handled by the `controllerchange` reload in
  app.js when nothing would be lost; this case slipped through because a mid-propagation
  visit can abort the new worker's verified install and leave the old shell in charge.

---

## feat(tutorial): the interactive walkthrough — learn the app by doing an electrical takeoff on the sample plan (2026-09-08)

The stage after the six electrical slices. `features/tutorial.js` is a coach-marked tour over
the REAL app, not a slideshow: thirteen steps from opening the sample plan through setting the
scale, switching the trade, adding a receptacle with its mount height, counting three, making a
3/4" EMT type with conductors, setting the ceiling, chaining a run (the drops appear), tagging a
circuit, reading the Summary's wire rows, opening Bid Check, and the hand-off — ending with a
real takeoff on screen.

- Each doing-step spotlights the control (`#tourSpot`, a box-shadow cutout that never
  intercepts the pointer) and advances the moment `check()` sees the state change, whichever
  way the user made it; every doing-step also offers **Do it for me**, which goes through the
  same App.* entry points a click would. Reading steps advance on Next.
- Entry points: the empty-canvas hint ("new here? take the five-minute tour", hidden once
  `clickcount-tour-done` is set), Project Settings → tour, and `?tour=1`. It refuses to start
  over an open cloud project. Telemetry `tour_step`.
- No new dependencies; the card sits above modals and below toasts; leaving mid-way keeps the
  work done so far.

## feat(electrical): S6 — read the tags: the text layer picks the fixture type, the schedule builds the palette (2026-09-08)

Slice 6 of Electrical, First-Class — the last of the six moves. Lighting is counted by a
letter beside the symbol, and that letter is in the PDF's text layer with coordinates.

- **The text layer, in app space** (`features/tag-reader.js` `pageTextItems`): pdf.js
  `getTextContent` on the page's own proxy, each item's corners run through the page's
  scale-1 viewport into the annotation coordinate space (the same space `canvasToPdf`
  produces), cached per session. Regex over text, no model, offline. Honest about scans: no
  text layer, no suggestion, the click behaves exactly as before.
- **Tag-aware placement.** With the Counter tool on an electrical project the cursor reads
  the nearest tag — a chip says *Plan says B → Type B* and rings the letter it read; the
  click lands on the counter whose tag matches (`tag-model.js` `tagOfCounter`: an explicit
  `counter.tag`, else a name like "Type B" / "B — 2x2 troffer"), so one tool covers every
  fixture type instead of switching counters per click. No counter for the tag? Enter
  creates "Type X" (tagged, the letter icon) and makes it active.
- **Palette from the schedule.** `TOOL.SCHEDULE` (the Create tab's "Read a schedule from
  the sheet…" link; a rect tool like Room Sizer) — drag a box over the fixture schedule and
  the rows inside are proposed as counters, tag + description, existing tags unticked,
  one confirm. Counters are named by their tag ("EM — Emergency wall pack") so they read
  back as tags.
- The details modal gains a Fixture tag field; the agent door accepts `counters[].tag`;
  telemetry `tag_suggestion_accepted` (click / enter-create / schedule). The panel schedule
  gesture (poles from a box) is deliberately not built: panel schedules vary too much in
  layout for a regex to be honest about.

## feat(electrical): S5 — Bid Check: the app says what it knows and asks what it cannot (2026-09-08)

Slice 5 of Electrical, First-Class — the panel the duct plan specified, built electrical-first
(duct's rows drop into the same table later).

- **A Bid Check section in the sidebar** (`features/bid-check.js`), collapsed by default with the
  open-item count on its header. **Auto rows** are rule functions over the app's own tallies and
  show their work: conduit fill against Chapter 9 Table 1 ("1/2" EMT · 10 #12 THHN · 43.8% ⚠ →
  3/4" EMT 25% ✓"), voltage drop to the farthest device (2·K·I·L/CM with the circuit's smallest
  hot gauge, its load or the project default, the gauge that passes named), circuits on plan vs
  the panel schedule, and every device on a circuit and reached by a run. **Manual rows** are the
  judgment calls (scope vs drawings, addenda, scale verified; for electrical: fire alarm at rated
  corridors, lighting controls, equipment connections, temporary power, pull points), ticked per
  project. Every project sees the trade-neutral rows; electrical projects see the rest.
- **Pure rule table** `bid-check-model.js` (NEC tables + `conduitFill` / `voltageDrop` /
  `bidCheckAutoRows` / `bidCheckOpenCount`), node-tested against the report's appendix figures.
- **Persisted**: `state.bidCheck` (`manual` ticks + `loadAmps` / `volts` defaults, editable inline)
  rides every save/load/export/import path; telemetry `bid_check_row_state`.
- **Advisory at the gate**: after Copy to /Tooling, Open in TakeoffTooling and Export PDFs, an
  interactive toast names the open items with a Review link — never a block. The report gains a
  Bid Check section, the email a block, the payload `checks`. Agent door (v2): `bidCheck`.
- Circuit schedule rows now carry `hotGauges` (S4) so the voltage-drop row can pick the gauge.

## feat(electrical): S4 — circuits: a group with a panel tag, the homerun arrow, the circuit schedule (2026-09-08)

Slice 4 of Electrical, First-Class. A **group gains one optional tag** — panel and circuit
("LP-1 · 7", plus the load the voltage-drop check will assume) — the same single field the
duct plan adds for systems. With it:

- **Panels are counters.** A counter with `panelName` / `poles` is the panelboard on the
  plan; its marks are where the circuit's distance is measured from, and its pole count is
  what the **cross-check** compares circuits on plan against ("LP-1 · 31 on plan · 42
  scheduled ⚠") — under the Groups list, in the report, the email and the payload.
- **Homeruns.** A line type or a single run flagged `homerun` draws the arrowhead-to-panel
  at its end with the circuit tag beside it (canvas-draw.js `drawHomerunArrow`, once for the
  live overlay and every export) and reports apart from device-to-device runs.
- **The Circuit schedule** (`features/circuits.js` `getCircuitSchedule`, the pure graph in
  `circuit-model.js`): per panel, each circuit with its devices served, conduit / homerun /
  wire feet (wire from S3's `getConductorTotals`) and the **farthest device** along the runs
  — Dijkstra over the circuit's runs from the panel mark, else from the homerun's far end,
  devices off the runs counted apart. A new report section, an email block, and
  `circuits` + `panels` on the TakeoffTooling payload. Copy Summary is unchanged (its rows
  already carry the group prefix).
- **Chain inherits the circuit.** With no group active, a chain continues the group of the
  run it extends (`chainStart.group`), so a circuit is picked once, not per tap.
- Editors: the group modal's Circuit row (a datalist of known panels), Panel name + poles on
  a counter, Homerun toggles on a line type and in Line Properties — shown for electrical
  projects or items already carrying the fields. Agent door (v2, additive): `groups[].panel`
  / `circuit` / `loadAmps`, `counters[].panelName` / `poles`, `lineTypes[].homerun`, line
  `homerun`.

## feat(electrical): S3 — conductors on the run: wire by gauge, cable, tick marks (2026-09-08)

Slice 3 of Electrical, First-Class. A run stops being a plumbing line with an electrical
name: a line type carries a **raceway** (kind + size) and a **conductor list**, and every
surface that tallies lines now produces three kinds of row instead of one.

- **Model** (`conductor-model.js`, pure, node-tested): `parseConductorSpec` reads the trade's
  shorthand (`3 #12 THHN + 1 #12 G`) into `[{ n, gauge, insul, role }]`; `wireRowsFor` rolls
  hots + neutrals of a gauge into one row and keeps the ground its own ("#12 THHN green");
  `cableNameFor` names MC / AC / NM runs ("MC 12/2 w/G") — cable raceways emit ONE cable row
  and NO wire rows, because the conductors are inside; `tickLayout` orders the hash marks.
- **Engine** (`features/conductors.js`): `getConductorTotals` walks the runs once — wire =
  `split.feet × n` per gauge rolled up ACROSS line types per group; cable per MC type; a
  counter's `cablePerCount { ft, name }` adds count × ft (150 ft of Cat6 per data drop);
  px runs excluded and flagged, the T1-05 rule. A single run may carry its own `conductors`
  (one shared homerun, three circuits' worth) — `conductorsForLine` prefers it.
- **Surfaces**: the Summary section (⚡ derived rows), the sidebar Summary
  (`.summary-derived-item`), Copy Summary (`ft of #12 THHN` — importers already read `ft of`),
  the TakeoffTooling payload (`derived: 'wire' | 'cable'`, `type: 'wire'` so its book prices
  them and its explode never adds conductors twice), the email text, and `takeoff-eval`
  (`wire` / `cable` buckets in `tally`, rows + summary counts in `diffTakeoffs`).
- **On the sheet**: `drawConductorTicks` in the draw core — one 60°-slanted hash per
  conductor at the run's midpoint (polylines: the longest segment), the neutral half again
  as long, the ground dashed; per line type (`tickMarks` defaults on with conductors), drawn
  once so the live overlay and every export carry them. Pixel baselines untouched (the
  fixture has no conductors); `canvas-draw.test.js` counts the strokes.
- **Editors**: the details modal's Raceway & conductors block (kind / size, the shorthand
  field with a parsed hint and a refusal on junk, the ticks toggle) and Cable per count on
  counters — shown for electrical projects or any item already carrying the fields; Line
  Properties gains the per-run override with the inherited list as its placeholder.
- **Agent door (v2, additive)**: `lineTypes[].raceway` / `conductors` / `tickMarks`, line
  `conductors`, `counters[].cablePerCount`, all validated. Contract: TAKEOFF_IMPORT.md.
- Deliberately out (decision ⚑3 revisited): no waste factor here — CountTooling emits true
  conductor feet; waste is a pricing assumption and lives in TakeoffTooling's book.

## feat(electrical): S1 + S2 — the Trade switch, the electrical symbol set, mount heights and vertical by default (2026-09-08)

The first two slices of Electrical, First-Class (the design brief "Electrical, What
Changes"). One machine, one Trade switch: a plumbing user sees one new control; everything
electrical appears only when a project's trade is Electrical.

- **Trade switch (S1).** `#counterQuickCountTradeSegment` on the Quick tab and
  `#settingsTradeSegment` in Project Settings stamp `state.trade` (per project, explicit —
  decision ⚑2) via `setProjectTrade`; the Quick tab also remembers it as the device
  default (`plumbingModifiers.defaultTrade`). The Quick creator is ONE panel for every
  trade: the rows keep their storage keys and `TRADE_QUICK_PROFILES` (constants.js)
  relabels them — Electrical reads Category / Variant / Rating and composes "Duplex
  Receptacle 20A". Per-trade stores (`getTradeModifiers` / `saveTradeModifiers`) live
  under `plumbingModifiers.profiles[trade]`, seeded from `ELECTRICAL_DEFAULTS` /
  `HVAC_DEFAULTS`, so the cloud Artboard carries them with no migration. `trade` now also
  rides Export Canvas JSON, the IDB backup restore, the shared hydrate, copy-project and
  the pending-canvas intakes (it was missing from all five). Telemetry: `trade_set`.
- **Electrical symbol set (S1).** 41 drafting-convention symbols generated by
  `scripts/build-electrical-symbols.js` into `my-counters/electrical/` and folded into
  `icons-custom.js` by `build:icons`, which now reads subfolders as icon SETS (`set` on
  every entry; `<title>` display names; `<desc>terms:` search terms). The custom icon
  grids group by set with a heading per set, the project's trade first
  (`customIconCellsHtml(icons, selected, firstSet)`). Electrical variants pre-select
  their symbol (`tradeIconForType`, by name).
- **Mount height (S1).** `counter.mountHeightIn` (inches AFF; `parseMountHeightIn` /
  `formatMountHeightIn` in geometry.js accept 18, 44", 4'-0", 6 ft) on the Create tab,
  the counter details modal and the Quick tab (prefilled per variant from the profile's
  `mountByType`: 18 receptacle, 44 GFCI, 48 switch, 78 panel). Set-only like `cfm`; rides
  every payload wholesale; carried through My Standards adds.
- **Vertical by default (S2).** Project Settings gains Ceiling height + make-up
  (`state.ceilingHeightFt` / `state.makeUpFt`, all four builders + seven hydrates; telemetry
  `ceiling_set`). The Chain tool writes `defaultVerticalFeet(ceiling, mount, makeUp)`
  (line-metrics.js) as an ORDINARY drop at every tap — the arriving run's `endDrop`, the
  first device's as the first run's `startDrop` — so each device is counted exactly once at
  chain joints and totals / reports / exports need nothing new. A Room Sizer room at the
  point overrides the project ceiling (`App.roomHeightAtPoint`). The status bar coaches
  the next tap ("+9.5 ft drop at Duplex Receptacle"). Telemetry: `drop_set` route
  `chain-default`.
- **Agent door (v2, additive):** `counters[].mountHeightIn`, `ceilingHeightFt`, `makeUpFt`
  are stored (never used to derive drops — a twin sends them itself). Contract:
  [TAKEOFF_IMPORT.md](TAKEOFF_IMPORT.md).
- Specs: `trade-quick.spec.js`, `chain-vertical.spec.js`; unit tests for the three pure
  helpers. Deliberately not in this slice: assembly templates (they live in TakeoffTooling's
  explode kernel), conductors (S3), circuits (S4).

## feat(agent-door): takeoff.json v2 — groups, child counts, drops, zones, trade (2026-09-07)

The agent door (`import-takeoff`) spoke half the app's language: every mark landed with
`group: null`, and there was no way to express child-count rules, the verticals at line
ends, typical-floor multiply zones, detail scale zones, or which trade the takeoff was.
A twin could place a receptacle and trace a homerun but not say which circuit either
belonged to. Engineering item E3 of the Electrical Fleet plan.

- `takeoff.version: 2` adds `trade`, `groups[]`, mark/line `group`, palette `childCounts`,
  line `startDrop`/`endDrop` (feet → the Drop tool's own shape), page `multiplyZones` /
  `scaleZones` (stamped on every canvas of the page — the zone lookup is per canvas).
  v1 stays strict and refuses v2 fields by name. Response adds `group_count`,
  `zone_count`, `child_rules`, `trade`. Contract: [TAKEOFF_IMPORT.md](TAKEOFF_IMPORT.md).
- `state.trade` (`'plumbing' | 'electrical' | 'hvac' | null`) rides the three save-engine
  data builders, cloud load, canvas-JSON import and the Open in TakeoffTooling payload
  (`project.trade`) — the default-destination hint the hallway plan asked for.
- `takeoff-eval.js`: `tally` returns `groups` (per-group counts + feet) and `children`
  (rule totals: per count × marks, per run × runs, per ft × ceil(feet/interval) per scaled
  run — px runs excluded); drops ride the feet bucket; `diffTakeoffs` returns `children`
  and `groups` rows with the same verdicts. Tests in takeoff-eval.test.js.
- Roads not taken: applying multiply zones inside the eval (marks are scored as physically
  placed, the reviewer's view); inferring a trade from palette names (the door states it
  or leaves it null).

---

## feat(output): Open in TakeoffTooling — the electrical hand-off as facts, not a name convention (2026-09-07)

TakeoffTooling is where an electrical takeoff gets exploded into assemblies, labored from the
MC book and priced; until now it received CountTooling's counts as the /Tooling clipboard text
and inferred everything from the names (its importer predated the T1-05 units, the indented
child counts and the `[Group]` prefixes, and kept two rows in nine). The new sidebar action
opens TakeoffTooling with its structured `#import=` payload v2 instead.

- `report.js` `getTakeoffToolingPayload(options)`: the `collectSummaries` + child-count walk,
  emitted as `{ description, quantity, unit: ea|ft|px, pages, group, children }` items with the
  project name. Children nest under their own parent; a line type with both scaled and unscaled
  runs emits an `ft` row and a `px` row.
- `features/output.js` `doOpenTakeoffTooling` + the `#forTakeoffToolingDropdown` scope menu
  (this sheet / every sheet / everything), behind the same pre-copy scale gate as Copy to
  /Tooling; opens the tab inside the click and attaches the view link as `project.plansUrl`
  once it resolves. Shown with the /Tooling button; closes and is closed by the sibling menus.
- Contract fixture: `takeoff-handoff.fixture.txt` (the /Tooling text for a seeded project) is
  asserted here and in TakeoffTooling's import tests, so a third app can no longer fall behind
  the export silently.
- Docs: FEATURES, ARCHITECTURE (Output + search hints), the reports-and-exports guide.
- Roads not taken: sending the text and letting TakeoffTooling keep inferring (the failure
  mode this fixes); a shared vocabulary file (comes with the electrical Trade profile).

---

## feat(view-links): viewer grants — a sub opens plans from their PipeTooling portal with no email gate (2026-09-06)

View links open with no account, but the email gate refused anyone outside the company
domain — so a subcontractor's Gmail hit "use your work email". PipeTooling already knows
who the sub is (their portal link is the credential it trusts), so its sub-portal function
now mints a short-lived **viewer grant** and appends it to the plans link as `&g=`:
`base64url(claims).base64url(HMAC-SHA256)` over a secret both projects hold
(`PT_VIEW_GRANT_SECRET` here, `COUNTTOOLING_VIEW_GRANT_SECRET` there), claims
`{ t, name, email?, person?, via, iat, exp }`, bound to one token, good for a day.

- `supabase/functions/_shared/viewGrant.mjs` — the kernel (`mintViewGrant` /
  `verifyViewGrant` / `parseViewGrant`): plain ESM + Web Crypto, so the file Deno runs is
  the file Node tests (`view-grant.test.js`: round-trip, token binding, expiry, tamper,
  wrong secret, unknown source, malformed never throws).
- `get-view-project` — a request with `grant` is verified and skips the domain gate; the
  access-log row carries `viewer_name` + `source` (migration `20260906000000_view_link_access_log_viewer`,
  with a fallback to the old row shape if the function lands first). An invalid grant answers
  `403 grant_invalid`. Requests without a grant are byte-for-byte the old path.
- `features/view-only.js` — reads `g`, skips the email modal, sends the grant, and on
  `grant_invalid` drops to the gate with the server's message. Granted viewers are not
  remembered as an allowed email (the portal re-mints on every open).
- `features/share-links.js` — the access log reads "Behar Kraja · via PipeTooling portal".
- Docs: SUPABASE_SETUP (secret + migration), FEATURES, ARCHITECTURE. Spec:
  `view-only.spec.js` gains the grant boot and the fallback.
- Roads not taken: widening the domain allow-list (opens every link), a per-link
  "anyone with the link" switch (the bid's link also goes to GCs), registering sub emails
  (a bridge call per sub, and they still type), PipeTooling serving the PDF (loses the marks).

## feat(user-admin): per-row "Email sign-in link" — the locked-out rescue without a phone call (2026-08-31)

Manage Users rows gain a ✉ button (first in the icon group, before Set
password): it emails that user the same no-create one-time magic link the
sign-in modal's fallback sends, via the new shared `App.sendSignInMagicLink`
registered by features/auth-magic-link.js (same `shouldCreateUser: false` +
`/app/` redirect + `friendlyOtpError` wording). Toast feedback; the button
stays disabled through GoTrue's 60s per-email rate-limit window. Set
password stays for the hand-them-a-password cases. Mirrors PipeTooling's
office-side "Send email to sign in" (Active Accounts), so both apps now have
admin-initiated passwordless rescue. Guide: admin-handbook (Set-password
bullet rewritten — it's no longer "the" locked-out path). Spec:
auth-magic-link.spec.js gains 2 registry-driven tests for the shared sender.

---

## fix(render-worker): awaited destroy — re-adoption no longer falls the session back to main

Production telemetry (`user_activity.render_worker_fallback`, recorded since
2026-08-10) showed 25 events across 6 users, all `doc-load: PDFWorker.fromPort -
the worker is being destroyed…`. Root cause, deterministic on every
RE-adoption (project switch, re-upload, page append — any new pdf.js document
after the worker already held one): [render-worker.js](render-worker.js)'s
`load` handler called the previous document's `doc.destroy()` **without
awaiting it** and invoked `getDocument` on the next line. pdf.js caches one
`PDFWorker` per `GlobalWorkerOptions.workerPort` (`PDFWorker.fromPort`);
`loadingTask.destroy()` marks that cached worker `_pendingDestroy`
*synchronously* and clears it only after the async transport teardown — so the
immediate `getDocument` hit `fromPort` mid-destroy, threw, the load reported
`ok:false`, and [render-service.js](render-service.js) `failWorker`'d the whole
session into main-thread rasters (the perf layer silently lost until reload).

Fix (worker-side sequencing): `load`/`dispose` are now serialized through an
internal promise chain and every `destroy()` is awaited before the next
`getDocument` touches the shared port. This also fixes the latent
superseded-mid-load hazard where destroying a stale document tore down the
port-cached `PDFWorker` under the newer document's feet. A raster that dies
because its generation was superseded mid-flight now reports `cancelled`
instead of an error (an error result also session-failed the worker).
`docGen` is still stamped synchronously on message receipt so queued stale
loads skip themselves.

Regression: [render-worker.spec.js](render-worker.spec.js) "rapid double
project-load stays worker-rastered with zero fallbacks" — two back-to-back
re-uploads must re-adopt to `ready` each time (previously `failed` on the
first), then a forced cold raster proves worker mode with zero fallbacks.
Verified red on the old worker code, green on the fix.

## feat(drops): drop-size peek + "Drop sizes" toggle (view-mode readable drops)

Field request (wendi, viewing a shared plan): *"ability to see drop distances
in view mode that is not clunky / getting in the way."* Drops rendered only as
their endpoint glyph; the value lived in Line Properties, which viewers cannot
open. Two tiers of disclosure, zero pixels added at rest
([features/drop-peek.js](features/drop-peek.js)):

- **Peek** — with the Move tool, hover (or tap — the synthesized touch click
  rides the same handleCanvasClick path) a drop marker for a DOM chip naming
  the line type and the drop in its stored unit; click pins it; any
  pointerdown / wheel / keydown dismisses it, so a pan, zoom, page flip,
  rotate, or undo can never strand a stale chip. Hit-testing rides
  `collectDropNodes`, so a chain joint peeks its ONE carried value.
- **"Drop sizes" toggle** — `#dropSizesBtn` beside the Hide-marks eye (burger
  drawer row on mobile), painting a small white value chip beside every drop
  glyph via the new `env.showDropSizes` in canvas-draw.js's
  `drawAnnotationsCore` (placement: outward along the run, pushed past the
  glyph by the chip's own extent). Live overlay only — export/print envs never
  set the flag. Shown only when the project has drops. Persisted per device
  (`view:dropSizes:<token>` for view links, restored beside `view:hideMarks`;
  `clickcount-show-drop-sizes` otherwise) — a visual preference like
  hide-marks, deliberately not in project save/load.

canvas-draw gained `deps.formatDropLabel` (the recent-drops.js formatter).
Tests: the drop-size-label unit test in
[canvas-draw.test.js](canvas-draw.test.js) +
[drop-peek.spec.js](drop-peek.spec.js) (real-hover peek, pin, all three
dismissals, toggle gating/persistence/reload, armed-tool + hide-marks
silence).

---

## feat(export): Copy to /Tooling confirmation reports counts vs line feet

The "Copied to clipboard." confirmation after **Copy to /Tooling** now carries
a second line with the by-unit split of what was copied — "29 counts (1,122 ea)
· 6 line types (444.74 ft)", plus "· N unscaled runs (X px)" when an Export-
anyway copy included unscaled lines. It is the mirror of PipeTooling's import
toast (its `countRowUnit` kernel, v2.2113 there), so an estimator can reconcile
copy against import at a glance; counts and feet are never summed together.

- report.js: pure `summarizeToolingExport(text)` reads the export text back and
  buckets rows by the name prefix (`ft of` → ft, `px of` → px, everything else
  incl. indented child rows → ea; `[Group] ` prefix tolerated; view-link footer
  and blank lines skipped) + `formatToolingExportSummary(s)`; both on `window`
  and in the CommonJS test footer (3 node tests in report.test.js).
- features/output.js: `doCopyPipeTooling` fills `#pipeToolingCopiedDetail`
  (new `<p>` in the modal, hidden when empty) and holds the modal 2.6s instead
  of 1.5s when there is a split to read; the no-link toast paths append the
  split; the Copy Summary path clears the detail so a stale split never rides
  along. The export TEXT is unchanged — the importer contract is untouched.

## feat(ghost): the Ghost / Stamp tool — copy a typical as a reference overlay

New header tool (⋯ menu "Ghost / Stamp", hotkey G, TOOL.GHOST): rubber-band a
batch of placed counters + lines (same two-corner gesture and both-ends-inside
capture rule as Delete Area, via `collectItemsToDeleteInRect`) into a 35%%-alpha
reference copy that rides the cursor to placement, drags as a batch, and can be
STAMPED down as real counted marks — a 4-restroom floor is capture once, drop/
stamp four times. Ghosts are a DISTINCT annotation kind (`ann.ghosts[]`, src
annotation-shaped in absolute PDF-space) so no tally surface — footer, sidebar,
Summary, legend, report, Copy to /Tooling, Copy Summary, PDF exports — can read
one; `stampGhostIntoAnnotations` is the single door to counted marks (fresh
ids, undo snapshot; the stamp toast names the recovery: "Stamped in error?
Ctrl+Z undoes it."). Per-ghost right-click menu: Stamp / Show counts / Show
runs / Delete. Rides save/load + export/import + the IndexedDB backup through
the one `applyPageAnnotationsFromData` sanitizer; rotates with the page via the
existing per-kind walker; drawn on the live overlay only (never the export
path, like the grid), composited through a scratch buffer so the batch fades
evenly. Drag uses the note-pattern `justFinishedDragGhost` click swallow (the
browser's post-mouseup click must not arm a capture corner — pinned by a
real-pointer-events spec); the drop click carries the ghost by the final delta
so touch (no mousemove) works. Model half pure in annotation-model.js
(`captureGhostFromRect` / `ghostCounts` / `ghostBounds` / `translateGhost` /
`stampGhostIntoAnnotations` / `ghostIndexAtPoint`, unit-tested); gesture + menu
in features/ghost.js. Regression: [ghost.spec.js](ghost.spec.js) (6 tests).
## feat(drops): fast drop entry — fixed modal, recent sizes, repeat row, Drop tool

A drop (vertical rise/fall at a line end) used to cost ~6 actions through the
Line Properties round trip, once per end — and a chained branch has one end
per fixture. Shipped as three stacked steps (each stands alone):

**Step 0 — fix what a faster path would multiply.** The drop fields parsed
with `parseInt`, silently truncating a typed 10.5 to 10 while the field kept
showing 10.5; they now parse decimals and ft-in shorthand ("8'6", feet only —
in other units a plain "8" would misread as 8 ft) via `parseRealWorldLength`,
and every commit echoes the stored value back into the field. Close (and
Escape-close) snapshotted AFTER mutating, so the first Ctrl+Z was a no-op —
every path now funnels through one `commitDrop` that snapshots first. And a
plain open-then-Close marked the project dirty and burned an undo slot; now
only a real change does.

**Step 1 — recent sizes, surfaced twice + the repeat row.** New pure module
recent-drops.js (`nextRecentDrops`, `formatDropLabel`, max 5) behind the
device-local `state.recentDrops` store (localStorage `recentDrops`): one-click
Recent chips in Line Properties above each ± row, and a context-menu
**"Drop N ft here"** row (last-used size, applied to the clicked line's
nearest end — the right-click point rides `ctxTarget.pdf`). Every set reports
a `drop_set` event carrying `{value, unit, route}`, so which entry path
estimators actually use is finally measurable.

**Step 2 — the Drop tool** (`TOOL.DROP`, hotkey B, features/drop-mode.js).
Header button arms it; every line end on the page renders a labeled target
ring; one click per end writes the palette's size, the same size again clears
(click-to-toggle), each click one undo step. Writes go through the pure node
model in annotation-model.js (`collectDropNodes`/`applyDropToNode`):
coincident line ends — every chain joint — collapse to ONE node whose drop
lives on exactly one end, so shared points can never double-count vertical
footage (and re-stamping a point repairs a legacy duplicate). The `#dropPanel`
palette reuses the Chain-panel idiom (draggable via `dropPanelPos`, closable
without leaving the tool, Esc ladder: close panel → exit tool) and lists the
shared recents + a custom value/unit entry. Regressions:
[drop-mode.spec.js](drop-mode.spec.js) (3 tests) + node tests for the recents
core (constants.test.js) and node model (annotation-model.test.js).

## fix(settings): Project Settings composition quick wins (B18)

From the 2026-08-17 Project Settings composition audit (JOURNEY-MAP.md B18):
deleted the Advanced modal's "Export PDF" button — it invoked the identical
`App.downloadProjectPdf()` as the main modal's "Download PDF", one action under
two names in two menus; demoted "Export Canvas" from Advanced's yellow primary
(the loudest button in the modal was the marks-only-JSON backup — the
wrong-file-to-GC trap B4 documents); retired the triple-verb
"Name / Upload / Save Project to Cloud" label for "Save Project to Cloud"
(the save modal names and saves — it has no upload) across the settings menu,
sidebar/header buttons, the modal's own h2, and the turn-in toast ("Save
Changes" once cloud-saved is unchanged); renamed the settings-menu "macros"
link to "keyboard shortcuts" so the link matches the modal it opens (the
status-bar "macros"/"keys" dialect rename is queued with B4 — it drags the
keyboard guide's `[[macros]]` chip along).

## feat(chain): row glyphs open the item's settings

The leading glyph in a Chain palette row (counter icon / line swatch) now
SELECTS the row for chaining AND opens the item's details modal (decided
2026-08-15: one click does both) — the same `openCounterLineTypeDetailsModal`
the sidebar edit pens use, so rename/recolor/icon/child counts are reachable
without leaving Chain. Hover shows a gold ring + "Edit …" tooltip; edits
reflect live in the rows, footer, and header chip (updateUI → onChainToolSync);
tool stays CHAIN throughout. Deleting the selected item falls back to the
existing clear-active-id path. chain.spec.js grew the glyph test.

## feat(undo): remaining-count toast + one undo per press

Every successful undo (Ctrl+Z or the bottom-bar button — both funnel through
the one app.js `undo()` wrapper) toasts how many undos remain ("2 undos
left" / "1 undo left" / "0 undos left"; no denominator, 1s duration — decided
2026-08-15), so the 50-step ceiling is never a surprise. `undo-stack.js`'s
undo()/redo() now return true when a snapshot was applied and expose
`undoDepth()`/`redoDepth()` (unit-tested in annotation-model.test.js).
Holding Ctrl+Z no longer machine-guns through the stack: OS auto-repeat
keydowns (`e.repeat`) are ignored — exactly one undo/redo per physical press.
Regression: [undo-toast.spec.js](undo-toast.spec.js) (2 tests).

## feat(chain): draggable palette, closable without leaving the tool, header pair chip

Approved from mockup (2026-08-15). The Chain palette is now DRAGGABLE by its
title bar (pointer-based, viewport-clamped; position persists per device in
localStorage `chainPanelPos`, falling back to the CSS dock when the stored
spot no longer fits) and CLOSABLE without leaving the tool: the title bar ×,
or the ladders — Enter ends the run, then closes the palette; Esc ends the
run, then closes the palette, then exits to Move. While Chain is active with
the palette closed, the `#headerChainPair` chip (counter icon + line swatch,
rendered straight from the ACTIVE selections — no separate memory to drift)
sits right of the Chain button; clicking it reopens the palette, as does
T / the Chain button (which no longer reset the run when already in Chain).
Leaving the tool removes the chip and resets the collapse so every fresh
activation opens the picker. No auto-close on pair-pick (decided — mid-run
pair switching is a real workflow). chain.spec.js grew the ladder + drag +
chip coverage.

## fix(ux): click-through harvest — boot guard, chain + New, verify polish

Four items from the 2026-08-15 production click-through:
1. **Boot sanity guard** — an inline body-tail snippet in app/index.html (a
   deliberate exception to the no-inline rule, like the supabase-enabled
   stamp): if `window.App.state` is missing 1.5s after window load, app.js
   never ran (the field case: a transient CDN 503 on a FIRST visit, before
   the SW exists to backstop) — surface #globalReloadBanner with its own
   Reload wiring instead of a silently dead shell. [boot-guard.spec.js](boot-guard.spec.js).
2. **Chain panel "+ New" rows** — both columns end with a `+ New` action row
   driving the real sidebar create buttons; a fresh project no longer
   dead-ends at "create one in the sidebar" (tool stays CHAIN through the
   create, so the panel re-syncs with the new item selected).
3. **Verify hand-off toast duration** — the mode-teaching toast ("Scale set as
   if printed on … — click both ends…") now shows 8s; at the default it was
   gone before it registered.
4. **Sheet-size reverse lookup on a failed check** — when a corrected preset
   misreads ≥5%, `sheetMatchingCorrection` (geometry.js, node-tested) finds
   the sheet whose correction factor matches the measurement
   (cfNeeded = cfCur × reading/known) and #scaleCheckSheetHint names it —
   resolving the ARCH B/D aspect-twin ambiguity for the rest of the set.

## feat(takeoff): Child counts — derived quantities that ride a parent

Approved from mockup (2026-08-15). Palette items may carry
`childCounts: [{ name, qty, per, ftInterval }]` — words-only quantities
counted automatically with every placement of the parent: `per count`
(counters), `per run`, and `per N ft` (`ceil(rawFeet/N) × zone × qty` PER RUN
— each run rounds up its own supports; zoned feet divided back to raw first).
Never marks on the sheet — derived at tally time by
[features/child-counts.js](features/child-counts.js)'s `getChildCountTotals`
(the room-sizer registration recipe; report.js consumes via guarded App
lookup). Surfaces: Summary sidebar (separate indented rows per parent per
group), report Summary tables, email bullets, and Copy to PipeTooling —
indented rows where the same child name across parents merges into ONE row
under its first parent. Per-ft children on unscaled runs are excluded and
flagged (T1-05), never guessed. Editor: the "Child counts" section in the
Counter/Line Type details modal. The rule rides save/load, export/import,
and the Artboard for free (palettes serialize wholesale). Regression:
[child-counts.spec.js](child-counts.spec.js) (4 tests).

## feat(hotkeys): hold Cmd ~1.5s to peek every hotkey badge

New [features/hotkey-peek.js](features/hotkey-peek.js): holding Meta (Cmd;
Alt as the Windows/Linux alias) for 1.5s without another key reveals a small
gold `<kbd>` badge on every visible control that has a hotkey — an in-the-
moment complement to the Keyboard Map. Badges stamp lazily from
`App.HOTKEYS`, so new hotkeys can never be missing their badge. Release or
focus loss hides them (Cmd+Tab never sends the keyup — blur/visibilitychange
clean up); a second key during the hold cancels the peek (it's a combo).
Regression: [hotkey-peek.spec.js](hotkey-peek.spec.js).

## feat(header): the ⋯ More tools tuck is now unconditional on desktop

Follow-up feedback (2026-08-15) on the priority-reordered toolbar: even when
the window has room for the full row, the low-frequency tool group reads as
clutter. The ⋯ menu (features/header-more.js) now engages UNCONDITIONALLY at
desktop widths — the overflow measure is gone; `updateHeaderMore` simply sets
`body.header-more`, shows the ⋯ (unless every row is viewer-hidden), and runs
the compact-mode measure against the reduced row. Mobile (≤768px) untouched.
[header-more.spec.js](header-more.spec.js) + [header-overflow.spec.js](header-overflow.spec.js)
adapted (wide-width assertions now expect the tuck).

## feat(tools): Chain tool — one click per fixture, connecting runs ride along

Approved from mockup (2026-08-14). New header tool (`TOOL.CHAIN`, hotkey T,
button after Polyline): every canvas click drops a counter marker; from the
second click on, a quick line back to the previous counter rides along in the
SAME undo step — a run of 10 fixtures falls from ~28 clicks to 10. Zero
data-model changes: placements are ORDINARY counter markers + quick lines, so
save/load, reports, exports, zones, and groups work untouched. While active, a
floating two-column palette panel (`#chainPanel`, [features/chain.js](features/chain.js))
offers searchable Counter / Line-type columns; selection writes
`state.activeCounterType` / `state.activeLineTypeId` directly (NOT via the
`setActive*` setters, whose side effect is switching the tool). The anchor is
`state.chainStart` `{x, y, page}` — the page stamp invalidates it across page
switches. Esc ladder: first ends the run (tool stays), second exits to Move.
Scale-gated like Quick Line (button + page-switch gate). The rubber-band
preview honors the 45° snap; grid snap applies to un-anchored placements.
app.js integration: `TOOL.CHAIN` click branch → `App.commitChainPoint`,
`App.onChainToolSync` from `updateUI`, eight publish-only registry deps.
Regression: [chain.spec.js](chain.spec.js) (4 tests).

## feat(header): priority-reordered toolbar + "⋯ More tools" overflow

Field feedback (2026-08-14, approved from mockup): on desktop widths the
tools row overflowed into an invisible-scrollbar scroll, so tail tools
looked cut off — and the tail held Counter / Quick Line / Polyline, the
highest-frequency tools. Two changes ([features/header-more.js](features/header-more.js)):
(1) the toolbar is **priority-reordered** — Set Scale, Move, Counter, Quick
Line, Polyline, Snap-45, Measure, Highlight first, the low-frequency group
last; (2) when the header would overflow (>768px), that group (Polyline and Highlight — moved in on request 2026-08-14 —
Multiply Zone, Scale Zone, Room Sizer, Delete Area, Note, Legend, Grid)
tucks behind
`#headerMoreBtn`'s dropdown — rows show icon + NAME + hotkey, click through
to the real buttons, and forward right-clicks so tool settings still open.
The ⋯ takes the gold `.active` when the current tool lives in the menu
(Legend/Grid are overlay toggles: row-state only). The feature **owns the
one-pass resize pipeline** — measure clean → decide `header-more` → run the
compact-mode measure against the reduced row — because the two independent
measurers otherwise raced (the winning mode depended on the width the
window arrived from); `body.header-collapsed` stays the deeper fallback.
Regression: [header-more.spec.js](header-more.spec.js) + the adapted
[header-overflow.spec.js](header-overflow.spec.js).

## fix(footer): tool hints only ride a one-line status bar

Field feedback (2026-08-14): on desktop widths the status bar flex-wraps, and
a long project name + "Tap start point" shoved the keys/macros/Sign In
actions onto a second row. The tool hint is now measured in and dropped
whenever it would wrap the bar — hints only show when the bar stays on one
line. `updateStatus` runs per mousemove, so the wrap measurement's forced
layout read is cached by (composed text, bar width); coords/totals live in
separate spans and never invalidate the key. (Mobile ≤768px is unaffected —
that regime is nowrap + ellipsis.) Regression:
[footer-hint.spec.js](footer-hint.spec.js) (borderline case: wraps with the
hint, fits without — dropping it is what keeps one line).

## fix(sidebar): filter toasts drop the next-click hint line

Product call (2026-08-14): the "(click again: …)" third line came off every
filter toast — they now read "Filter:" / the landed state, nothing else. The
next state remains discoverable via the button tooltips and the cycle
itself. `showFilterToast` is two-line; the `.toast-hint-line` style is gone.

## feat(sidebar): right-aligned chevrons, funnel filter icon, Lines-toggle toast

Three sidebar refinements (field feedback 2026-08-14): (1) every section's
collapse chevron sits flush right — flexed titles push in-title icons to the
row end, and the Counters / Line Types / Groups chevrons moved after their
"+ Add" buttons so the chevron column aligns across all seven sections (the
Groups chevron, whose section toggles via the title, forwards its click);
(2) the Counters / Line Types usage-filter buttons swap the arrows-inward
glyph for a **funnel** icon (sheet-mode corner dot and project-mode
stacked-sheets glyph unchanged); (3) the two-state Lines "show only on this
sheet" toggle now narrates via the shared three-line toast
(`showFilterToast`, extracted as the core under `showFilterScopeToast`).
Regression: the chevron + Lines-toast tests in
[sidebar-usage-filter.spec.js](sidebar-usage-filter.spec.js).

## feat(sidebar): usage-filter polish harvested from the unlanded bb19fa attempt

A loose-branch audit (2026-08-13) found claude/app-review-docs-bb19fa — a
complete parallel implementation of the usage filter that lost the race to
land — with four design calls worth recovering: (1) the chosen scope now
**persists per device** (`counterSidebarFilterScope` /
`lineTypeSidebarFilterScope` in localStorage; written by the setters — the
one mutation path — read at boot, wiped on sign-out), so a big-palette user
who sets "this project" keeps it across sessions; (2) hint rows state the
REASON ("N not used on this sheet / in this project — show all") instead of
the mechanism; (3) estimator language — "sheet," not "page" — in toasts,
titles, and the settings segments; (4) sheet mode gets a **corner dot** on
the inline button so all three states are visually distinct (off = plain,
sheet = dot, project = stacked-sheets glyph). The zone-scale test scenarios
from the two abandoned worktrees were verified already covered by T1-05's
[line-metrics.test.js](line-metrics.test.js). Regression:
[sidebar-usage-filter.spec.js](sidebar-usage-filter.spec.js) (updated copy +
a new reload-persistence test).

## feat(sidebar): filter cycle clicks narrate their state via a three-line toast

Field feedback (2026-08-13): the inline usage-filter button next to the
Counters / Line Types search boxes cycles three states, but its meaning was
only discoverable via the title attribute. Each cycle click now fires a
three-line toast — "Filter:" / the state just landed on ("counters used on
this page" / "… used anywhere in this project" / "off — showing all
counters") / a dimmed next-click hint ("(click again: …)") — via
`showFilterScopeToast` (app.js), reusing `showToast`'s timer + modal.
`#airboardToastText` was already `pre-line`; the hint line is a
`.toast-hint-line` span (styles.css). Settings-modal segments stay silent
(they're self-labeling). Regression: the toast-narration test in
[sidebar-usage-filter.spec.js](sidebar-usage-filter.spec.js).

## fix(prepare-pdf): rotating a page no longer moves the controls

Field report (Wendi, 2026-08-13): in the Prepare PDF modal, the preview
wrap's height tracked the rendered canvas (min 200 / max 400), so each
portrait↔landscape rotate resized it and shoved the Prev/Next and
Delete/Rotate/Undo rows up and down under the pointer. The wrap is now a
FIXED height (`min(400px, 55vh)`) and the preview canvas contain-fits inside
it (max-width/max-height 100%, auto dims — letterboxed, never scrolled), so
every control stays put across the full rotation cycle. Regression: the
"rotating never moves the controls" test in
[prepare-pdf.spec.js](prepare-pdf.spec.js) (hover-transform-aware — the row's
deliberate `:hover translateY(-1px)` lift is parked off before measuring).

## chore(cloud): scheduled test-account purge — pg_cron + cleanup-test-accounts

The 2026-08-13 storage audit found 610 spec-run leftover projects (~590 MB of
PDFs) under the `test@` / `dev-agent@` accounts; after the one-time cleanup, a
standing guard keeps it from building up again. A daily pg_cron job
(`cleanup-test-accounts-daily`, migration
`20260813233000_cleanup_test_accounts_cron`) invokes the new
`cleanup-test-accounts` Edge Function via pg_net, purging test-account
projects older than 7 days — PDFs first, rows second, so files can never
orphan — plus an unreferenced-file sweep of the two test storage folders. The
request token lives in Vault (`cleanup_test_accounts_token`), not the repo;
unauthorized invocation is harmless by construction (hard-coded accounts +
age cutoff). Full notes: SUPABASE_SETUP.md "Scheduled test-account cleanup".

## fix(palette): same-id palette duplicates — one placed mark counted once per rename (the Wendi FD bug)

Field report 2026-08-13: one floor drain showed as 4 different counters, and
totals/exports counted it 4×. Root cause: Palette Insights' artboard merge
dedupes by NAME but appends with the project's real id — so each RENAME of a
counter ("FD" → "3IN FD" → "3IN FD1" → "3IN FD-1", same id all along)
re-added an artboard entry with that id. `counterMarkers` is keyed by id, so
every rename generation claimed the same placed marks; the corrupted artboard
then seeded every new project (14 duplicated ids on the affected artboard).

Three-part fix: (1) both Palette Insights add paths are id-aware — an
incoming row whose `item_id` already exists is treated as the rename it is
and updated in place, never appended; (2) a pure `dedupePaletteById`
sanitizer (annotation-model.js — first position, last fields) runs at the top
of `reconcileOrphanedCountersAndLineTypes` (every palette intake) and inside
`fetchUserAirboard`/`saveUserAirboard`, so existing corrupted projects and
artboard rows self-heal on open / next save; (3) one-time data repair of the
affected artboard + project rows. Regression: the rename-collision test in
[palette-insights.spec.js](palette-insights.spec.js) + the dedupe/reconcile
units in [annotation-model.test.js](annotation-model.test.js).

## feat(groups): per-project Groups gate — the section earns its sidebar slot

Most users never touch Groups, but every project carried the sidebar section.
Now the Groups UI (sidebar `#groupsSection` + the context-menu Assign-to-Group
entry) shows only when `state.groupsEnabled` is true OR the project already
contains groups. New projects start clean; existing organized projects
auto-show with no migration. Project Settings gains a "Use groups in this
project" toggle (`#settingsUseGroupsBtn`) — locked on while groups exist —
and creating the first group latches the flag true so deleting the last group
cannot hide the section mid-session. `groupsEnabled` rides all three
save-engine payloads, the canvas-JSON export, and is restored by
`hydrateStateFromProjectData`, `applyTakeoffBackupToState`, AND the
copy/load/import intake sites (the five-site duplication the
annotation-model.js comment warns about). Regression:
[groups-per-project.spec.js](groups-per-project.spec.js).

## feat(sidebar): three-scope usage filter — off / this page / this project

The sidebar "show only on current page" toggles grew a third scope. The inline
filter button next to the Counters / Line Types search boxes now cycles
Off → This page → This project (project scope swaps in a stacked-sheets glyph;
the title narrates each state), and the settings-modal toggles became
three-way segments (`#counterShowOnlySegment` / `#lineTypeShowOnlySegment`).
Scope lives in `counterSettings.sidebarFilterScope` /
`lineTypeSettings.sidebarFilterScope` (`'off' | 'page' | 'project'`); the
legacy `showOnly*OnCurrentPage` booleans are kept in sync (`true` only for
`'page'`) so the settings shape is unchanged. Usage checks and the sidebar
badges now count MERGED canvases (all layers — the T1-11 rule; previously
active-canvas-only, so a counter used only on a background layer looked unused
in the sidebar), the active counter/line type is exempt (a just-created type
stays visible before its first mark), and filtered lists append
"N hidden by filter — show all". Regression:
[sidebar-usage-filter.spec.js](sidebar-usage-filter.spec.js).

## fix(counter): Choose-tab count badges summed a dead pre-canvas-layers field (T1-11)

The Counter modal's Choose-tab per-counter badges always read 0: the reduce in
`populateCounterChooseList` (features/counter.js) still read `p.annotations`,
which the canvas-layers migration deletes on every load path. Now sums via
`App.getMergedAnnotationsForPage(p)` — all pages, all canvases (a raw placed-marks
count, like the sidebar; zone multiplication stays Summary-only). Regression:
counter.spec.js badge test seeds marks across two canvases and two pages.

## fix(save): signed-out restore prompt + backup-clobber guard (T1-01)

Journey audit J12/J4 (adversarially reproduced): signed out, closing and
reopening the app lost all work even though a complete on-device backup
(marks + PDF blob) sat in IndexedDB — the "Project from Last Session" offer
was gated inside the signed-in boot branch, and the unconditional 5s interval
overwrote the unrestored `'local'` record ~3.5–5.3s after boot (the silent
palette pre-apply makes the writer guard pass; the clobbering write's newer
`lastModifiedAt` defeats the stale-skip). The same race poisoned the
**signed-in** Keep (its re-read preferred the clobbered record by timestamp:
Keep after 9s restored the PDF with 0 marks), and re-uploading the same PDF
restored palette only (the boot-time `pageCanvases` writes target pages that
don't exist pre-PDF).

Mechanism — key the boot backup aside until Keep/Discard (NOT a pages-empty
write skip, which would drop pre-PDF palette backups): boot moves a promptable
`'local'` record to `TAKEOFF_BACKUP_HELD_ID` (`'local-held'`, same store)
before the pre-apply opens the dangerous window; the pure
`pickBootRestoreCandidate` (save-utils.js) picks between the two records; the
offer is hoisted out of the signed-in gate and carries the held record as
`heldBackup`, which the local Keep uses directly (no poisonable re-read); the
engine holds every backup write while `App.isRestorePromptPending()` (the
prompt is a modal — nothing new can be lost; `backup_clobber_averted` debug
counter in the Save Status log); local Keep lands `isViewer=false` (was
`true` — read-only + backups silenced, live-verified); the held record is
consumed on Keep/Discard and persists across reloads while ignored. Local
sessions restore fully offline (0.26s, zero network in the repro). J4's second
half: `handleFreshUpload` stamps the in-memory `state.localPdfHash` (rides
signed-out backups) and `maybeReapplyLocalBackupMarks` re-applies a
hash-verified same-PDF re-upload's marks (held key first, then `'local'`;
no hash → no apply). Telemetry: `restore_prompt_shown` / `restore_keep`
(migration `20260810120000_user_activity_restore_events.sql`; signed-in only —
`logUserEvent` early-returns without a session). Tests:
restore-last-session.spec.js (boot offer, clobber guard, keep-after-9s
regression, reload persistence, discard, post-Keep lifecycle),
pdf-upload.spec.js (same-/different-PDF re-upload), save-utils.test.js picker
table, constants.test.js key pin; save-engine-smoke.spec.js reads the held key.

## fix(ui): popovers can no longer open off-screen (shared viewport clamp)

Field report: right-clicking a line at the bottom of the screen opened the
canvas context menu half below the viewport — Delete unreachable.
`showContextMenu` placed the menu at the raw pointer coordinates, and most of
the other fixed popovers used hand-rolled partial clamps or hardcoded height
estimates (`menuHeight = 120`). One shared path now: the pure
`clampMenuPosition(left, top, w, h, vw, vh, pad=8)` in geometry.js (unit
tested, including the oversize pin-to-pad case) behind
`placeFixedMenu(el, left, top)` in app.js (published as `App.placeFixedMenu`;
callers show the menu parked at left:-9999px, then place the measured box).
Routed through it: `#contextMenu` (the reported bug — a bottom/right-edge
mark now pulls the menu up/left), the header `#exportDropdownMenu` +
`#showReportMenu`, features/output.js's three menus (Copy-to-/Tooling and
Copy Summary drop-ups + Download, now using measured heights/widths instead
of estimates), and the canvas layers + peek menus (features/canvas-layers.js,
replacing their inline clamps). tool-context-menu keeps its own
flip-then-clamp (already safe). New menu-clamp.spec.js drives a REAL
right-click on a line seeded at the canvas bottom of a short viewport and
asserts the menu's rect sits fully inside the viewport.

## feat(zones): scale-zone label settings (show / size / position, default top-left)

Field report (Grace): a scale zone's label — the fallback `0.23 ft/pt` when the
zone was calibrated by two points and has no preset `scale.label` — rendered
dead-center over the very fixtures the zone exists to count, with no way to
hide, shrink, or move it. Scale zones had **no** label controls: always shown,
always centered, size borrowed from `multiplyZoneSettings.labelSize`.

Now: `state.scaleZoneSettings` `{ showLabelOnZone, labelSize (8–24),
labelPosition }` mirrors the multiply-zone label settings, with the default
position **top-left** (not center) — the zone sits over a detail drawing, so
the resting label must not cover what's being counted. The multiply-zone
corner/center placement math was factored into a shared `zoneLabelLayout`
helper in canvas-draw.js used by both zone kinds (multiply's default stays
center; its pixels are unchanged). New `features/scale-zone-settings.js` +
`#scaleZoneSettingsModal`; the Scale Zone tool button moved out of
tool-context-menu's no-settings toast list and right-click now opens the modal.
The setting rides project save/load, canvas JSON export/import, the IndexedDB
takeoff backup, and the load/copy/intake appliers alongside
`multiplyZoneSettings`. Close re-renders via `renderAnnotations()`
(annotation-only — no PDF re-raster). Tests: four new canvas-draw node tests
(default top-left anchor, hide, size+position, multiply-center unchanged);
`scale-zone-settings.spec.js`; render-pixels seeds the old visual (center,
15px) explicitly so the committed darwin+linux baselines stay valid.

---

## feat(tools): Measure right-click → Set / edit scale

Measuring is where a wrong scale gets noticed, so Measure now carries the
same context action Move gained: `MOVE_ACTIONS` renamed to the shared
`SCALE_EDIT_ACTIONS`, `measureBtn`/`measureBtnSidebar` moved from
`NO_SETTINGS_TOOLS` into `TOOL_CONTEXT` (features/tool-context-menu.js) —
map-only, no new mechanism. The two spec tests that used Measure as the
no-settings example (toast fallback, viewer gate) now use Highlight; the
move routing test loops over both buttons. Docs: ARCHITECTURE rows,
FEATURES/FEATURE-CATALOG, the working-faster guide.

## feat(quick-keys): searchable slot selection

On a real palette (dozens of counters/line types), picking an item in each
Quick Keys slot's native `<select>` was a scroll hunt. `#quickKeysSearch` (a
`.sidebar-search-input` above `#quickKeysList` in app/index.html) now filters
all ten dropdowns live: `optionsHtml(selected, filter)` grew a lowercased
name-substring filter (features/quick-keys.js) that ALWAYS keeps a slot's
currently-bound item listed and selected even when it doesn't match — an
active filter can never blank out or silently rebind a slot. The input sits
outside the re-rendered list so typing keeps focus; it hides in the empty
state and resets on every modal open (a stale filter hiding the palette is
worse than retyping). Spec: quick-keys.spec.js test 8 (filtering, bound-item
survival, focus retention, binding through a filtered list, reset-on-reopen).
Docs: ARCHITECTURE quick-keys rows + the working-faster guide.

## feat(tools): Move right-click → Set / edit scale

Move was in the tool-context-menu's `NO_SETTINGS_TOOLS` toast list, and once a
page's scale was set the only way back to it was the header S tool — easy to
miss. Move now carries a real context action: `MOVE_ACTIONS` = "Set / edit
scale…" → `App.openScaleModal()` (features/scale.js's registered opener;
registry-mediated, read at call time), with an "Open a plan first." toast when
no pages are loaded. `moveBtn`/`moveBtnSidebar` moved from `NO_SETTINGS_TOOLS`
into `TOOL_CONTEXT` in features/tool-context-menu.js — a map-only change, no
new mechanism. Spec: tool-context-menu.spec.js map expectations updated + a
new test (menu label, routes to `#scaleModal`, active tool unchanged by the
right-click). Docs: ARCHITECTURE rows, FEATURES/FEATURE-CATALOG, the
working-faster-with-the-keyboard guide.

## feat(export): pre-export scale check for Copy to /Tooling

Copying a takeoff to PipeTooling with unscaled lines silently exported pixel
lengths ("px of Copper 120") into the bid. Now every `.pipe-tooling-option`
routes through `runToolingExport` (features/output.js):
`collectUnscaledLinePages` walks exactly the pages/annotations the chosen mode
will export and flags pages where a summarized line (known `lineTypeId` — the
`getPipeToolingHasData` rule) has no effective scale — the same
`getEffectiveScaleForLine(...).pixelsPerUnit` test the length math uses for
its px fallback, so scale-zone-scaled lines on unscaled pages pass. **Pages
without line marks never flag** (counter-only pages export untouched). On a
hit, `#toolingScaleCheckModal` lists the flagged page labels with three
actions: Cancel, Export anyway (the button click is the clipboard user
gesture, so the write stays permitted), and Set scale (jumps to the first
flagged page via `fitZoom` and opens the Set Scale modal). The pending export
stash is dropped on ANY hide path via the `App.onToolingScaleCheckHidden`
callback (hideModal special-case + the global Escape branch). New `.secondary`
modal-action button style. Also hardened `getMergedAnnotationsForPage`'s new
`onlyIds` param to be **array-gated**: report.js/export paths pass the
function around as a generic `(page, pageIdx)` getter, so a numeric second
argument must keep meaning "merge everything" (was a latent TypeError on the
All Canvases copy of a 2+-page project; unit-pinned in
annotation-model.test.js). Spec: output.spec.js second test (flag / cancel /
export-anyway px copy / set-scale jump / counter-only pass / zone pass).

## feat(canvas): selective show-canvases peek (right-click chooser)

The show-all-canvases peek can now show a chosen subset of layers instead of
all of them. Left-click on `#showAllCanvasesBtn` keeps its toggle behavior;
**right-click** opens `#canvasPeekMenu` (features/canvas-layers.js) — a
checklist over the page's layers where the active layer is pinned on, other
layers check on/off, and "All canvases" restores the full merge. Selection
lives in the new in-memory `state.peekCanvasIdsByPage` (pageIdx → id array;
empty array = active only, absent = all — unchecking a layer from "all" mode
materializes the rest). `getMergedAnnotationsForPage(page, onlyIds)` grew the
optional filter (annotation-model.js; active canvas always included, so the
no-arg report.js/export paths are untouched). renderCanvasSwitcher prunes ids
whose layer was deleted, dots the button (`.partial`) and titles it "N of M";
flag + selection still auto-clear below two layers. Same contract as the peek
itself: purely visual, viewer-allowed, no dirty, no persistence. Dismissal
follows the tool-context-menu recipe (listeners only while open;
capture-phase Escape swallow). Tests: annotation-model.test.js filter cases +
two new show-all-canvases.spec.js scenarios (subset render via pixel
read-back, prune-on-delete). Docs: AGENTS.md in-memory list, ARCHITECTURE.md
catalog + canvas-layers row, FEATURES/FEATURE-CATALOG, guides/canvas-layers.

## feat(tools): right-click any tool button for its settings

Right-click (desktop/tablet) on a header or sidebar tool button now opens a
small context menu with that tool's actions — the discoverable, uniform
version of what four tools had as hidden one-off handlers:

- **Counter** (+ chip): Counter Settings… / Add counter…; **Quick Line /
  Polyline** (+ chip): Line Type Settings… / Add line type…; **Multiply
  Zone**, **Legend**, **Grid**: their Settings modals. Grid's entry uses a
  new `openGridSettingsModal` (the toggle's enable path extracted) so
  right-click opens settings without flipping the overlay.
- Tools with no settings (Move, Set Scale, Measure, Highlight, Scale Zone,
  Delete Area, Note, Room Sizer, Hide Marks) answer with a toast, so the
  gesture always visibly responds.
- One declarative map in `features/tool-context-menu.js` replaced the nine
  scattered `oncontextmenu` handlers in app.js + counter.js (which reached
  the same modals through the sidebar section-title relay). Dismissal
  listeners attach only while the menu is open; Escape closes only the menu
  (capture-phase, so the global modal-Escape never sees the press);
  ArrowUp/Down cycle items. Viewer-gated. Tooltips advertise the gesture on
  wired tools; the Macros modal carries a static tip. Phone long-press +
  burger-drawer wiring is a deliberate follow-up.

Spec: `tool-context-menu.spec.js` (7 always-run tests).

---

## polish(warmup): the walk is visible, marked-first, and cold flips never show the wrong sheet

Three perception refinements over the full-document warm-up below:

- **Status-bar hint** — `#statusWarmup` shows "Preparing pages N/M" (dim,
  italic, tabular numerals) while the walk runs and disappears at
  completion, making the background work visible and teaching that letting
  a big set sit for ~15s after opening pays off. Driven from the walk's
  `advance()`; reset on document change.
- **Marked pages first** — `runDocWarmupStep` warms the pages carrying the
  user's annotations (`getMarkedPageIndices`, nearest-first) before the
  outward spiral, since those are the pages users actually jump to. Shrinks
  cold-jump exposure for working pages from "wherever the spiral reaches
  them" to the first seconds.
- **Cold-flip white-out** — a flip to a page with NO cached bitmap at any
  rung (and no same-page stale-blit candidate) used to leave the PREVIOUS
  sheet on screen for the whole raster — the wrong drawing for seconds on
  dense pages, reading as "it ignored my click". renderPdf now clears the
  canvas to paper-white immediately (annotations of the new page paint over
  it as the response). Deliberately does not stamp lastPainted*, so the
  restore-retrigger and stale-blit logic still treat the placeholder as
  stale and repaint the moment real pixels arrive. Gated on an actual page
  or rotation change with prior content — first renders and zoom commits
  keep their existing behavior.

All three pinned in [doc-warmup.spec.js](doc-warmup.spec.js) (hint
visible-then-hidden; a seeded far-page marker leads the far-field walk;
raster-delayed cold flip samples paper-white, then crisp ink).

---

## perf(warmup): full-document background warm-up + the idle-prefetch runaway loop

Part 2 of the "last pages are slow to load" fix (part 1 unwedged the render
worker). Even with the worker healthy, the first jump deep into a set was
always a cold multi-second raster — the prefetcher only warmed current±1.

- **Full-document warm-up (prefetch tier 3)** — once the near-field
  candidates (current-page rungs, neighbor pages) are warm, idle time walks
  EVERY page outward from the current one at its rung-snapped fit zoom
  through the same one-at-a-time prefetch slot (kind 'prefetch' → the worker
  pool's background seat). Rung-snapped captures flow through the existing
  persist path into the IndexedDB pyramid, so the walk warms this session
  AND every later reopen; pages whose fit rung is already persisted cost one
  IDB index read, no raster. Same interaction discipline (cancel on any
  render/wheel/touch/pointer, `pdfPrefetchGen` invalidates in-flight async
  continuations), 250ms cadence, skipped on low-memory devices. The 39-page
  field set warms completely in ~14s of idle.
- **Idle-prefetch runaway loop (pre-existing, exposed by the walk)** — a
  capture's pyramid derives can evict a sibling candidate from the
  slot-capped bitmap cache; the chain then re-rasters the evicted key, whose
  derives evict another — observed at ~12 rasters/s FOREVER on dense sheets,
  plus a duplicate IDB webp write per re-capture (366 writes in 40s), hidden
  because any interaction cancels the chain. Fixed: one attempt per key per
  chain (`pdfPrefetchAttempted`, cleared on cancel) + a session persist
  dedupe (`zoomRungsPersistedKeys`). After the fix the same idle window does
  41 rasters / 40 persists and goes quiet.
- **Page-count-aware pyramid cap** — `idbZoomRungsPut` takes an optional
  per-doc cap; app.js passes max(24, pages×2) so a 39-page walk no longer
  self-evicts (the ~96MB global byte budget stays the true bound).
- **Restore-retrigger** — a deep jump's cold raster used to race the lazy
  IDB restore and win: the user stared at the PREVIOUS sheet while the dense
  page rastered, with the restored bitmap arriving unused. When a restore
  lands for the page the user is on and the canvas hasn't painted it yet,
  renderPdf re-enters once and the ladder serves the restored rung
  immediately. Measured on the field set: jump to page 36 swaps content in
  ~22ms (was: full raster time).

New regression: [doc-warmup.spec.js](doc-warmup.spec.js); idb.test.js covers
the cap override. The full render-path battery (19 tests) passes.

---

## feat(telemetry): render-worker fallback mirrors to the admin activity feed

The field lesson from the worker-scope fixes below: `render_worker_fallback`
only landed in the LOCAL Save Status log, so a session (or a whole deploy)
silently degraded to main-thread rasters and nobody saw it — it surfaced as
"the app feels slow" weeks later. render-service gains an optional
`deps.onFallback(reason)` hook, fired once per session at the moment the
worker is disabled; app.js mirrors it into the admin activity feed
(`logUserEvent('render_worker_fallback', projectId, {message, source})`,
the reportClientError pattern), self-gated on Supabase + session. Node
coverage: a stubbed-Worker adoption failure fires the hook exactly once
with the reason, the session lands `failed`, and the raster still completes
on main.

---

## fix(render-worker): dense CAD sheets crashed the worker (patterns) and garbled text (fonts)

Field case: a 39-page underground-plumbing set (7 MB, pages up to ~350k pdf.js
operators) always ran main-thread — `render_worker_fallback` with
`raster: Cannot read properties of undefined (reading 'createElement')` on the
FIRST raster, so every dense sheet blocked the UI for the whole session and the
"last pages are slow to load" complaint came straight back. Two worker-scope
holes in pdf.js 3.11's defaults, both invisible on simple test PDFs because the
failing paths are lazy:

- **Aux-canvas factory** — `DefaultCanvasFactory` in a non-Node scope is
  `DOMCanvasFactory` (`document.createElement('canvas')`), consulted only when
  a page needs an auxiliary canvas: tiling patterns, transparency groups, soft
  masks — i.e. every hatched/shaded CAD sheet. The worker now passes a
  duck-typed OffscreenCanvas factory (+ a no-op filterFactory) to
  `getDocument`, so the raster that used to wedge the session into permanent
  main fallback just renders.
- **Embedded fonts** — FontLoader wants `ownerDocument.fonts` (a FontFaceSet);
  without one it falls into a CSS-rule path that also needs the DOM and every
  glyph rasters as a solid black box (caught by pixel-diffing worker vs main
  output — ink delta 1.26% broken, 0.000% fixed). Worker scopes have their own
  `self.fonts`, handed over via an `ownerDocument: {fonts: self.fonts}` shim;
  engines without it get `disableFontFace` (glyph-outline drawing) instead.
- **useWorkerFetch (third hole, exposed by the substitute-font merge)** — with
  `cMapUrl`/`standardFontDataUrl` set but `useWorkerFetch` unset, pdf.js
  computes the default by touching `document.baseURI` — a ReferenceError at
  DOC LOAD in worker scope, so the fix/pdfjs-font-fallback merge silently
  broke worker adoption for **every** PDF (caught when this branch's new
  worker specs went red after syncing). The worker now passes
  `useWorkerFetch: true` explicitly — also the right value: the nested pdf.js
  worker fetches both URLs itself.

Verified against the field PDF: worker `ready`, 93/93 rasters in the worker,
zero fallbacks, main-thread page-switch stall 20-30ms → 5-9ms, and the
worker/main renders pixel-equivalent (0.013% of channels, max delta 16 — AA
jitter). [render-worker.spec.js](render-worker.spec.js) gained both guards: a
spec-crafted tiling-pattern PDF must worker-raster with zero fallbacks, and
the embedded-font sample plan must render ink-identical in both modes (both
fail against the old worker).

---

## ops(supabase): advisor backlog cleared — initplan rewrites + anon revoke

The two deferred advisor items from the 2026-07-24 scan, both user-approved,
applied to production via MCP and verified by re-running the advisors:

- **auth_rls_initplan (9 WARNs → 0)** — migration
  `20260724210000_rls_initplan_select_auth_uid`: every `auth.uid()` in the nine
  flagged policies wrapped as `(select auth.uid())` so Postgres evaluates it
  once per query instead of per row. Expressions are the pg_policies
  definitions captured verbatim before the rewrite; behavior-identical.
- **anon_security_definer_function_executable (24 WARNs → 0)** — after the
  audit proved zero anon callers (rpcSupabase requires a session token; the
  view-link path uses Edge Functions + signed URLs only; Edge Functions call
  no public RPCs), TWO migrations: `20260724220000` revoked the direct anon
  grants — and the advisor re-scan caught that `anon` STILL had execute via
  the default `PUBLIC` grant (`=X/postgres` in proacl), which role membership
  inherits. `20260724221000` revokes PUBLIC; authenticated + service_role keep
  their explicit grants (verified in every ACL first), and ground truth
  confirmed after: `has_function_privilege('anon', …)` false on all 24,
  authenticated intact on all 23 it should keep (`handle_new_user`, a trigger
  fn, lost authenticated too — nothing should reach it via the API).
  **Lesson for future RPCs: CREATE FUNCTION grants PUBLIC execute by default —
  every new RPC needs the same PUBLIC revoke.**

Remaining advisor findings are INFO-level (unindexed audit-column FKs, two
unused indexes) plus two dashboard toggles only an owner can click: leaked-
password protection (Auth → HIBP) and percentage-based Auth DB connections.
Field smoke still owed: one prod view-link click to confirm the anon path.

---

## feat(telemetry): field errors mirror to the admin activity feed

Phase 2 of the client-error hooks: `reportClientError` now also fires
`logUserEvent(kind, projectId, {message, source})`, so crashes land in the
admin User Activity view PROACTIVELY instead of waiting for a user to export
their Save Status envelope. Signed-in only (logUserEvent gates itself), message
+ source only (the stack stays client-side in the envelope), and the existing
dedupe + 10/session cap bound the volume before it ever reaches the wire.

---

## feat(artboard): uploaded custom icons follow the account

Both artboard apply-sites have checked `airboard.customIconPaths` since the
artboard shipped — but `fetchUserAirboard` never selected such a column, so the
check was dead code and a user moving devices got their palette back without
their uploaded icon library (placed counters still rendered — the SVG path
travels with the counter — but the picker lost the icons). New
`user_airboard.custom_icon_paths` column (additive migration 20260724200000,
user-approved), `saveUserAirboard` now sends `getUserCustomIcons()`, and the
long-dead apply branches went live untouched. Clear artboard deliberately does
NOT clear the icon library (it's a library, not palette state).
my-settings.spec.js gains a stubbed-fetch test driving the real Load handler
end-to-end: custom icons land in `getUserCustomIcons()`, bindings seed via the
replace path.

---

## test(render-pixels): linux baselines — the draw core is now pixel-guarded in CI

render-pixels (the maxDiffPixels: 0 safety net over canvas-draw.js, the ONE
painter every mark renders through) was excluded from CI because its baselines
were darwin-rasterized. Linux twins are now committed
(`*-chromium-linux.png`), generated inside the official
mcr.microsoft.com/playwright linux/amd64 image against this repo, and verified
bit-exact on a second cold container run before committing. The CI testIgnore
is gone — the draw core is pixel-guarded on every push, not just on a Mac.
Regeneration recipe lives in playwright.config.js next to the (now empty)
ignore. Playwright picks the platform suffix automatically, so local Mac runs
keep using the darwin files untouched.

---

## ops(supabase): first production advisor scan — 2 fixed, the rest triaged

First security + performance advisor pass over the production project
(hrqxvfydmvtvwhvefmqc), 2026-07-24. No ERROR-level findings. Applied now
(migration `20260724190000_pin_trigger_function_search_paths`): the two
`function_search_path_mutable` warnings — `set_projects_updated_at` and
`auto_checkout_on_project_insert` pinned to an empty search_path (both bodies
touch only NEW.*/now(), so it's config-only, provably safe).

Triaged, deliberately NOT auto-fixed:

- **24 RPCs executable by `anon` as SECURITY DEFINER** (the advisor's top
  class). Every RPC guards internally on auth.uid()/is_admin, so anon calls
  return nothing — but revoking anon EXECUTE would be real defense-in-depth.
  Blocked on an audit first: view-link viewers ARE anon, and any RPC the
  viewer path calls client-side (touch_presence? log_user_event?) would 403
  after a blanket revoke. Action: grep the viewer code paths, then revoke
  anon on everything not on that list. `handle_new_user` (a trigger fn)
  should likely leave the exposed API schema entirely.
- **The matching `authenticated` SECURITY DEFINER warnings are by design** —
  RPCs are the API for signed-in users and gate by role internally.
- **9 `auth_rls_initplan` WARNs** (policies re-evaluating auth.uid() per
  row): mechanical `(select auth.uid())` rewrites across profiles / projects /
  project_shares / user_airboard / user_activity / view_link_access_log —
  worth one focused migration when tables grow; today's row counts make it
  low urgency.
- **Dashboard toggles (can't be done via SQL)**: enable leaked-password
  protection (Auth → HaveIBeenPwned check) and switch Auth's DB connection
  strategy from absolute (10) to percentage.
- **INFO-level**: 5 unindexed FKs on audit-ish columns and 2 never-used
  indexes — noted, not worth churn yet.

---

## refactor(hotkeys): one table drives the handler, the Macros list, and the Map

The keydown handler, the Macros shortcut table, and (transitively) the Keyboard
Map were three hand-maintained surfaces — which is how the V (Room Sizer)
hotkey shipped live with no documentation row for weeks. Now `HOTKEYS` in
constants.js is the single source: the app.js handler EXECUTES it (non-bespoke
entries click their `btnId` or run a named closure action from
`HOTKEY_RUNNERS`; viewer gating rides the entry), and the new
scripts/build-macros.js RENDERS it into the Macros table between generated
markers in app/index.html — with `{btn}` row icons extracted live from the
actual toolbar elements, so they can't diverge either. `npm run check` gains
`build:macros -- --check`. The Keyboard Map keeps deriving from the generated
table, so all three surfaces chain off one source.

Bespoke rows (arrows, undo/redo, Escape, Space, Enter, Shift+Q, the Scale Zone
note) stay documentation-only — their handling is structurally custom and
remains hand-written. Guards: constants.test.js checks the table shape (unique
keys, exactly one of btnId/runner); new hotkeys.spec.js asserts every runnable
entry resolves to a real runner or element (both directions), smoke-drives
d/m/j through the real keydown path, proves viewer gating (h no-ops, d works),
and confirms every runnable key lights on the Keyboard Map end-to-end.

---

## feat(telemetry): field errors ride the Save Status envelope

Save/sync failures were richly instrumented, but a plain JS exception in the
field — a handler throwing on one odd project — vanished silently, so "it just
stopped working" reports arrived with nothing. window.onerror +
unhandledrejection now feed `pushSaveEvent` (`client_error` /
`client_unhandled_rejection`, stack + source in the detail), landing in the
saveStatusLog and exporting with the envelope — the diagnostic path users
already know. Deduped by kind+message and capped at 10/session so a
throw-in-a-loop can't flood the log; resource-load errors are skipped (no
.error — the SW/network layer owns those); nothing is rethrown or
preventDefault-ed, so the console story is unchanged. Inherits pushSaveEvent's
disabled-Supabase drop, which is the right gate: cloud users are who export
envelopes. New `[sync] Field-error telemetry` section marker; test appended to
save-status.spec.js (real throw + real rejection, dedupe asserted, stack in the
envelope).

---

## feat(quick-keys): bindings ride the Artboard — the muscle-memory hole closed

Honest correction of the original ship: bindings were per-project and Save/Load
Artboard did NOT carry them, so every new bid started with an empty number row
even though the artboard restores the very ids the bindings point at. Now
`user_airboard.number_key_bindings` (jsonb, additive migration
20260724180000, applied to production via MCP with user approval) stores the
layout with the palette.

Lifecycle rules live in ONE place (features/quick-keys.js) so they can't drift:

- `seedQuickKeysFromArtboard(raw, {replace})` — sign-in auto-restore seeds
  FILL-IF-EMPTY (never stomps an active layout, order-independent vs project
  restore); My Settings → Load from Cloud passes replace:true (the user just
  confirmed "replace"). Sanitizes slots/kinds/ids on the way in.
- `applyProjectQuickKeys(incoming)` — all three project intakes (cloud load,
  PDF-intake restore, canvas-JSON import) funnel here: a payload WITH bindings
  replaces and clears the artboard-lineage flag; a payload WITHOUT keeps an
  artboard-seeded layout but drops a previous project's, so dead ids never leak
  between unrelated projects.
- `resetLocalSessionState` stays an UNCONDITIONAL wipe — it doubles as the
  sign-out hygiene path, and bindings must never survive to the next user on a
  shared machine. The seed survives the normal new-bid flow (sign in → upload),
  which never passes through reset.

Artboard export includes the bindings; Clear artboard clears them (the palette
they point at is gone). quick-keys.spec.js gains the lifecycle test: seed rules,
project replace-or-keep, and a real canvas-JSON import keeping a seeded layout.

---

## chore(filemap): the Large-file map line counts are now generated

The decomposition table's caption asked humans to "refresh when they drift" —
and they didn't (it sat three days stale carrying a 689-line undercount for
app.js). New [scripts/build-filemap.js](scripts/build-filemap.js), the same
committed-artifact-generator pattern as build-toc/build-sw: it restamps each
row's Lines cell, the `features/*.js (NN files) | total` row, and the caption
date (only when a count actually moved, so --check is deterministic across
days). `npm run check` now includes `build:filemap -- --check`, so a stale
table fails CI instead of waiting for someone to notice. Ownership split on
purpose: the generator owns the numbers; humans own which files are listed and
every Status / verdict — add a row by hand and its count stays fresh from then
on.

---

## refactor(lines-list): first split out of the UI Render Functions region

The decomposition table has named UI Render Functions (~1,065 lines) as the
next candidate since the canvas-draw extraction: "the list renderers are
separable per-list as feature files; updateUI itself stays core." This starts
it with the cleanest unit — `renderLinesList` (123 lines, six inbound call
sites, zero closure state) → [features/lines-list.js](features/lines-list.js).

- **The hot-path seam**: updateUI (which can run at boot, before feature files
  load) reaches it defensively — `App.renderLinesList && App.renderLinesList()`
  — the burger-menu pattern; an empty Lines section for that instant is
  harmless since no project is open yet. The search-input and show-only
  handlers call it plainly (user-action time).
- Five new publish-only deps: `formatArea` + `polygonArea` (geometry.js
  globals, lint-invisible to the features eslint group, routed through the
  registry like pilot #13's `ptDist`), `pickScaleForLineType`,
  `getLineRealWorldLengthFeet`, `onDoubleTapOrDblClick`.
- New [lines-list.spec.js](lines-list.spec.js) drives the moved surface through
  the REAL updateUI path: grouping/totals (`3 lines · 25.00 ft`),
  expand/collapse persistence, search, select-and-jump, deselect.

app.js 7888 → 7779; the region drops to ~940 with the remaining renderers
each separable by the same recipe.

---

## feat(quick-keys): mobile path via Project Settings + status-bar visibility fix

The status-bar `keys` link is desktop-only (digits need a keyboard), which left
tablets/phones with no way to reach the binding modal at all. A **quick keys**
row now sits in the Project Settings links row next to `macros` — the settings
modal is reachable everywhere (sidebar logo on mobile) — bound in
features/quick-keys.js, mirroring the settingsMacros handler (close settings,
open ours).

Fixing that surfaced a shipped regression worth naming: the `.has-icon` class
(status-bar icon links) carried a `display`, which out-cascaded the
`.status-bar-desktop-only { display:none }` hide — equal specificity, later in
the file — so `keys` and `macros` were **leaking into the cramped mobile status
bar**, and the un-ID'd separator between them never showed on desktop at all
(the house pattern re-shows these BY ID in the 769px media query, and it had no
id). Fixed properly: `.has-icon` no longer sets display, the separator got
`#statusBarQuickKeysSep`, and all three entries are re-shown by ID at 769px+
(the two links as `inline-flex` so the icon alignment holds). A new mobile
spec pins both the hide and the settings-modal path so this can't regress
silently again.

---

## feat(quick-keys): bound rows wear their digit in the sidebar

A user had to remember what they bound — the bindings lived only in the modal.
Now a counter / line type with a Quick Key shows a small keycap badge next to
its name in the sidebar (accent digit on a dark chip, echoing the Keyboard
Map's lit-key look so the two surfaces read as one feature), so the bindings
teach themselves during normal work.

`quickKeyBadgeHtml(kind, id)` in app.js's `renderCountersList` /
`renderLineTypesList` reads the feature-registered reverse lookup
`App.getQuickKeySlotFor(kind, id)` **deferred** (a boot-time render before
quick-keys.js loads just shows no badges; bindings only arrive with a project
load anyway, and every later updateUI re-renders). The modal's bind/clear
handlers call `refreshSidebarBadges()` so the sidebar tracks changes live while
the modal is open. quick-keys.spec.js gains a badge test (digit/row pairing,
unbound rows bare, live refresh on unbind).

---

## feat(undo): history deepened 5 → 50

`UNDO_STACK_SIZE` (constants.js) was set to 5 back when every snapshot
deep-copied the whole project. The perf-endgame work moved the high-frequency
sites (counter/line/polyline/highlight placement, drops, notes) to
**page-scoped** snapshots — O(current page), not O(project) — so the old cost
rationale no longer held, while estimators doing rapid placement burned through
5 steps in seconds. Now 50. The rare cross-page cascades (counter/line-type/
group delete) still push full snapshots, but a heavy stack would need 50 of
those *in a row*, which no real session produces. No test edits needed — the
cap tests in annotation-model.test.js and constants.test.js derive from the
symbol, which is exactly why the cap lives in constants.js.

---

## polish(status-bar): icon for "macros", optical alignment for both

Gave the status-bar `macros` link a keyboard glyph to match the keypad on `keys`
(keyboard = all shortcuts, keypad = the number row — the See Keyboard button uses
the same keyboard icon, so the three read as a set). Folded the shared layout into
a `.has-icon` class.

The vertical nudge that levels the glyph with the lowercase text turned out to be
**per glyph**, not shared: the keypad's ink sits low in its 640-box (lift 1px),
while the keyboard's ink is centred yet renders high against the text (drop 2px).
A single value couldn't level both, so each icon carries its own `top`. Values
were dialled in by magnifying the status bar and matching each icon's rendered
ink-centre to the text — the programmatic metric jittered ±2px on text line-box
rounding, so the eye was the tiebreaker. Desktop-only surface; no test change.

---

## feat(quick-keys): the number row binds to counters and line types

Placing a mark was already one click; picking WHAT to place was the slow part of a
takeoff — a mouse trip to the sidebar and a visual scan, repeated all day. The
number row (`1`–`9`, `0`) now binds to counters and line types, so switching is a
keystroke. Bound from a new status-bar `keys` link (keypad icon, left of
`macros`) → `#quickKeysModal`, ten slot rows with a picker and a clear button.

- **The number row was completely free** — no digit was bound anywhere in the
  hotkey handler, and the existing `e.target.matches('input, textarea,
  [contenteditable]')` guard already meant typing digits into a name field
  couldn't fire them. Nothing to design around.
- **ONE SELECTION PATH.** The sidebar row-click bodies were extracted into
  `setActiveCounterType(id)` / `setActiveLineType(id)` (app.js), and **both** the
  row click and the number key now call them. A number key does not implement its
  own activation, so toggle-off semantics (second press deselects), the tool
  switch, and the pages-section collapse cannot drift between the two entry
  points. The spec asserts this directly: pressing `1` and calling
  `App.setActiveCounterType('c1')` must leave identical state.
- **Per-project bindings that still follow the user.** `state.numberKeyBindings`
  maps slot → `{kind, id}`. Ids come from `uid()` and are project-scoped, so the
  data is per-project and rides save/load, export/import, and the IDB takeoff
  backup. But Save/Load Artboard stores `state.counters` / `state.lineTypes`
  wholesale — **ids included** — so an artboard restore lands the same ids the
  bindings point at, and a standard palette carries its key layout between bids.
- A binding whose target was deleted resolves **stale**: it toasts rather than
  silently doing nothing (the real "why didn't that work" moment), renders a
  `deleted` marker in the modal, and **keeps the id** so re-creating or
  re-importing that item revives the slot.
- Modifier+digit falls through untouched, so `Ctrl`/`Cmd`+`1` browser tab
  switching still works. Viewer-gated inside `triggerQuickKey`.
- **Self-documenting via the Keyboard Map**: bound digits light up with their
  names (`1 — Floor Drain`). This made Quick Keys the board's **second, dynamic
  source** — `collectMacroKeys` merges `App.getQuickKeyLabels()` in on top of the
  static Macros table, and the inline board rebuilds whenever Macros opens, since
  bindings arrive with a project load long after the feature file ran.

New regression: [quick-keys.spec.js](quick-keys.spec.js) (7 tests) — the modal
binding path, the key switching + toggling off, the equivalence test above, the
keystrokes it must NOT steal, stale-binding reporting, clear-slot, import
survival, and the Keyboard Map pickup.

---

## feat(keyboard-map): inline on desktop, button-and-modal on mobile

The board was good enough to stop being a click away. On **desktop** it now
renders **inline at the top of the Macros modal** — open Macros and it is just
there, above the shortcut list. **Mobile keeps the previous behavior** (the "See
Keyboard" button opening `#keyboardMapModal`), because a 560px board does not fit
a phone-width card.

- **Two hosts, one code path.** A "host" is any element wrapping a `.kb-board`
  and a `.kb-caption`; `buildBoard` / `setCaption` / `wireBoardInteraction` /
  `renderInto` all take one, so neither surface is special-cased. CSS picks which
  host is visible at the 769px breakpoint; **both are built regardless**, so
  resizing across the breakpoint (or rotating a tablet) needs no rebuild and no
  resize listener.
- The inline host is built **once at feature load** — the Macros table it derives
  from is static markup and this script is the last one in the body, so the
  derivation is already valid. The modal host still renders per open.
- **Two layout constraints had to be solved, not just styled around:**
  `.macros-modal-card` was 400px wide against a 560px board, so on desktop it
  widens to 660px; and modal cards only get a `max-height` inside the
  `max-width: 768px` media query, meaning a taller card on desktop would have run
  off the bottom of the screen with no way to scroll to the rest of the list. The
  card is now a flex column capped at 88vh with the **body** flexing, so the
  shortcut table scrolls underneath a pinned keyboard.
- Mobile is the CSS *default* and desktop the `@media (min-width: 769px)`
  enhancement, so the phone path is the one that cannot regress by omission.

[keyboard-map.spec.js](keyboard-map.spec.js) split by breakpoint: a desktop
describe (inline board present on Macros-open with **no second click**, button and
modal both out of the way, plus a layout-contract test — card within the viewport,
the body rather than the card scrolling, board above the body) and a mobile
describe at 375×812 (inverted visibility, button → modal, horizontal containment,
Escape ordering, close button). Both run the derivation guard against their own
host.

---

## feat(snap): J now snaps to 45° diagonals, not just horizontal/vertical

Field request (Robert): the `J` snap only produced horizontal and vertical
lines, but 45° fittings are stock plumbing hardware (there is a `45-elbow.svg`
in `my-counters/`), so any angled run had to be drawn freehand. `J` now
constrains to the nearest of **8** rays — 0/45/90/135/180/225/270/315.

- All five call sites (quick-line preview + commit, polyline preview + commit,
  and the mobile aim loupe by way of those commits) already funneled through the
  one pure primitive, so this is a single-function change. `geometry.js`'s
  `snapToHorizontalOrVertical` became **`snapLineToAngle(x1, y1, x2, y2,
  stepDeg)`** — the old name would have been a lie once diagonals landed, and
  the repo renames things when their content drifts. `stepDeg` defaults to 45
  and still accepts **90 for the original H/V-only behavior**, so reverting is
  one argument.
- The end point is still the **orthogonal projection** of the pointer onto the
  chosen ray (what the H/V version did by keeping `x2` or `y2`), so the line
  keeps tracking how far along the ray you've dragged.
- The 8 rays are **integer** direction vectors `(1,0) (1,1) (0,1) (-1,1) …` with
  the projection taken as `(d·v)/|v|²`, not unit vectors via cos/sin. That keeps
  the arithmetic exact: `cos(90°)` is `6.1e-17` and `√½·√½` is
  `0.5000000000000001`, either of which would bake ~1e-15 offsets into stored
  PDF-space annotations and leave "vertical" lines a hair off vertical. Axis
  snaps are bit-identical to the old implementation; an exact 45° drag returns
  exactly `(t, t)`.
- Labels updated (header button, Line Type Settings row + tooltip, and the
  Macros row → "Toggle snap to 45° angles"). The **persisted setting key stays
  `snapToHorizontalVertical`** — renaming it would orphan every saved
  `lineTypeSettings` in localStorage and in per-project data.
- The Macros-row edit flowed into the Keyboard Map caption for free, since that
  board derives its captions from the table — the first payoff of that design.

[geometry.test.js](geometry.test.js) gains 5 tests: the original two H/V cases
kept verbatim (proving the axes didn't move), all four diagonals, the 22.5°
decision boundary, `stepDeg: 90` parity, and the zero-length no-op.

---

## feat(keyboard-map): "See Keyboard" — a visual map of the mapped keys

The Macros modal is a good reference but a poor *overview*: to learn what is
mapped you have to read 25 rows. A **See Keyboard** button now sits pinned above
that modal's scrolling body and opens `#keyboardMapModal`
([features/keyboard-map.js](features/keyboard-map.js)) — a 65%-ANSI keyboard
silhouette where every key carrying a shortcut lights accent-yellow against the
near-black board, modifiers (Shift/Ctrl/Cmd) get a softer outlined variant so the
action keys are what the eye lands on, and everything unmapped stays grey.
Hovering (mouse only — a touch "hover" fires and vanishes), tapping, or focusing
a lit key names its action in the caption below; a key used by two shortcuts
lists both (`R — Rotate page · Refresh`).

- **The lit keys are DERIVED from the Macros table, not hand-declared.**
  `collectMacroKeys()` walks `#macrosModal .macros-table` at open time — each
  row's `<kbd>` cells give the keys, the last cell gives the action — so adding
  a shortcut row lights its key automatically and the list and the board cannot
  drift. Rows with no `<kbd>` (section headers, the `<th>` row, the em-dash
  Scale Zone row) drop out on their own. Same instinct as
  [features/burger-menu.js](features/burger-menu.js) rebuilding its rows from
  the currently-visible header controls.
- **Found while building it: the Macros table was missing `V` (Room Sizer).**
  The hotkey has been live since Room Sizer shipped (`k === 'v'` → `#roomBtn`)
  but never got a table row — the same class of gap as the room-box Delete bug
  below. Row added, so both the list and the board now show it.
- Geometry: 5 rows, each 15 width units over a 60-column grid, so the
  1.25/1.5/1.75/2.25-unit keys land on exact column boundaries and the rows
  align like a real board. The board is deliberately a superset of the mapped
  keys (it has to read as a keyboard); `.kb-board-wrap` scrolls it horizontally
  on a phone without the page body overflowing.
- A **zero-new-dep** split — `App.showModal` / `App.hideModal` were the only
  deps, both already published (like pilots #5 and #7). Registers
  `App.openKeyboardMapModal`; the opener and close bindings are element-bound at
  load. The app.js Escape branch checks `keyboardMapModal` **before**
  `macrosModal`, so one Escape closes the board and leaves the shortcut list up
  behind it.

New regression: [keyboard-map.spec.js](keyboard-map.spec.js) — the load-bearing
test is the derivation guard (every `<kbd>` in the table must resolve to a lit
board key), plus the real open path, the modifier/unmapped styling split, the
hover caption, Escape ordering, and the phone-viewport containment.

---

## fix(room-sizer): context-menu Delete now removes room boxes

Field report (Wendi): right-clicking a placed room box showed the Delete
item, but clicking it did nothing. The `ctxDelete` switch handled markers,
lines, polylines, highlights, both zones, and notes — but never gained a
`roomBox` branch when the Room Sizer shipped, so the menu closed and the box
survived. Branch added (splices `ann.roomBoxes[t.index]`); the handler also
moved to the page-scoped undo snapshot (every branch mutates only the
current page's active canvas). Regression appended to
[room-sizer.spec.js](room-sizer.spec.js) (seed box → right-click → target
type `roomBox` → Delete actually deletes, menu closes, no errors).

---

## perf(endgame): tile grid, worker pool, persistent pyramid, page-scoped undo

The four remaining roadmap items, together:

- **Deep-zoom viewport TILE GRID** — the idle deep-zoom sharpening (the old
  single-window crop tile) is now a compositor: fixed 512-css-px tiles
  rastered at full dpr via the render service/worker into a budget-capped
  cache (32M px high-mem / 12M px otherwise; farthest-from-center eviction),
  composited onto #cropCanvas over the visible window. Panning re-composites
  cached tiles instantly and rasters only newly exposed cells, center-out —
  map-app behavior, raster cost bounded at ~one screen regardless of zoom or
  sheet density. The commit-mode window-first tile is unchanged. New:
  [tile-grid.spec.js](tile-grid.spec.js); the existing crop-tile.spec passes
  unchanged against the compositor.
- **Render worker POOL** — slot 0 stays interactive (full-page + tiles);
  slot 1 (deviceMemory ≥ 8, docs ≤ 25MB — it holds another copy of the doc)
  takes background prefetches so warm-up never queues behind an interactive
  raster. Per-slot stats in the service snapshot; any slot failure falls the
  whole pool back to main-thread for the session.
- **Persistent pyramid** — rastered RUNG bitmaps persist to IndexedDB (store
  `zoom_rungs`, DB v7; webp q0.85, keyed docHash|page|rotation|rung|effDpr;
  caps 24/doc + ~96MB global, oldest-first eviction; node-tested). The doc
  hash comes from `renderService.ensureDocHash` (guarded transport getData +
  crypto.subtle — works with or without the worker). Restore is lazy per
  (doc, page) on first render; restored entries feed the same cache and the
  downsample pyramid re-derives below them — daily projects reopen with
  yesterday's ladder warm. `persisted`/`restored` counters in the cache
  stats. New: [pyramid-persist.spec.js](pyramid-persist.spec.js) (persists,
  then restores across a real page reload).
- **Page-scoped undo snapshots** — `pushUndoSnapshotPage(pageIdx)` in the
  undo model deep-copies ONE page + the small palettes instead of every page
  (O(current page), not O(project)); undo/redo capture their inverse at the
  same scope, so redo entries stay small too. The high-frequency page-local
  sites (counter/line/polyline/highlight placement incl. touch, measure,
  drops, notes, line properties) switched over; cross-page cascades
  (counter/line-type delete, group delete) deliberately keep full snapshots.
  Unit-tested (page-scope isolation, interleaving with full snapshots,
  scale/rotation/palette restore).

---

## perf(pyramid): downsample pyramid + prefetch immediacy/momentum

"See more pixels more quickly" — attack the remaining cost, COLD rasters:

- **Downsample pyramid** — a full-page bitmap rastered at zoom Z produces
  every rung below it (down to ~0.55×Z) by GPU downscale: after any cache
  capture, the rungs below derive automatically (one drawImage per
  macrotask, high-quality smoothing, always from the ORIGINAL source — never
  derived-from-derived; generation-guarded; `derived` flag + stats counter).
  One pdf.js operator-list walk now warms the whole ladder downward, so
  zooming back OUT is warm everywhere she's ever zoomed in, and the idle
  prefetcher spends real rasters only on UP-rungs.
- **Prefetch immediacy** — idle delay 250ms → 50ms (the worker made the
  main-thread cost a postMessage; interaction listeners still cancel
  instantly). The next rung starts rastering before the finger leaves the
  wheel.
- **Momentum bias** — rung candidates warm the direction the user has been
  zooming first (wheel + pinch tracked; down-rungs usually arrive free via
  the pyramid anyway).
- Spec-infra note: page-switch-cache / rung-prefetch now count VISIBLE-PATH
  ('full') rasters only — background prefetches legitimately fire within
  their old measurement windows at the 50ms delay.

New regression: [pyramid.spec.js](pyramid.spec.js) (lower rungs appear
derived with zero rasters, zoom-out commits blit from them with the miss
stat frozen, derived bases carry ink).

---

## perf(instant): rung-riding, deeper warm-up, debounced click tail, latency telemetry

For the zoom-several-times-a-second + rapid-placement workflow ("the feeling
of loading really slows her down"):

- **Rung-riding** — every wheel/pinch/rail frame (via syncZoomIndicators)
  checks whether the continuous preview zoom is nearer a DIFFERENT cached
  rung and blit-swaps the base MID-GESTURE (strictly blit-only; uncached
  rungs are left to the prefetcher; nothing while a raster is in flight).
  The view re-sharpens every ~15% of zoom travel instead of blurring until
  the commit — never more than ~7% from a crisp raster while zooming.
- **Deeper warm-up** — the idle prefetcher warms rung ±2 around the current
  zoom (riding's ammunition); deviceMemory ≥ 8 machines get 10 cache slots /
  48M px total budget.
- **Placement hot path** — handleCanvasClick had a shared TAIL updateUI()
  running on every canvas click IN ADDITION to per-branch calls: placements
  rebuilt the sidebar twice per click, synchronously. Now exactly one
  debounced (~120ms) refresh at the tail; the mark itself still paints
  synchronously via renderAnnotations. Rapid counter/line placement no
  longer pays O(sidebar) per click.
- **desynchronized: true** presentation hint on the pdf/crop/ann canvases
  (Chrome honors it; others ignore it) — lower input-to-photon latency.
- **Interaction-latency telemetry** — sample rings (cap 200) for placeMs
  (counter click → mark painted), zoomCrispMs (last gesture input → first
  crisp base paint), and the per-piece costs undoSnapshotMs /
  renderAnnotationsMs / updateUIMs; p50/p95 summaries via
  `App.__perfSamples()` and riding the Save Status envelope through
  captureDisplayInfoObj — "feels slow" reports now arrive with numbers from
  the user's own machine and projects.

New regression: [instant-feel.spec.js](instant-feel.spec.js) (mid-gesture
base swaps via cache hits, sidebar sentinel survives a placement click and
the debounced refresh lands, telemetry shape). Full suite 121 passed / 11
cloud-gated skips.

---

## perf(render-worker): pdf.js rasters move off the main thread (option 4)

Wendi's "work jumps around while zooming" persisted after the caching work —
the remaining cause is that any raster (cold zoom, idle refine, prefetch) on
a dense sheet blocks the main thread for seconds, starving the gesture rAF so
queued input lands late. This lands the structural fix:

- **[render-service.js](render-service.js)** — the single seam every pdf.js
  raster flows through (`raster({pdfPage, scale, rotation, offsets,
  canvasContext, kind})`, returning the exact RenderTask `{promise, cancel}`
  + `RenderingCancelledException` contract, so renderPdf/prefetch/tile kept
  their cancel/pending machinery unchanged).
- **[render-worker.js](render-worker.js)** — a dedicated worker running its
  own pdf.js 3.11.174 over its own copy of the document bytes, rastering
  into OffscreenCanvas and posting back transferable ImageBitmaps. The
  worker's pdf.js needs an explicit nested `workerPort` (no `window` in
  worker scope ⇒ pdf.js assumes Node ⇒ its fake-worker fallback needs
  `document` and dies — found by the new spec).
- **Lazy, site-free document adoption** — instead of wiring the ~14
  getDocument call sites, the first worker-eligible raster reads the bytes
  back out of pdf.js via `pdfPage._transport.getData()` (pinned-version
  private API, guarded) and ships them over; new docs re-adopt by transport
  identity with generation guards; rasters run main-thread while adoption is
  in flight.
- **Gates + fallback**: Worker/OffscreenCanvas support, the
  `window.DISABLE_RENDER_WORKER` config escape hatch, a deviceMemory ×
  doc-size cap (the worker holds a second copy of the doc); ANY worker
  failure permanently falls back to main for the session and logs
  `render_worker_fallback` to the Save Status log for diagnosability.
- **Spec infrastructure**: the specs that wrapped `pdfPage.render` to count
  or delay rasters (page-switch-cache, rung-prefetch, commit-tile) now use
  the seam's hooks (`App.__renderServiceStats` with a per-request kind+page
  log, `App.__setRasterTestDelay`) — mode-agnostic, so the whole suite
  exercises the worker path in Chromium. New: render-worker.spec.js
  (adoption, worker rasters, escape hatch) + render-service.test.js (5 node
  tests for the seam contract).

---

## fix(zoom): continuous zoom values + the intermittent black screen

Field feedback on the zoom ladder (below): Wendi wanted her zoom percentages
continuous (not snapped to 115%/132%…), and hit an intermittent black screen
while zooming in and out. Both addressed:

**Continuous zoom (the ladder becomes raster currency only).** state.zoom is
never snapped again — `snapCommitZoom` is gone. Instead `renderPdf` gained a
lookup ladder: the exact display zoom's bitmap if cached, else the nearest
RUNG's bitmap — blitted with the ≤7% residual carried by CSS sizing (new
`currentRenderZoom` global = the zoom the buffer actually represents; it
feeds `toCanvas`, the overlay draw env, and the legend/grid scales so marks
stay glued), else a fresh EXACT raster. A rung-served view schedules an idle
**exact-refine** (600ms) that re-rasters at the precise display zoom, so the
settled view is always pixel-perfect. The idle prefetcher now warms the rung
nearest the current zoom plus both neighbors unconditionally, and
`doZoomIn/Out` are back to the familiar ±0.1 steps (served from rung bitmaps
→ still instant).

**Black-screen fixes** — three real bugs from the ladder work:
1. An idle/pan-end crop-tile call during a tile-first commit cleared the
   force tile and DROPPED its chained full render — the view stuck on the
   stretched preview (dark margins on dark sheets). Chain ownership is now
   explicit (`cropTileOnDone`): idle calls never disturb a pending commit
   tile, and only the owner runs or replaces the chain.
2. `commitZoomRender` pre-set `lastRenderedZoom` before calling `renderPdf`;
   when a raster was already in flight renderPdf early-returns, so the
   preview transform snapped to scale 1 around OLD content — a wrong-scale
   flash with dark background. `lastRenderedZoom` is now owned exclusively
   by renderPdf's paint sites.
3. A superseded crop-tile task's catch handler zeroed the canvas the
   replacement tile was actively rendering into.

Specs updated to the new contracts: zoom-ladder.spec.js (continuous commits,
rung-served blits with frozen miss-stat, exact-refine lands the exact
buffer), commit-tile.spec.js, rung-prefetch.spec.js (gate on actual cache
keys — the `prefetched` stat is lifetime), zoom-rail.spec.js (±0.1
restored), page-switch-cache.spec.js (neighbor-page prefetch now runs after
the rung prefetches).

---

## perf(zoom): the zoom ladder — instant-feeling zoom on big files

Follow-up to perf(render) below. Wendi's remaining report: after a zoom the
page "takes a few moments to re-render to a higher pixel count" — a continuous
wheel zoom commits at an arbitrary value (187.3%…), so the bitmap cache almost
never had that exact level and nearly every commit was a fresh full-page
raster. Three changes make committed zooms repeat-visited and the remaining
cold rasters small:

1. **Zoom ladder (commit-snap).** New pure helpers in constants.js
   (`ZOOM_LADDER_STEP` 1.15, `snapZoomToRung`/`nextRungUp`/`nextRungDown`,
   node-tested; the clamp ends count as rungs so drag-to-max commits max).
   Gesture previews stay continuous; `commitWheelZoom`/`commitPinchZoom` snap
   to the nearest rung with the gesture anchor preserved
   (`snapCommitZoom`), and `doZoomIn`/`doZoomOut` step exactly one rung.
   Repeat zooming now revisits identical zoom values → cache blits.
   Regression: [zoom-ladder.spec.js](zoom-ladder.spec.js) (buttons step
   rungs, wheel commits land on-rung with the anchor within ±2px, rung
   revisits add zero visible-path rasters); the zoom-rail ± spec updated to
   the rung contract.
2. **Adjacent-rung idle prefetch.** `runPdfBitmapPrefetch` candidates are now
   current page @ rung±1 first (when sitting on a rung), then neighbor pages
   @ fit; cache slots 4 → 6 (the total-px budget stays the memory bound).
   The next zoom step in either direction is typically a one-frame blit.
   Regression: [rung-prefetch.spec.js](rung-prefetch.spec.js).
3. **Window-first cold commits.** A commit onto an uncached rung paints the
   VISIBLE WINDOW at the new zoom first (the crop tile in `force` mode —
   bounded, screen-sized raster, skipped when it wouldn't beat ~70% of the
   full-page raster), then chains the full-page raster via `onDone`;
   `renderPdf` keeps a target-matching tile up during that raster and retires
   it the moment the crisp base paints (tile keys carry `baseZoom` — during
   the tile-first phase the tile is authored in old-base container units and
   rastered at the new zoom, so it displays screen-sharp under the still-
   scaled preview). Debug hook `App.__pdfBitmapCacheKeys` added alongside the
   stats hook. Regression: [commit-tile.spec.js](commit-tile.spec.js) (slow
   full rasters simulated by wrapping `pdfPage.render`; asserts the tile is
   up mid-raster with the old base unswapped, retires on the crisp paint, and
   that warm commits blit with no tile at all).

---

## perf(render): big-file zoom/edit responsiveness (the "jumps around as files get bigger" bug)

User report (Wendi): on large sheets, "you zoom and then after the fact it
moves beneath you", and "you go to add a drop and it loads several seconds
after the fact". Root cause was one amplifier — pdf.js rasters the whole page
on the main thread, seconds on dense sheets — multiplied by four app-side
mistakes, each fixed here:

1. **Annotation-only edits re-rastered the PDF.** ~60 call sites (drop
   add/clear/±, line/counter colors, icons, curve style, group + room edits,
   zone create, legend/grid settings, scale changes, canvas-layer switches,
   Escape-clearing previews, …) ended in `renderPdf()` — and the overlay
   repaint only ran in the raster's completion callback, so the new drop
   appeared seconds later. All reclassified to `renderAnnotations()` (a few
   ms, sheet-size-independent). The one deliberate keep discovered by test:
   `rotatePage90` genuinely changes the raster (page-switch-cache.spec caught
   the misclassification).
2. **Queued wheel input landed "after the fact".** During a raster stall the
   rAF is starved while wheel deltas accumulate; the backlog then applied as
   one giant step at a stale anchor — and the old linear factor
   `1 − delta·k` went NEGATIVE for big backlogs, slamming the zoom clamp to
   20%. Now: sign-safe `exp(−x)` step (same feel for live gestures), per-frame
   step clamp (±0.6 exponent ≈ 1.8× max), and accumulated deltas older than
   150 ms are discarded as stall backlog.
3. **The bitmap cache stored nothing on Retina displays.** The retention
   budget `min(0.15 × maxArea × safety, 5M px)` sat BELOW a 2×-display
   fit-zoom buffer (~6M px), so every zoom commit / page flip / re-render was
   a full raster. New budgets: frac 0.35, per-entry 16M px + whole-cache 24M
   px (halved via `navigator.deviceMemory ≤ 4`), total-area eviction in
   `pdfBitmapCachePut`.
4. **Zoom commits ran the full `updateUI()`.** Nothing in the sidebar rebuild
   depends on zoom; commits (wheel/pinch/±) now run the light
   `syncZoomIndicators()` only — the end-of-gesture jank spike is gone.
   zoom-no-updateui-during-gesture.spec.js updated to the new contract (no
   full updateUI anywhere on the zoom path, with a spy-validity check).
5. **Deep zoom sharpening: the crop tile** (`// SECTION: Deep-zoom sharp crop
   tile`, #cropCanvas). When `effectiveDpr` clamps below devicePixelRatio the
   base render is soft; the app now rasters just the visible window at full
   dpr into a small content-space canvas sandwiched between the PDF canvas and
   the annotation overlay (rides the container transform, so pans keep it
   glued and zoom previews scale it). Debounced 200 ms after a render/pan
   settles; cleared at `renderPdf` entry; hidden until its raster completes;
   guarded by the same render-area budget; best-effort. New regression:
   [crop-tile.spec.js](crop-tile.spec.js).

---

## refactor(canvas-draw): unify the two annotation draw paths behind one core

The PDF Rendering region's structural duplication — `renderAnnotations` (live
overlay, ~620 lines) and `renderAnnotationsToContext` (export/thumbnail, ~450
lines) painting the same eight mark kinds in two coordinate spaces — is gone.
New [canvas-draw.js](canvas-draw.js) (766 lines) exports `createCanvasDraw(deps)`
(the save-engine seam recipe: app.js instantiates once with live-value accessor
arrows) plus the pure `drawDropMarker`/`hexToRgb`/`lineStyleToDash`. The factory
owns `drawAnnotationsCore(ctx, ann, env)` — ONE painter for quickLines →
polylines → highlights → multiplyZones → scaleZones → roomBoxes → notes →
counterMarkers — where `env` is the explicit **divergence register** between the
paths (transform, constant-screen vs export-scaled line width, font scale, label
pad, dot radius, counter sizes, `DM Sans` vs `sans-serif`, selection glow, note
handles; historical quirks preserved and commented). `drawRoomBoxesToContext`,
`drawLegend`, and `drawGrid` moved in too. Both former paths are now thin
env-builders with frozen signatures (the 5-arg `renderAnnotationsToContext`
contract consumed by export-pdfs/output/pdf-bundle/summary-detail is untouched)
— **a new annotation kind is drawn once**. Executed in four gated stages:
(0) [render-pixels.spec.js](render-pixels.spec.js), a pixel-regression safety
net comparing the raw canvas buffers of both paths against committed baselines
at `maxDiffPixels: 0` over a fixture exercising every mark kind; (1) pure moves;
(2) core + export rewire; (3) live rewire; (4) legend/grid + docs. Every stage
landed pixel-identical. [canvas-draw.test.js](canvas-draw.test.js) adds 10 node
tests (recording 2D-context Proxy stub): env invariants (selection glow, font
family flow, note-handle gating, dot radius, ring solid/hollow, paint order) +
the pure helpers. app.js 8,134 → 7,147 lines; the PDF Rendering section 1,576 →
589 (what remains is genuinely live-path: `renderPdf`, the scale-reference UI,
the in-progress rubber-band previews).

---

## feat(room-sizer): the Room Sizer — room boxes with heights and volumetric totals

First HVAC-oriented feature. A new header tool (cube icon, `TOOL.ROOM`, hotkey
V, page scale required) draws two-corner room boxes on the plan; each box gets
a ceiling height (feet-inches parse, recent-height chips persisted in
`recentRoomHeights`) and a **Room** (new palette object `state.rooms[]`
`{id,name,color}` beside groups — multiple boxes per room aggregate, covering
L-shaped rooms). Boxes live per-canvas as `annotations.roomBoxes[]`
`{x1,y1,x2,y2,heightFt,roomId,id}` in PDF-space and ride every persistence
surface (cloud save/autosave, IDB takeoff backup, export/import JSON,
view-links, pdf-intake restore, undo/redo snapshots, page rotation, Delete
Area, orphan-room reconcile). All math is feet-first via the pure
`roomBoxDimsFeet` (geometry.js) with scale zones honored through
`getEffectiveScaleForLine`; multiply zones deliberately do not multiply
volumes. Surfaces: on-canvas name + W×L×H labels (shared with exports via
`drawRoomBoxesToContext`), a Rooms sidebar section (appears with the first
box; jump-to-page + delete per box; room rename/recolor/delete cascade),
legend room-volume rows (`legendSettings.showRooms`, default on), and a "Room
Volumes" table in the report + email summary (guarded `window.App` lookup so
report.js's frozen `window.*` contract is untouched). New files:
[features/room-sizer.js](features/room-sizer.js),
[room-sizer.spec.js](room-sizer.spec.js); unit coverage in geometry.test.js +
annotation-model.test.js. Also fixed in passing: `annotation-model.js` was
missing from the service-worker `PRECACHE_URLS` (offline shell would 404 it).

## refactor(save-engine): Stage 6 — the save paths (extraction COMPLETE)

Sixth and final stage: the save paths move behind the seam — `performAutoSave`
(checkout preflight, update/insert with raw-fetch fallback + retry, abort
handling), `performSaveProjectToCloud` with the whole PDF upload ladder
(`uploadPdfToStorage`, resumable/TUS `uploadPdfResumable` with cross-reload
resume, `confirmPdfUploaded` verify-after-timeout), the one-shot
`uploadLocalPdfToCloudIfNeeded`, the outcome/telemetry core
(`noteAutoSaveOutcome`, `recordAutosaveLatency`, `updateSyncPausedBanner`,
`retrySyncNow`, `autosaveEventDetail`, the network captures), and the
Stage 2-deferred envelope builders (`getProjectSummaryForLogs`,
`buildSaveLogsEnvelope(+WithSnapshots)`, `writeSaveLogsSnapshot`, the per-tab
session id). Engine-owned: `autoSaveDirty` itself, the save-in-progress
flags, the in-flight autosave promise/controller/abort-reason, the failure
ladder + backoff + milestones + latency samples, the sync-paused banner
state, the last-success stamp, the envelope snapshot throttles, the upload
progress sink, and the one-shot backoff. **What stayed:** the boot wiring
(5s autosave interval, visibilitychange/online handlers — now calling
`saveEngine.maybeWriteDirtySnapshot()` / `abortInFlightAutoSave()`), the UI
renderers (updateStatus / getCloudSaveSummary / the bell) reading engine
getters, `lastSaveIncludedPdf` (load paths write it), and
`captureDisplayInfoObj` (render internals, via ctx). **Graduations:** 14 ctx
entries left the contract (getAutoSaveDirty/set, autosaveEventDetail,
noteSupabaseCallOk, getConsecutiveAutoSaveFailures, clearAutoSaveBackoff,
isSaveInProgress, getInFlightAutoSavePromise, getLastSuccessfulSupabaseCallAt,
performAutoSave, uploadLocalPdfToCloudIfNeeded, setPdfUploadProgressHandler,
setLastCloudSaveAttemptFailed, captureNetworkInfoDetail); 6 arrived
(getServerClockOffsetMs, captureDisplayInfoObj, getMaxZoom,
assertPdfWithinLimit, maybeLogProjectSaveEvent, setLastSaveIncludedPdf); five
orphaned wrappers deleted. Two local `ctx` shadows in the moved code were
renamed (`uploadPdfToStorage`'s options param, `autosaveEventDetail`'s
accumulator). save-engine.test.js grew to 44 tests (autosave happy/suspended/
failure + milestone ladder, retry/reset bookkeeping, one-shot skip ladder,
manual-save paths, envelope shape) with node stubs for document/fetch/rAF.
app.js ends at ~9.9k lines (from 13,993 pre-modularization); the engine is
~2.9k and fully node-testable.

---

## refactor(save-engine): Stage 5 — the checkout-UX domain

Fifth stage: the checkout domain moves behind the seam — the realtime
checkout subscription cluster deferred from Stage 4
(`subscribeToProjectCheckoutChanges` + reconnect backoff/generation guard +
`refreshProjectPermissions`, including its force-turn-in flush), the expired
recovery core (`computeCheckoutExpiryAgeMs`, `reCheckOutAfterExpiry`, the
silent auto-recheckout ladder with its per-project cap/cool-down Maps,
`handleBackgroundCheckoutExpired` — which also absorbed the app-side
supabase-disabled no-op forward declaration), and the Turn In core
(`doTurnIn` with its staged progress/retry/raw-fetch check-in). Engine-owned:
the channel + reconnect state, the recovery/background in-flight guards, the
auto-recheckout rate limits, the one-shot expired toast, the recovery-save
promise, and `turnInInProgress` (getter feeds the envelope + the discard
guard). **What stayed:** the recovery modal (open/apply/close + wiring), the
Turn In result-handling UX (`doTurnInAndHandleResult`/`tryTurnIn`), the
checkout/force-check-in buttons, and `formatExpiryAge` — modal wiring is
app.js's job; the engine reports outcomes and flips the attention flags via
ctx. **Graduations:** ctx.resubscribeCheckout / ctx.onCheckoutChannelDropped /
ctx.handleBackgroundCheckoutExpired left the ctx (engine-internal now); the
`rawCheckInProject`/`rawListAccessibleProjects` wrappers were deleted (their
only callers moved in). ctx grew by 17 (stage-6 save-path state via get/set +
UI hooks); save-engine.test.js grew to 35 tests (subscription wiring,
permission refresh, recovery paths, recheckout cap ladder, Turn In stages).

---

## refactor(save-engine): Stage 4 — the client-resilience layer

Fourth stage: the wedged-client machinery moves behind the seam —
`noteSupabaseJsFailure` (+ the failure stamp `doTurnIn` consults),
`runRecoveryProbe` (the raw-fetch connection probe), `runSupabaseClientProbe`,
`recreateSupabaseClient`, the two orchestrators
(`runRecoveryProbeAndMaybeRecycle`, `recycleClientIfWedgedOnIdleReturn`), and
all four raw-fetch fallbacks. Engine-owned: the in-flight guards, the recycle
cooldown/per-run count, and the wedge stamp, with getters for the app-side
readers (turn-in's `sbJsRecentlyBad`, the save paths' recycle-in-flight
guards, the envelope's `clientRecycles`). **Client ownership decision:** the
`supabase` let stays app-side (its ~100 bare readers are untouched); the
recycle — its only reassigner besides boot — writes through `ctx.setSupabase`,
and re-subscribes through `ctx.resubscribeCheckout` (the subscription cluster
itself is Stage 5). `updateSyncPausedBanner`/`retrySyncNow`/
`recordAutosaveLatency`/`noteAutoSaveOutcome` + the telemetry capture helpers
stay app-side (stage-6 lets). Two wrappers were deleted rather than kept
(`runSupabaseClientProbe`/`recreateSupabaseClient` — their only callers moved
with them). ctx grew by 7; save-engine.test.js grew to 21 tests (failure
filtering, recycle happy-path/cooldown with a stubbed `window.supabase`,
orchestrator early-exit, raw-insert token guard).

---

## refactor(save-engine): Stage 3 — the storage ring

Third stage: `probeCheckoutLock` (which **graduates from the ctx to
engine-internal** — the keep-alive now calls it directly), `sha256Hex`, the
`takeoffBackupGet`/`takeoffBackupPut` cross-user-mismatch + one-shot-warn
wrappers, and the whole three-layer local-backup writer
(`writeTakeoffStateBackup` → `writeTakeoffBackupToIndexedDB` → the takeoff
serializer) move behind the seam, with the engine owning
`takeoffBackupWriteInFlight`, `takeoffBackupWarnShown`, and the
`lastLocalBackupAt`/`lastLocalBackupOk` stamps. The 1s dirty→backup debounce
also graduated from ctx (`markProjectDirty` kicks it internally). App-side:
the 5s interval + the visibilitychange backup kick call the wrappers;
`updateStatus` reads the stamp via a shadowing
`const lastLocalBackupAt = saveEngine.getLastLocalBackupAt()`;
`BACKUP_PDF_TO_INDEXEDDB` is now solely the idb.js classic-script global
(exported from its footer for lint/tests; app.js's duplicate const removed).
ctx grew by 6 (serverNowMs, noteSupabaseCallOk, perfLog, getUserCustomIcons,
computePageBakeFrame, getLastModifiedAt) and shrank by 2 (the graduations).
save-engine.test.js grew to 17 tests with stubbed idb primitives — the
backup writer, cross-user get, and probe now have Node coverage.

---

## refactor(save-engine): Stage 2 — the log core + dirty core (first engine-owned state)

Second stage: the engine now OWNS state instead of only borrowing accessors.
The Save Status **log core** moved in (`saveStatusLog` + `pushSaveEvent` /
`pruneSaveStatusLog` / `getSaveStatusLogWindowMs` + the `[SaveDebug]` helpers
`isSaveDebugEnabled`/`setSaveDebugEnabled`/`saveDebugRunId`/`saveDebugLog`/
`saveDebugLogError`), and the **dirty core** (`markProjectDirty` with
engine-owned `dirtyGeneration` / `dirtyStartedAt` / the 2s-throttled dirty
event). app.js keeps same-named wrappers for the ~230 call sites;
`App.getSaveStatusLog` delegates to the engine getter; the save paths read
generations via `saveEngine.getDirtyGeneration()`; `resetLocalSessionState` /
`resetAutosaveDegradedState` call the engine's `resetDirtyTracking` /
`clearDirtyStartedAt` / `clearSaveStatusLog`. Deliberately app-side still:
`autoSaveDirty` + `lastModifiedAt` (their primary writers are the Stage-6
save paths — the engine reaches them via ctx get/set), the debounced
local-backup kick (`ctx.scheduleTakeoffBackup`; the writer moves in Stage 3),
the envelope builders (wired to a dozen later-stage lets), and
`resetLocalSessionState`/`resetAutosaveDegradedState` (orchestrators). The
undo/redo machinery that shared the old dirty-tracking section got its own
honest `// SECTION: Undo/redo stacks` marker (it was never sync).
save-engine.js gained its own eslint group (constants + save-utils globals);
save-engine.test.js grew to 13 tests, now asserting against the engine's own
log (Stage 1's ctx-spy assertions were rewritten accordingly).

---

## refactor(save-engine): Stage 1 — the createSaveEngine(ctx) seam

First stage of the staged save/sync-engine extraction (the endgame after the
modal-ladder splits #25–#33). A feature-file split can't work for the engine
(feature files load after app.js, but boot needs the engine, and its ~48
reassigned `let`s are written from both sides), so the shape is the *other*
proven pattern scaled up: **[save-engine.js](save-engine.js)** as a classic
script in the pre-app.js slot exporting `createSaveEngine(ctx)`. app.js
instantiates it once near the top of its IIFE, passing accessors/callbacks
that resolve live values at call time (`getState`, `getSupabase`,
`isSupabaseEnabled`, `withTimeout`, `pushSaveEvent`, `saveDebugLog`,
`probeCheckoutLock`, `handleBackgroundCheckoutExpired`, `isAutoSaveSuspended`,
`getLastCheckoutRefreshAt`), and keeps **same-named thin wrappers** so every
call site, the App registry, and the `window.*` contracts stay frozen.

Stage 1 proves the seam on the two leaf clusters: `[sync] Global force
reload` (check + reload + the pending-stamp commit listener, installed via
`saveEngine.installGlobalReloadStampCommit()` at load + the banner) and
`[sync] Checkout keep-alive` (the visible-tab lock probe). Their `[sync]`
markers stay in app.js heading the wrappers, so `rg "SECTION: \[sync\]"`
still finds the whole subsystem. New
[save-engine.test.js](save-engine.test.js) gives the engine its first Node
unit coverage via a fully stubbed ctx (keep-alive skip ladder + expiry
routing; force-reload decision incl. the pending-stamp write). Groundwork
laid beforehand (same day): the Stage 0 smoke spec, dev-auth for the cloud
battery (suite baseline 120 passed / 1 known-red), and a telemetry baseline
envelope.

---

## perf: large-plan responsiveness, phases 1+2 (zoom gestures + page-switch bitmap cache)

**Problem.** On large multi-page plans, zooming lagged with erratic jumps and page switches
took seconds. Two root causes: (1) the wheel-zoom rAF and zoom-rail drag ran the full
`updateUI()` **every frame**, and `updateUI()` rebuilds every sidebar list with
O(all annotations across all pages) length math (16–31ms/call measured on a seeded 40-page
project — frames blew the 16ms budget, wheel deltas accumulated, the zoom lurched); (2) every
page switch re-rasterized the whole sheet from scratch via pdf.js, and rapid flips serialized
full renders of every intermediate page.

**Phase 1 — zoom gestures never run the full updateUI:**

- New `syncZoomIndicators()` (zoom-% readout + rail-thumb sync only): the wheel rAF, pinch
  rAF, and zoom-rail drag use it per frame; the full `updateUI()` still runs exactly once at
  the debounced gesture-end commit. Published as `App.syncZoomIndicators` for
  [features/zoom-rail.js](features/zoom-rail.js).
- `updateUI()` win A: new `getPipeToolingHasData()` (report.js, on `window`) replaces the
  `getPipeToolingSummary().length > 0` existence check — same counts-or-lines rule, but
  short-circuits at the first hit instead of building the whole summary per updateUI call.
- `updateUI()` win B: `getActiveCanvas`/`getActiveAnnotations` accept an optional `pageIdx`
  hint (validated, `indexOf` fallback) so the all-pages loops in the sidebar renderers and
  report walkers stop paying an O(pages) `indexOf` per page — removing the O(pages²) factor.
- Measured after: per-frame gesture work ~0ms (was 16–31ms). Regression:
  [zoom-no-updateui-during-gesture.spec.js](zoom-no-updateui-during-gesture.spec.js)
  (sidebar sentinel survives the gesture; `#zoomPct` tracks per frame; exactly one
  `updateUI()` at the commit).

**Phase 2 — PDF render bitmap cache:**

- New `// SECTION: PDF render bitmap cache`: an LRU (max 4) of rendered-page `ImageBitmap`s
  keyed by the **self-validating** tuple (pdfPage proxy identity + rotation + zoom +
  effDpr) — automatically invalidated by page deletes, prepare-pdf's `pdfPage` rebinds,
  undo's in-place rotation writes, wrapper resizes, and `renderAreaSafety`/caps changes.
  Area-capped per entry at min(0.15 × maxArea × safety, 5MP) so deep-zoom giants are never
  cached (worst-case retention ~20MB); every evict/drop/clear `close()`s the bitmap; a
  generation counter makes async inserts self-discard across clears. Entries are snapshotted
  from the offscreen pre-free, post read-back guard (never a blank), using a key tuple
  **captured at render start** so a cancel-lost race can't poison the cache (the same
  capture fixed a pre-existing hole where a mid-gesture completion set `lastRenderedZoom`
  from live state and made `commitWheelZoom` skip its crisp re-render).
- `renderPdf` cache-hit fast path: synchronous blit (no pdf.js), with a blank read-back
  mirroring the full path's pressure response (drop + clear + ratchet + re-enter).
- Rapid-flip cancellation: the in-flight guard now `cancel()`s the running render task
  (double-cancel guarded), landing in the existing `RenderingCancelledException` handling.
- Stale-blit preview: switching to a page cached at a different zoom paints it scaled
  immediately; the crisp render replaces it.
- Idle prefetch (250ms after a settled render) rasters `currentPage±1` at predicted fit
  zoom into the cache via a dedicated scratch canvas; skipped under memory pressure/hidden
  tab; cancelled by any `renderPdf` entry and by wheel/touchstart/pointerdown (pdf.js runs
  operator lists in main-thread chunks — speculation must never jank a gesture).
- Cache clears are wired at every `state.pages` rebuild / `pdfPage` rebind site (app.js ×7,
  features/prepare-pdf.js both branches, features/load-project.js ×3 via the new
  `App.clearPdfBitmapCache`) plus the ratchet branch. Debug seams:
  `App.__pdfBitmapCacheStats`, `App.__pdfBitmapCacheDump`.
- Measured (40-page synthetic): cold switch 64ms raster; revisit 6ms blit; prefetched
  neighbor first visit 12ms blit. On real dense sheets cold is seconds, so hits are the
  difference between instant and unusable. Regression:
  [page-switch-cache.spec.js](page-switch-cache.spec.js).

---

## fix(auth): INITIAL_SESSION no-session event wiped view-link projects

**Problem.** Share/view links (`/app/?t=<token>`) loaded the project and then went black on any
device with **no signed-in Supabase session** (fresh phones being the common case — "works on my
desktop, not on my phone"). `initViewOnlyMode` finished loading the project, then `initSupabaseAuth`
subscribed `onAuthStateChange`, and supabase-js v2 fires an immediate `INITIAL_SESSION` event on
subscription. With no session that event fell into the signed-out branch, whose per-user data
hygiene called `resetLocalSessionState()` unconditionally — wiping `state.pages` /
`currentProjectId` / `loadedViaViewLink` milliseconds after the view project loaded. Signed-in
browsers took the session branch instead, which is why desktop appeared fine. The same
unconditional wipe could also clobber a signed-out local session's restored backup at boot.

**Fix.** The signed-out branch wipes only on a **real** sign-out — `hadSession` (a user id existed
in this tab) — and never in a view-link tab (`state.loadedViaViewLink`), whose project access rides
on the token + email gate, not the session. `broadcastSignOut()` keeps its existing `hadSession`
gate. Diagnosed by tracing `state.pages`/`state.zoom` writes on the live link: pages went
`0 → 1 → 0` 13ms after `fitZoom`, stacked under the auth callback.

---

## feat(scale): "verify your scale" advisory + check mode

**Problem.** A preset / custom architectural scale is an assumption (the PDF is printed to true
scale), and even the sheet-size correction is a best guess — nothing prompted the user to confirm
it, so a wrong scale silently propagated into every length tally.

**Fix.** Two additions to the Set Scale modal, over the existing two-point pick flow:

- **Advisory** — a persistent **blue** `#scaleVerifyAdvisory` banner atop `#scalePresetsPanel`
  (covers presets + the custom row, which share the panel), calmer than the yellow sheet warning.
  Its **Verify by measuring two points** button (`startScaleCheck`) reuses the two-point pick flow
  (all input paths — mouse, touch, aim-loupe — funnel through the one `handleCanvasClick`
  `TOOL.SCALE` branch), gated by a new `state.scaleCheckMode` flag.
- **Check mode** — after the two points, `openScaleModal` routes to `#scaleCheckPanel`; the user
  enters the line's **known** length and **Check** calls the pure `scaleCheckDelta(distPts, scale,
  knownVal, knownUnit)` ([geometry.js](geometry.js)) → `{ reading, deltaPct }`, showing Expected
  vs "current scale reads" + the **% error** (green < 1%, yellow otherwise). **Keep current scale**
  leaves the preset; **Use measured** recalibrates via the shared `applyTwoPointScale` (extracted
  from `#scaleSet`, stamps a `refLine`). A brief **post-apply toast** fires whenever a preset/custom
  scale is set.

`resetScaleCheckMode` (published on `App`) unwinds the flag from every modal exit and the two
Escape-key `TOOL.SCALE` branches in app.js. Registry gains `App.scaleCheckDelta` /
`App.convertUnitValue` / `App.formatFeetInchesFromVal` / `App.resetScaleCheckMode`. Tests:
`scaleCheckDelta` cases (exact → 0%, 2× → 100%, cross-unit) in [geometry.test.js](geometry.test.js).

---

## fix(scale): sheet-size correction for compressed / re-boxed PDFs

**Problem.** Annotations are stored in PDF points and real lengths are
`geometricPdfPts / pixelsPerUnit`. The architectural presets ([constants.js](constants.js)
`SCALE_PRESETS`) and the custom dialog hard-code `pixelsPerUnit = fractionInches * 72 / feet`,
which only holds when the PDF page's point space equals the true physical sheet size
(72 pt = 1 real inch of paper). When a PDF is "compressed" / re-boxed / rasterized-and-rescaled,
the page MediaBox shrinks while still depicting a `1/4"=1'` drawing, so the preset is off by the
rescale ratio (a half-size page reports a 10 ft wall as 5 ft). Two-point "Select on PDF"
calibration (`pixelsPerUnit = ptDist/realLength`, no `72`) was the only immune method.

**Fix (three layered surfaces over one page-size analysis):**

- **Detect & warn (A).** [geometry.js](geometry.js) gains the pure `STANDARD_SHEETS` table
  (ANSI A–E, ARCH A–E + E1, ISO A0–A4, edges in points) and `analyzeSheet(w, h)` →
  `{ isStandard, matchedSheet, bestGuessSheet, candidates }` (orientation-normalized; standard =
  within ~3% of a real sheet; otherwise aspect-ratio candidates within ~2%, ties → larger sheet).
  app.js wraps it as `getPageSheetAnalysis(pageIdx)` (unrotated viewport dims) and publishes it
  + `STANDARD_SHEETS` + `sheetCorrectionFactor` on the `App` registry. On the presets tab in
  page-scale mode, a non-standard page shows the `#scaleSheetWarning` banner.
- **Correct (B).** `sheetCorrectionFactor(w, h, sheet) = actualLongEdge / sheetLongEdge`.
  `features/scale.js` multiplies the preset/custom `pixelsPerUnit` by it and stamps
  `scale.sheetSize` / `scale.correctionFactor` / a label suffix. **Page scale only** — the zone
  early-return in `applyScaleObjectToZoneOrPage` is untouched, and two-point is untouched. The
  picker (`#scaleSheetSelect`) defaults to the best guess and can override or disable. A
  standard-size page applies `correctionFactor` 1 with no banner (behavior byte-for-byte
  unchanged).
- **Verify (C).** `renderAnnotations` draws a synthetic dashed scale bar (round real length, ends
  + label) for preset/custom scales that lack a two-point `refLine`, reusing the existing
  `state.showScaleRefLine` toggle — a passive visual check and the backstop when a compression
  lands exactly on another standard size (e.g. half-size ARCH D == ARCH B).

New `scale` sub-fields auto-survive all persistence paths (cloud / IndexedDB / export / undo —
spread/JSON, no sub-field whitelist). Tests: `analyzeSheet` / `sheetCorrectionFactor` cases in
[geometry.test.js](geometry.test.js).

---

## Sync hardening

### PR 1 — Abortable timeouts, backoff, and the sync-paused banner

- `withTimeout(promiseOrFactory, ms, label)` now accepts either a plain promise
  (legacy) or a `(signal) => promise` factory, and exposes `.controller` on the
  returned promise. The 7 Postgrest write call sites in `performAutoSave`
  (update + insert) and `performSaveProjectToCloud` (5 update/insert sites) use
  the factory form with `.abortSignal(signal)`, so the underlying fetch is
  aborted when the timer fires — freeing dead HTTP/2 sockets the browser would
  otherwise reuse.
- Autosave update timeout dropped from 30s to `AUTOSAVE_TIMEOUT_MS` (15s); manual
  save timeouts remain 30s / 60s.
- `performAutoSave` captures `inFlightAutoSaveController` per request and nulls it
  in the outer `finally`.
- `noteAutoSaveOutcome(ok, err)` tracks `consecutiveAutoSaveFailures` /
  `firstAutoSaveFailureAt` / `nextAutoSaveAttemptAt`, applies capped backoff
  `AUTOSAVE_BACKOFF_LEVELS_MS = [5000, 15000, 30000, 60000]`, shows
  `#syncPausedBanner` at `AUTOSAVE_BANNER_THRESHOLD = 3`, and emits
  `autosave_recovered` (`{failures, durationMs}`) on first success after a failure
  run.
- The autosave interval gates with `if (Date.now() < nextAutoSaveAttemptAt) return;`
  (logs `autosave.skip / reason: backoff` when debug enabled).
- `#syncPausedBanner` (above the status bar) reads "Cloud sync paused - your work
  is saved locally. Reconnecting..."; `#syncPausedBannerRetry` -> `retrySyncNow()`
  (aborts `inFlightAutoSaveController`, resets `nextAutoSaveAttemptAt = 0`, sets
  `autoSaveDirty = true`, refreshes the session, emits `manual_sync_retry`).
- `visibilitychange -> hidden` aborts `inFlightAutoSaveController` unconditionally
  before the fire-and-forget pre-close save so the next save opens a fresh socket.
  Both abort sites set `autoSaveAbortReason` (`'user_retry'` / `'hidden'`); the
  `performAutoSave` catch detects the flag and suppresses the failure path (no
  failure-count bump, no backoff, no `autosave_err`, no yellow bell).

### PR 2 — Recovery probe, milestones, latency tracking

- `runRecoveryProbe(trigger)` fires fire-and-forget at the 5th consecutive failure
  (`AUTOSAVE_RECOVERY_THRESHOLD`) and on every `window.online` event when
  `consecutiveAutoSaveFailures > 0`. It refreshes the JWT via
  `supabase.auth.getSession()` then issues a raw
  `fetch(SUPABASE_URL + '/rest/v1/projects?select=id&limit=1', {cache:'no-store', signal, headers:{apikey, Authorization}})`
  with a 5s `AbortController` timeout (`AUTOSAVE_RECOVERY_TIMEOUT_MS`), bypassing
  the supabase-js connection pool so a dead H/2 socket gets replaced.
- Success resets `nextAutoSaveAttemptAt = 0` but leaves `consecutiveAutoSaveFailures`
  and the banner intact (a real save success drives those via
  `noteAutoSaveOutcome(true)`).
- `recoveryProbeInFlight` re-entrancy flag; `recoveryProbeFiredForFailureCount`
  per-failure-run dedupe; emits `autosave_recovery_probe` / `_ok` / `_err`.
- Milestone events `autosave_failing_3` / `_5` / `_10` fire once per failure run
  (dedupe `autosaveMilestoneFiredAt`, reset in `noteAutoSaveOutcome(true)`).
- `captureNetworkInfoDetail()` attaches `{effectiveType, downlink, rtt, saveData}`
  when `navigator.connection` exists (Chromium only).
- P8 latency: `recordAutosaveLatency(updMs)` after each `projects.update`; samples
  capped at `AUTOSAVE_SLOW_WINDOW = 20`; emits `autosave_slow` `{p95, n, latest}`
  when `p95 > AUTOSAVE_SLOW_MS = 1000` after `AUTOSAVE_SLOW_MIN_SAMPLES = 10`,
  debounced by `AUTOSAVE_SLOW_DEBOUNCE_MS = 60000`.

### PR 3 — Self-sufficient telemetry, snapshots, client recycle, raw-fetch fallback

- Every autosave/manual-save/turn-in event funnels through `autosaveEventDetail(extra)`
  so the exported envelope is self-sufficient (always-on `failures`, `online`,
  `msSinceLastSuccess`, `network`, plus per-event `runId`/`elapsedMs`/`attempt`/
  `phase`/`usedRawFetch`/`opMs`/`storageInfoStatus`/`storageInfoMs`/`code`/`status`/
  `name`).
- Previously verbose-only debug logs now emit always-on `pushSaveEvent` siblings:
  `autosave_storage_info_err` / `_skipped`, `autosave_request_start` / `_end`.
- `dirty` events carry `dirtyForMs`; on the first `markProjectDirty` transition
  `dirtyStartedAt` stamps so the 5s interval triggers `writeSaveLogsSnapshot('dirty_10min')`
  once when dirty for `DIRTY_SNAPSHOT_THRESHOLD_MS` (10 min), gated by
  `envelopeSnapshotDirtyStamp` (reset on `autosave_ok`).
- IDB bumped to version 5 with a `save_logs_snapshots` store
  (`SAVE_LOGS_SNAPSHOT_STORE`, cap `SAVE_LOGS_SNAPSHOT_MAX_ENTRIES = 10`) written
  by `writeSaveLogsSnapshot(reason)` and read by `readSaveLogsSnapshots(limit=5)`.
  `buildSaveLogsEnvelopeWithSnapshots()` (async) is what the Save Status modal
  Export/Copy buttons use; it attaches `autoSnapshotEnvelopes` so a tab reloaded
  between an incident and the user opening the modal keeps the failure timeline.
- `runRecoveryProbe` chains into `runRecoveryProbeAndMaybeRecycle(trigger)`: on
  raw-probe OK it runs `runSupabaseClientProbe(trigger)`
  (`supabase.from('projects').select('id').limit(1)`, `CLIENT_PROBE_TIMEOUT_MS = 5000`,
  `clientProbeInFlightGuard`); on client-probe failure it calls
  `recreateSupabaseClient(reason)` (`removeAllChannels()`, fresh `createClient`,
  `setSession`, re-subscribe checkout channel) — gated by `clientRecycleInFlight`
  and `CLIENT_RECYCLE_COOLDOWN_MS = 30000`; emits `autosave_client_recycled` / `_err`.
- `STORAGE_INFO_TIMEOUT_MS = 3000` (down from 10s); storage.info skipped while
  `consecutiveAutoSaveFailures > 0` or after a per-call failure flag
  (`autosave_storage_info_skipped` with `reason`).
- Raw-fetch fallback for `projects.update`: `rawProjectsUpdate(projectId, payload, signal)`
  PATCHes `/rest/v1/projects?id=eq.X` (apikey + Bearer + `Prefer: return=minimal`,
  `cache:'no-store'`); engages at `failures >= 3` or after an in-run supabase-js
  update timeout. Same gating in `performSaveProjectToCloud`'s no-PDF update.
- Raw-fetch fallback for Turn In: `rawCheckInProject(projectId, signal)` POSTs
  `/rest/v1/rpc/check_in_project`; `doTurnIn` enables it at `failures >= 3` or as the
  second attempt; preserves `updateServerClockFromRpc` and the `alreadyReleased`
  regex.
- `doTurnIn` tracks `stageStartedAt` so each `progress(stage, label)` emits a
  matching `turn_in_phase_done` `{stage, durationMs, elapsedMs}`; `turn_in_ok` /
  `turn_in_err` carry `usedRawFetchForCheckIn`.

### PR 4 — Checkout expired recovery UX

- When a Turn In click returns `CHECKOUT_EXPIRED`, instead of a one-shot toast the
  client opens `#checkoutExpiredRecoveryModal` (z-index 220). Helpers:
  `openCheckoutExpiredRecoveryModal({trigger})`, `closeCheckoutExpiredRecoveryModal()`,
  and sub-modes via `applyCheckoutExpiredRecoveryMode('default' | 'someone_else' | 'error', ctx)`.
- Primary **Re-check out and save** -> `reCheckOutAfterExpiry(trigger)` calls
  `check_out_project` (8s `withTimeout`); on success `clearCheckoutExpiredAttention()`,
  set self as holder, fire-and-forget `performAutoSave('checkout_recovered')`; on RPC
  failure `refreshProjectPermissions()` then swap to "someone else is editing" or
  error mode.
- Secondary **Export local backup** re-clicks `#exportBtn`. Tertiary **Discard
  local edits and reload** confirms, gates on `!saveInProgress && !turnInInProgress`,
  clears `autoSaveDirty`, `takeoffBackupDelete(currentProjectId)`, emits
  `checkout_recover_discarded`, reloads.
- `doTurnInAndHandleResult` short-circuits to the modal when
  `checkoutExpiredNeedsAttention` is already set (`turn_in_short_circuit_expired`).
- The header `headerEditStatusBanner` and `sidebarCheckoutBanner` add a fourth
  state `edit-status-expired` (yellow, pulsing) labeled "Edit session expired —
  Re-check out"; `handleEditStatusBannerClick` routes to the recovery modal. The
  Save Status modal renders `#saveStatusExpiredCallout` while expired.
- Events: `checkout_recovered`, `checkout_recover_blocked`, `checkout_recover_err`,
  `checkout_recover_discarded`, `turn_in_short_circuit_expired`. Expiry-age via
  `computeCheckoutExpiryAgeMs()`; `checkoutExpiredRecoveryInFlight` dedupes presses.

### PR 5 — Silent self-heal (auto-recheckout) layered under the modal

- `handleBackgroundCheckoutExpired(trigger)` is the single wrapper for all
  background `CHECKOUT_EXPIRED` detections (autosave loop, `visibilitychange ->
  visible` post-probe, `checkoutKeepalive`). It sets `checkoutExpiredNeedsAttention`
  + `suspendAutoSaveUntilCheckout`, emits `checkout_expired {trigger}`, calls
  `tryAutoRecheckoutIfAllowed`, and only falls back to the one-shot toast when
  auto-recovery is blocked. (Explicit user paths still open the modal directly.)
- `tryAutoRecheckoutIfAllowed(trigger)` gated by `AUTO_RECHECKOUT_MAX_PER_PROJECT = 3`
  (`autoRecheckoutCountByProject`), `AUTO_RECHECKOUT_MIN_GAP_MS = 5000`, and
  `state.canCheckOut === true` after a fresh `refreshProjectPermissions()`. Emits
  `auto_recheckout_attempt` / `_ok` / `_blocked {reason}` / `_err`.
- `reCheckOutAfterExpiry(trigger, opts)` takes `{silent:true}` so the auto path
  suppresses the "Re-checked out..." toast.
- `resetAutoRecheckoutCounter(projectId)` on sign-out, Close Project, and explicit
  user check-out.
- `projects.insert` always uses raw fetch — `rawProjectsInsert(payload, signal)`
  (POST `/rest/v1/projects`, `Prefer: return=representation`). All three insert
  sites bypass supabase-js and emit the raw-fetch events.
- Every project teardown/switch site calls `clearCheckoutExpiredAttention()` so
  expiry state cannot leak from project A to B in the same tab.
- `performAutoSave` adds a suspend gate at entry: when
  `suspendAutoSaveUntilCheckout && externalRunId !== 'checkout_recovered'` it returns
  `{ok:false, error:{code:'CHECKOUT_EXPIRED'}}`.
- The autosave new-project insert path now mirrors the manual-save insert sites
  (subscribe to checkout changes + hydrate owner/viewer/canCheckOut).
- `saveBeforeLoadSave`'s CHECKOUT_EXPIRED branch mirrors `doTurnInAndHandleResult`.

### PR 6 — Sign-out teardown foundation

- `resetLocalSessionState({keepArtboard})` clears pages, project ids, PDF buffers,
  dirty/save/turnIn flags, undo stacks, pending canvas/copy state, checkout fields,
  and calls `resetAutosaveDegradedState()` (resets all the degraded-mode counters,
  latency samples, snapshot stamps, client-recycle state, hides `#syncPausedBanner`)
  plus clears `saveStatusLog`, user-activity caches, auto-recheckout maps,
  warn-flags, and `clearCheckoutExpiredAttention()`.
- `SIGNED_OUT` -> `resetLocalSessionState()` (default `keepArtboard:false`);
  `settingsCloseProject` -> `resetLocalSessionState({keepArtboard:true})`.
- `lastAuthUserId` tracks the signed-in user id; `TOKEN_REFRESHED` runs full reset +
  re-hydration when `session.user.id !== lastAuthUserId` (`auth_user_changed_on_refresh`).
- `BroadcastChannel('clickcount-auth')` posts `{kind:'signed_out'}`; other tabs run
  `handleCrossTabSignOut` (via channel or `clickcount-signout-broadcast` localStorage
  fallback) -> `cross_tab_signout`.
- `checkInCurrentProjectIfHeld` wraps `check_in_project` in `withTimeout(..., CHECK_IN_TIMEOUT_MS)`
  and swallows timeouts (`signout_checkin_timeout`) so a stuck RPC never blocks
  `signOut()`.

### PR 7 — Cross-user data hygiene

- `takeoffBackupGet(projectId, currentUserId)` checks `entry.userId`; on mismatch
  logs `takeoffBackup.user_mismatch`, deletes the entry, returns null. All callers
  pass `state.supabaseSession?.user?.id`.
- Custom-icons IndexedDB key is per-user: `customIconsCurrentKey()` returns
  `customIcons_${userId}` when signed in (legacy `'user'` only when no session);
  first read migrates the legacy entry (`customIcons.migrated_to_per_user`).
  `resetLocalSessionState({keepArtboard:false})` clears `customIconsCache`.
- `refreshProjectPermissions` when `!proj` after a successful RPC flips to viewer +
  suspends autosave + toasts "You no longer have access to this project."
  (`permissions_project_missing`).
- Boot-time last-session restore tags `PGRST116`/denied/permission errors as
  `projectAccessDenied` and wipes both `clickcount-last-project` and the IDB takeoff
  backup (`last_session_restore_skip_inaccessible`).

### PR 8 — Dirty-flag correctness

- `dirtyGeneration` counter, incremented by every `markProjectDirty()`.
  `performAutoSave` and `performSaveProjectToCloud` capture
  `genAtEntry = dirtyGeneration` at the top, clear `autoSaveDirty = false` inside the
  save, and on success set `autoSaveDirty = (dirtyGeneration !== genAtEntry)` so edits
  typed during a save are not lost. On failure restore `autoSaveDirty = true` (manual
  save OR-s with `wasDirty`). The autosave interval, `doTurnIn`, and
  `saveBeforeLoadSave` no longer pre-clear `autoSaveDirty`.
- `reCheckOutAfterExpiry` awaits the recovery save via `inFlightRecoverySavePromise`;
  `doTurnIn` `Promise.race`-waits up to 8s on it before starting.
- `refreshProjectPermissions` retries `list_accessible_projects` once (500ms backoff)
  and emits `refresh_permissions_err` instead of corrupting checkout state.
- Force-turn-in flush skips `performAutoSave()` when `suspendAutoSaveUntilCheckout`
  (`force_turn_in_flush_skipped_suspended`).

### PR 9 — Manual-save expiry parity

- Manual Save's `confirmedExpired` branch stops flipping `state.isViewer` /
  `canCheckOut` locally; instead `await handleBackgroundCheckoutExpired('manual_save')`
  + `refreshProjectPermissions()`, and if not silently recovered, opens
  `openCheckoutExpiredRecoveryModal({trigger:'manual_save'})` — matching Turn In and
  `saveBeforeLoadSave`.
- `handleBackgroundCheckoutExpired` reentrancy-guarded by
  `backgroundCheckoutExpiredInFlight` so concurrent detections produce one event and
  one modal.
- `markProjectDirty`'s `refresh_checkout_activity` call gated on
  `!suspendAutoSaveUntilCheckout && !checkoutExpiredNeedsAttention` so edits in an
  expired state never extend the server lock.
- `tryAutoRecheckoutIfAllowed` no longer increments the cap before the RPC; transient
  errors do not consume the cap.
- Admin force turn-in success (`settingsForceCheckIn`, `forceCheckInProjectFromManage`)
  calls `clearCheckoutExpiredAttention()` + `resetAutoRecheckoutCounter`.

### PR 10 — Save-path failure safety

- `performSaveProjectToCloud` with-PDF new-project flow defers state hydration until
  after the PDF upload AND `projects.update` succeed; it captures
  `orphanProjectIdForCleanup` + `pendingNewProjectHydration` and, on failure between
  insert and update, deletes the orphan row (`manual_save_orphan_cleanup_ok` / `_err`).
- Centralized `assertPdfWithinLimit(bytes, context)` (50MB ceiling, emits
  `pdf_size_exceeded`); called from `commitPreparePdfToState` and before
  `storage.upload`.
- `writeTakeoffBackupToIndexedDB` gated by `takeoffBackupWriteInFlight` so concurrent
  callers reuse the in-flight write (`takeoff_backup_skip_inflight`);
  `writeTakeoffStateBackup` awaits an in-flight backup instead of starting a second.

### PR 11 — Boot + view-link ordering

- Boot order: `initSupabaseAuth()` runs BEFORE `takeoffBackupGet('local', uid)` +
  `applyTakeoffBackupToState`, so cross-user takeoff data never flashes before auth
  resolves. Legacy `localStorage.takeoff-state` is filtered by `userId`
  (`takeoff_backup_skip_other_user`).
- `initViewOnlyMode` follows up with `initSupabaseAuth()` so view-link tabs see the
  session (`view_link_session_attached`); forces viewer/canCheckOut/loadedViaViewLink.
- `doGlobalReloadNow` writes a `clickcount-pending-global-reload` stamp; the real
  `GLOBAL_RELOAD_STAMP_KEY` commits only after `load`/`pageshow` confirms the reload
  (`global_reload_committed`), so a blocked reload retries next time.

### PR 12 — Wedged-supabase-js recovery

- `isTransientSaveError` regex widened to match `withTimeout`'s own
  "… timed out after Ns" messages plus `AbortError` / `ECONNRESET` /
  `connection closed` / `socket`, so the once-only retry in `doTurnIn`,
  `performAutoSave`, and `performSaveProjectToCloud` actually fires on its own
  timeouts.
- The five raw-fetch-OK sites fire-and-forget
  `runRecoveryProbeAndMaybeRecycle('raw_fetch_rescue')` when
  `consecutiveAutoSaveFailures > 0 && !clientRecycleInFlight`, so a session where
  raw-fetch papered over a wedged supabase-js client now actively probes + recycles.
- `lastSupabaseJsFailureAt` stamps from any supabase-js error path
  (`noteSupabaseJsFailure(context, err)`, `sbjs_failure_recorded`). `doTurnIn`
  consumes it as `sbJsRecentlyBad = now - lastSupabaseJsFailureAt < 5min` and ORs it
  into `looksStale` and `useRawForCheckIn` (attempt 0 bypasses the wedged client);
  emits `turn_in_raw_fetch_engaged_proactively`.
- The `doTurnIn` catch treats any `/timed?\s*out/i` as always-retryable (belt and
  suspenders); retry event carries `viaTimedOutCatch:true`.
- `recreateSupabaseClient` skip paths emit `client_recycle_skipped_inflight` /
  `client_recycle_skipped_cooldown`.
- `noteAutoSaveOutcome` recycle gate lowered to fire from `failures >= 3` (per-level
  dedupe), `trigger` `'failure_threshold_early'` at 3-4 / `'failure_threshold'` at >=5;
  `CLIENT_RECYCLE_COOLDOWN_MS = 30000` prevents storms.
- `inFlightAutoSavePromise` created at `performAutoSave` entry; `doTurnIn` bounded
  `Promise.race([inFlightAutoSavePromise, sleep(3000)])` between the optional
  pre-checkin save and `release_lock` so a concurrent autosave finishes (or times
  out) before `check_in_project` competes for the same socket
  (`turn_in_await_inflight_autosave`).
- `CHECK_IN_TIMEOUT_MS` raised 8000 -> 10000 ms.
- Localhost-only `IS_DEV_HOST` block adds `console.assert` self-tests for
  `isTransientSaveError` so the regex regression cannot reappear silently.

### PR 13 — Large-PDF upload: size-aware, abortable, verify-backed (Phase C)

- Root cause from a user's exported save logs (cross-referenced with the
  project's Supabase storage logs): a ~24 MB first-PDF upload hit the fixed 60s
  `withTimeout` on `supabase.storage.from('pdfs').upload(...)`, the once-only
  retry doubled it (~140s), and Turn In blocked on `turn_in_blocked_by_save_err`
  — yet the storage logs showed the object actually landing ~4.5 min later (a
  request the client had already abandoned, since the old timeout passed a plain
  promise and never aborted, so retries could stack a second concurrent upload).
- `pdfUploadTimeoutMs(bytes, opts)` (pure, in [save-utils.js](save-utils.js))
  sizes the upload timeout from the byte count at an assumed conservative uplink
  (`PDF_UPLOAD_ASSUMED_BPS`), floored at `PDF_UPLOAD_TIMEOUT_BASE_MS` (60s) and
  clamped to `PDF_UPLOAD_TIMEOUT_MAX_MS` (8 min). 24 MB now budgets ~4.3 min.
- storage-js `upload()` does not accept an `AbortSignal` (only `list`/`download`
  take `FetchParameters`), so the standard path cannot cancel an in-flight
  request; the size-aware timeout only bounds how long the client *waits*, and
  `confirmPdfUploaded` reconciles a request that completed server-side after the
  wait. Genuine cancellation (and resume) for large PDFs comes from the
  resumable/TUS path in PR 14, not from the standard upload.
- `uploadPdfToStorage()` wraps the upload with a **verify-after-timeout** safety
  net: on a transient failure it polls `confirmPdfUploaded()` (storage `.info()`,
  `PDF_UPLOAD_VERIFY_ATTEMPTS` × `PDF_UPLOAD_VERIFY_GAP_MS`) and, if the object
  is present with the expected byte size, treats the save as succeeded (computing
  `pdf_hash` from the local buffer) rather than re-uploading. Emits
  `pdf_upload_verified_after_timeout`.
- Autosave throttling: `uploadLocalPdfToCloudIfNeeded('autosave_tick')` keeps
  uploading large first-PDFs in the background (so a PDF opened via "Open" without
  an explicit Save/Turn In still reaches the cloud), but a *failed* large upload
  now backs off `PDF_ONESHOT_LARGE_BACKOFF_MS` (5 min) instead of 30s. Combined
  with the `pdfOneShotUploadInFlight` guard (no overlapping ticks), the resumable
  path (PR 14, resumes rather than restarts), and the size-aware timeout, this
  removes the tight 5s retry loop that stranded William's 24 MB PDF without
  stranding the PDF for autosave-only sessions.
- New unit coverage: `pdfUploadTimeoutMs` (save-utils.test.js) + the timeout-budget
  invariants (constants.test.js).

### PR 14 — Resumable (TUS) PDF upload + progress + cross-reload resume (Phase D)

- Large PDFs (`> PDF_RESUMABLE_THRESHOLD_BYTES`, default 8 MB) now upload via the
  resumable/TUS protocol against Supabase Storage's
  `/storage/v1/upload/resumable` endpoint (chunked at the required 6 MB), instead
  of a single PUT. `tus-js-client` is loaded via CDN ([index.html](index.html));
  smaller PDFs keep the Phase C standard path.
- `uploadPdfResumable(storagePath, blob, { fingerprint, onProgress, signal })`
  wraps `tus.Upload` with `authorization`/`apikey`/`x-upsert` headers and
  `bucketName`/`objectName`/`contentType` metadata; `uploadPdfToStorage()` routes
  by size and still runs the `confirmPdfUploaded()` verify net on any failure.
- Determinate progress: byte progress flows through a module-level
  `onPdfUploadProgress` sink into the manual-save status line ("Uploading PDF…
  NN%") and the Turn In banner, fixing the "feels stuck" perception on slow links.
- Cross-reload resume: an interrupted upload resumes from the last acked chunk
  after a page reload. tus's `UrlStorage` is backed by a new IndexedDB store
  `pdf_upload_resume` (DB `clickcount-pdf-cache` bumped v5 -> v6, now 9 stores;
  helpers `idbPdfUploadResume*` in [idb.js](idb.js)), keyed by a
  project-id + content-hash fingerprint so a resume never attaches to a stale
  partial upload of different PDF content; entries are cleared on success.
- New coverage: the `pdf_upload_resume` store round-trip ([idb.test.js](idb.test.js))
  and a non-cloud Playwright smoke ([pdf-upload.spec.js](pdf-upload.spec.js))
  asserting the tus CDN library loads and the resume store round-trips in a real
  browser. The large-file resumable upload itself needs a signed-in cloud session
  + slow link, so it stays a manual smoke.

---

## Other notable historical detail

- **Checkout server time / clock skew** — `check_out_project` and
  `refresh_checkout_activity` return `server_now` + `checked_out_at` (migration 038);
  the client tracks `serverClockOffsetMs` via `updateServerClockFromRpc` and uses
  `serverNowMs()` for all expiry math, so client clock skew never produces false
  "edit session expired" toasts. Migration 040 extends `check_in_project` /
  `force_check_in_project` to return `server_now` too. Migration 039 adds a BEFORE
  UPDATE trigger so `projects.updated_at` is server-set, removing multi-tab staleness
  races against IDB backups.
- **Checkout realtime channel** — `subscribeToProjectCheckoutChanges` is async, gates
  every callback on a captured `projectsCheckoutGeneration` token (rapid project
  switches cannot leak channels), uses capped backoff reconnect
  (`PROJECTS_CHECKOUT_RECONNECT_BACKOFF_MS` = 1s/3s/10s/30s), and forces one
  `refreshProjectPermissions` on `SUBSCRIBED`.
- **Save Status verbose mode** — `localStorage.clickcount-debug-save` (via
  `setSaveDebugEnabled`) tees `saveDebugLog` into `saveStatusLog` as kind `debug`
  (4 KB cap) and extends the rolling window from 5 to 60 minutes.
- **Save Status diagnostic enrichment** — the export envelope
  (`buildSaveLogsEnvelope`, still schema `clickcount-save-logs/v1` — additive) gained
  fields to make user-reported save/sync errors root-causable: `tabSessionId`;
  `timing.sessionExpiresAt`/`secondsToExpiry` (JWT-expiry class on long-open tabs);
  `timing.clientRecycles`/`autosaveLatencyP50`/`P95`/`autosaveLatencyN`/`degradedForMs`/
  `nextAutoSaveAttemptInMs` (surfacing already-computed degradation); `project`
  checkout ownership (`checkedOutBy`/`Email`/`At`/`AgoMs`, `canCheckOut`,
  `projectOwnerId`, `loadedViaViewLink`) and payload sizing
  (`dataJsonBytes`/`pdfBufferBytes`/`nearPdfCap`, computed export-time only);
  `storage` (`navigator.storage.estimate`) + `lastLocalBackup` `{at, ok}`; and
  `visibility` on autosave events. Failed raw-fetch saves attach server
  request-correlation IDs (`serializeSaveError`'s pure sibling
  `extractResponseDiagnostics` -> `requestId`/`cfRay`/`retryAfter`/`serverDate`) at
  `rawProjectsUpdate`/`rawProjectsInsert`/`rawCheckInProject` + the recovery probe.
  Caveat: those response headers are only readable when Supabase sends
  `Access-Control-Expose-Headers` for them, so `requestId` can be null even when one
  exists server-side. Every serialized error now carries a `transient` triage flag
  (`isTransientSaveError`). New pure helpers `extractResponseDiagnostics` /
  `secondsToExpiry` live in `save-utils.js` (unit-tested).
- **Manual-save PDF-mismatch guard** — Save Project modal blocks at a confirm when
  `!includePdf && state.pdfHash !== projects.pdf_hash` (`manual_save_canceled` /
  `manual_save_pdf_mismatch_accepted`), preventing saving new-PDF annotations against
  the old cloud PDF. `performSaveProjectToCloud` best-effort removes the previous
  storage object after a successful PDF replacement (`manual.save.pdf_cleanup_ok` /
  `_err`).
- **Prepare PDF append mode** — `openPreparePdfModal(..., {mode:'append'})` merges the
  trimmed buffer onto `state.pdfBuffer`, appends pages, re-binds `pdfPage` refs to the
  merged document, enforces the 50MB ceiling, and resets `pdfStoragePath` / `pdfHash`
  so the next save re-uploads.

---

## Modularization

A long-running effort to make the codebase more navigable by decomposing the one
monolithic `app.js` IIFE without a build step (the app stays vanilla
HTML/CSS/JS, classic `<script src>` only). `app.js` went from ~16.2k to ~13.7k
lines via two complementary techniques. *Current* structure lives in
[AGENTS.md](AGENTS.md) ("Tech constraints" / "`window.App` registry") and
[ARCHITECTURE.md](ARCHITECTURE.md) ("Files" / "Feature files"); this section is
the history and the rationale behind the patterns.

### Pure-module extraction

Self-contained math/data/format/storage helpers (no `state` / DOM / `window`
dependency) were lifted into standalone classic scripts loaded **before**
`app.js`, each ending in a guarded CommonJS export footer (inert in the browser,
`require()`-able in Node) so a sibling `*.test.js` can unit-test it under
`node --test`. Where a helper needed `state`-derived values, the pure function
took them as arguments and `app.js` kept a same-named **thin wrapper** that
resolves the value and delegates — so call sites (and the `report.js` `window.*`
contract) never changed.

- [geometry.js](geometry.js) — pure math/geometry/parse primitives (`ptDist`,
  `polylineDistance`, `polygonArea`, `distToSegment`, bezier helpers,
  `rotatePoint90CW`, zone locators, `parseRealWorldLength`, `formatAgo`, …).
- [constants.js](constants.js) — module-level constant literals (`TOOL`,
  `SCALE_MODES`, `PLUMBING_DEFAULTS`, `LINE_DEFAULTS`, `COLORS`, `SCALE_PRESETS`,
  the autosave/checkout timing & threshold block, IndexedDB store names + caps,
  Save Status log windows, …).
- [idb.js](idb.js) — the IndexedDB storage layer (`openPdfCacheDb` + the
  context-free `viewCache*` / `pdfCache*` / `takeoffBackup*` / save-logs
  accessors + pure primitives); `app.js` keeps the state/logging-coupled
  `takeoffBackupGet/Put`, `writeSaveLogsSnapshots`, `customIcons*` wrappers.
  Unit-tested with the `fake-indexeddb` devDependency.
- [format.js](format.js) — pure date/time/text formatters for the User Activity
  UI (`formatLastSignIn`, `dateKeyInTimeZone`, `filterUserActivityRows`,
  `renderUserActivityAllUsersTableHtml`, …); the DOM-coupled
  `applyUserActivityFilter` / `populateUserActivityUserSelect` stay in `app.js`.
- [icon-render.js](icon-render.js) — pure icon geometry / render-rule helpers
  (`CUSTOM_ICON_META`, `iconMetaFromList`, `iconViewBoxFromList`,
  `iconRenderVbRule`, `iconSvgHtml`, …); the user-icon-cache-coupled
  `getCustomIconMeta`, `renderIconHtml`, … stay in `app.js` as wrappers that
  inject `getEffectiveCustomIcons()`. Loaded after [icons.js](icons.js).
- [line-metrics.js](line-metrics.js) — pure line length/geometry helpers mined
  from the line-totals region (`getLineGeomPdfPts` and friends), taking
  scale/zone inputs as arguments; `app.js` keeps the `window.*` wrappers
  (`quickLineLength`, `getLineLengthForTotals`, …) consumed by `report.js`.
- [save-utils.js](save-utils.js) — pure save/sync helpers. Started as
  `isTransientSaveError` / `getProjectCounts`; later expanded with
  `serializeSaveError`, `formatSaveStatusErrDetail`, `backoffDelayMs`,
  `computeClockOffsetMs`, and `percentile`, consolidating error-serialization and
  timing math that had been inline in the sync-hardening code.

ESLint's flat config grew per-module global groups so each pure module sees only
its own dependencies' exports as `readonly` (avoiding `no-redeclare`), and the
`app.js` group auto-derives the sibling modules' exports as `readonly` globals.

### `window.App` registry (feature-file splits)

`app.js` is one big IIFE, so code moved to a separate `<script>` can't see its
closure-locals by bare name. The bridge is a `window.App` registry: `app.js`
publishes the shared surface near its tail (`App.state = state;
App.renderPdf = renderPdf; …`), and each `features/<name>.js` is its own IIFE
that reads deps from `App.*` **at call time** and registers its public entry
points back onto `App`. Call sites in `app.js` use deferred arrows
(`() => App.fn()`) so they never capture a binding before the feature file
loads. Feature files load **after** `app.js` and **before** `report.js`.

Patterns that emerged as the harder modals moved out:

- **Publish-only deps** — a helper used widely in `app.js` stays defined there
  and is merely exposed on `App` (only the feature's *own* functions relocate).
- **Getter-accessor** — for engine-owned `let`s that get reassigned
  (`saveStatusLog`, `checkoutExpiredNeedsAttention`, `supabase`), publish a
  getter (`App.getX = () => x;`) so features always read the live value, never a
  stale module-load snapshot.
- **Deferred wrapper** — sloppy-mode hoisted block-scoped functions assigned at
  runtime (e.g. `resetAutoRecheckoutCounter`) are published as
  `App.fn = (...a) => fn(...a)` to defer lookup to call time.
- **Bidirectional / callback registration** — when a moved modal and `app.js`
  call each other, both sides register on `App` (or the feature exposes a
  callback like `App.onGroupModalHidden`).

The 33 feature files in load order, each with a `*.spec.js` Playwright
regression (cloud-gated specs `test.skip` when Supabase secrets are absent).
All but [features/zoom-rail.js](features/zoom-rail.js) are extractions from
app.js; the Zoom Rail was born as a feature file (a new feature built directly
on the registry). Note the "pilot #N" split numbering used in
AGENTS/ARCHITECTURE is **chronological by extraction**, not this load order —
zoom-rail loads 4th but arrived much later:

1. [features/canvas-repair.js](features/canvas-repair.js) — Canvas Repair modal
   (first split; introduced the registry).
2. [features/note.js](features/note.js) — Note add/edit modal.
3. [features/zoom.js](features/zoom.js) — Zoom Settings modal.
4. [features/zoom-rail.js](features/zoom-rail.js) — the Zoom Rail (right-edge
   vertical zoom slider; not an extraction — built registry-native).
5. [features/manage-icons.js](features/manage-icons.js) — Manage Icons modal
   (first multi-region move).
6. [features/multiply-zone-settings.js](features/multiply-zone-settings.js) —
   Multiply Zone settings modal.
7. [features/export-pdfs.js](features/export-pdfs.js) — Export PDFs modal's
   `specificPages*` cluster (largest single move; 9 publish-only deps).
8. [features/legend-settings.js](features/legend-settings.js) — Summary Legend
   settings modal.
9. [features/page-settings.js](features/page-settings.js) — Page settings modal.
10. [features/counter-settings.js](features/counter-settings.js) — Counter
    settings modal (first two-region consolidation).
11. [features/line-type-settings.js](features/line-type-settings.js) — Line Type
    settings modal.
12. [features/choose-create-line-type.js](features/choose-create-line-type.js) —
    Choose/Create Line Type modal.
13. [features/scale.js](features/scale.js) — Set Scale modal (per-page / zone
    scale).
14. [features/groups.js](features/groups.js) — Group + Group Assign modals
    (bidirectional callback for modal-hidden).
15. [features/grid.js](features/grid.js) — Grid overlay toggle + settings.
16. [features/quick-line.js](features/quick-line.js) — Quick Line modal +
    line-modifier preview.
17. [features/counter.js](features/counter.js) — Counter modal (Choose/Create/
    Icon tabs).
18. [features/save-status.js](features/save-status.js) — Save Status modal UI
    (getter-accessor + deferred-wrapper patterns).
19. [features/manage-projects.js](features/manage-projects.js) — Manage Projects
    admin modal (Supabase-gated).
20. [features/user-admin.js](features/user-admin.js) — Manage-Users admin modals
    (create/delete user, all-users; Supabase-gated).
21. [features/load-project.js](features/load-project.js) — cloud Load Project
    modal (most dependency-heavy split; ~20 `App.*` deps + four setters).
22. [features/prepare-pdf.js](features/prepare-pdf.js) — Prepare PDF modal
    (page keep/drop, rotate, append mode).
23. [features/quick-modals.js](features/quick-modals.js) — Quick Plumbing +
    Quick Count modifier-driven create panels.
24. [features/pdf-bundle.js](features/pdf-bundle.js) — PDF-bundling helpers
    (report/notes/highlights → jsPDF; re-homed already-registered `App.*`
    entries).
25. [features/item-details.js](features/item-details.js) — Counter/Line Type
    details modal + Line Properties modal + `deleteGroup` (re-homed
    `App.deleteGroup`; first feature-registered getter,
    `App.getCounterLineTypeDetailsItem`).
26. [features/output.js](features/output.js) — output-actions cluster: Copy to
    PipeTooling (+ export view-link cache), Copy Summary, Download current
    page (first split registering no entry points — bindings move with their
    DOM elements; one callback, `App.onViewLinkRevoked`).
27. [features/share-links.js](features/share-links.js) — Share Project modal:
    people list + view links (Supabase-gated; revoke reaches output.js's
    cache-clear via `App.onViewLinkRevoked` — feature-to-feature registry
    coupling; zero new published deps).
28. [features/import-clear.js](features/import-clear.js) — canvas JSON import
    (+ import-after-PDF prompt) and the Clear Page confirm flow (new
    publish-only deps `applyPageAnnotationsFromData`/`getActiveCanvas`; the
    custom-icon upload handler stays in app.js).
29. [features/zone-modals.js](features/zone-modals.js) — Multiply Zone value
    modal + Delete Zone confirm + Delete Page confirm handlers (no entry
    points; pending state rides on `state`; one publish-only dep,
    `performDeleteZone`).
30. [features/burger-menu.js](features/burger-menu.js) — mobile burger drawer
    + desktop header-overflow compact mode (zero new deps; `updateUI` calls
    `App.updateBurgerMenu`/`App.scheduleHeaderCollapseCheck` defensively;
    covered by the pre-existing mobile-burger-menu + header-overflow specs).
31. [features/canvas-layers.js](features/canvas-layers.js) — add / details /
    delete-canvas modals + footer layers menu + show-all-canvases peek (one
    publish-only dep `deepCopyAnnotations`; the Escape rename-commit reuses
    the Done button via a dispatched click; canvas JSON export stays).
32. [features/my-settings.js](features/my-settings.js) — My Settings modal:
    opener + Artboard save/load/export/clear + password form + sign-out +
    admin openers (new publishes `fetchUserAirboard`/`saveUserAirboard`/
    `PLUMBING_DEFAULTS`/`LINE_DEFAULTS`; the Airboard engine and auth
    sign-in form stay in app.js).
33. [features/user-activity.js](features/user-activity.js) — admin User
    Activity modal: raw event log + all-users/summary loaders + user-select
    + client-side filter (`App.openUserActivityModal` registration re-homed;
    three format.js helper publishes; user-admin.js keeps consuming it).

### Tooling

`npm run check` (lint + `test:unit` + `build:toc --check`) runs on every push/PR
via [.github/workflows/ci.yml](.github/workflows/ci.yml) (Node 20; Playwright is
excluded since it needs a server + Supabase/dev-auth secrets). The
[ARCHITECTURE.md](ARCHITECTURE.md) section index is regenerated from the
`// SECTION:` markers by `npm run build:toc`
([scripts/build-toc.js](scripts/build-toc.js)); section markers were renamed or
removed as their code emptied out into feature files.

## Manage Users — admin toolkit + self-service activity

A batch of admin user-management features built on top of the
[features/user-admin.js](features/user-admin.js) split. All client work is in
`features/user-admin.js` + `index.html` + `styles.css`; cloud pieces are Edge
Functions and RPCs. Live-verified (incl. a no-leak security check on each RPC/Edge
Function) and shipped via PRs #2–#9.

### Table & layout
- Manage Users / All Users became a real table: a sticky **header row**, a stacked
  **last-sign-in / last-active** column (one column, two lines), and an owned-
  **Projects** count column. `list_users_for_admin()` gained `project_count`
  (migration `…_list_users_for_admin_project_count`). The Manage Users modal was
  widened (`#manageUserModal .modal-card` → 780px) and the per-row action icons
  (Set Password / Transfer / activity) tightened into a button group (negative
  margins mirrored onto the header spacers to keep columns aligned).

### Reassign / Transfer ownership
- `supabase/functions/_shared/reassignProjects.ts` — the shared engine: for every
  project owned by `fromUserId`, **move the owner-scoped PDF storage object**
  (`{ownerId}/{projectId}/document.pdf`) and update `projects.user_id` + `pdf_path`,
  then reassign inherited view links (`project_view_links.created_by`, scoped to
  moved projects) and delete now-redundant share rows. Storage-move-then-DB
  ordering + idempotent retry; throws to abort so a user is **never deleted on
  partial failure**.
- `admin-delete-user` gained an optional `reassignToUserId` (reassign before delete;
  delete-only path unchanged when omitted). `admin-reassign-projects` is a new
  standalone **Transfer ownership** function. Client: a delete dialog
  (`#deleteUserConfirmModal`, delete-projects vs reassign) and a per-row Transfer
  dialog (`#transferProjectsModal`).

### Set password
- `admin-set-password` Edge Function (`updateUserById({ password })`, admin-gated,
  min 6). Per-row key icon → `#setPasswordModal`.

### Projects modal
- Clicking a user's Projects count opens `#userProjectsModal` (name + last-edited),
  filtered client-side from the existing `list_projects_for_admin` RPC.

### Activity overview + My Activity
- `user_activity_detail_for_admin(uuid)` RPC — one security-definer call returns a
  jsonb with identity/presence, all-time totals, per-event-type breakdown, rolling
  1d/7d/30d windows, active-days (CST), distinct projects, and a recent timeline
  with resolved project names. A `guard` CTE is the single auth choke point;
  relaxed to **self-or-admin** (a non-admin can read only their own — verified no
  leak), recent feed widened 40 → 200.
- `#userActivityOverviewModal` (`openUserActivityOverview`): summary card + stat
  tiles + a **day-grouped, run-collapsed** Recent-activity feed (consecutive
  identical actions merged into counted rows with a time range, e.g. "Placed 22
  counters · Lobby · 1:56–2:17 PM", under Today/Yesterday/date headers; sign-ins
  quieted). Opened from a row's stacked dates cell or heart icon, and — for the
  signed-in user — from **My Activity** in User Settings (`#mySettingsMyActivity`).
  `app.js` publishes `App.formatUserActivityDateTime` for the feed.

## Copy to /Tooling — embedded view link

The **Copy to PipeTooling** export (`doCopyPipeTooling`) appends the project's
**view link** as a trailing `View link:\t<url>` footer after the tab-delimited
count rows, so importing tools (PipeTooling / TakeoffTooling) can link the pasted
bid back to the source takeoff. Importers detect it by scanning the paste for a
counttooling `?t=<token>` URL — format-agnostic, so the label/placement can change
without breaking the contract.

- **Shared link helper** — extracted `getOrCreateViewLinkUrl()` (reuse the
  project's newest `list_view_links` token, else `create_view_link`) +
  `buildViewLinkUrl(token)` (`origin + path + ?t=token`) out of the header Share
  button. `copyOrCreateViewLinkToClipboard` now calls them, and the export reuses
  the same path — a project's link is shared, not minted fresh per export.
- **Gesture-safe clipboard** — `navigator.clipboard.writeText` needs transient
  user activation, which an `await` before the write can forfeit on Safari/Firefox.
  `prefetchExportViewLink()` runs when the `#forPipeTooling` dropdown opens (itself
  a gesture), caching the URL per `currentProjectId` so the option-click write
  stays synchronous. An inline `await` is the fallback if the prefetch hasn't
  resolved yet.
- **No-link cases** — when no link is possible the counts still copy and a context
  toast explains why: project not saved to cloud, signed out, or opened via a view
  link (view-only sessions can't mint a share link). The whole block is gated on
  `SUPABASE_ENABLED`, so the non-cloud build stays silent.
- **Cache hygiene** — revoking a view link in the Share modal clears the export
  prefetch cache (`exportViewLinkUrl` / `exportViewLinkProjectId`) so a stale,
  revoked token is never handed out; the per-project key also guards against
  carrying a link across a project switch.
- **Importer side** (PipeTooling / TakeoffTooling, separate repos) must detect +
  store the URL and strip the footer line; until then a not-yet-updated grid shows
  one stray trailing row.

## Hide marks — bare-drawing toggle

A header **eye toggle** (`#hideMarksBtn`) lets anyone peel the takeoff overlay off
the drawing and bring it back — built for view-link recipients reading plans on a
phone, but available to editors too.

- All marks (counters, lines, polylines, highlights, notes, the summary legend)
  render onto a single overlay canvas (`annCanvas`) layered over the PDF canvas —
  no DOM mark layers — so hiding is one cheap operation. `toggleHideMarks` flips
  `state.hideMarks`; `renderAnnotations` sizes + clears the overlay then
  **early-returns** when the flag is set, leaving the bare PDF visible. Toggling
  back repaints in full. It's **purely visual** — the annotation data is never
  touched, and exports/reports draw through `renderAnnotationsToContext`, so
  they're unaffected.
- The button sits in the top header next to Share, **shown to everyone** once a PDF
  is loaded (not `supabase-only`, not viewer-gated). Tap to toggle; the icon swaps
  **eye ⇄ eye-slash** and the button takes an `.active` state via
  `updateHideMarksButton` (called from `updateUI`); `aria-pressed` + title
  ("Hide marks" / "Show marks") track state.
- **Persistence:** the flag survives page/sheet changes and zoom automatically
  (every render checks it). For **view-link sessions** it also survives reloads —
  `state.viewToken` is captured in `initViewOnlyMode`, the preference is restored
  from `localStorage` (`view:hideMarks:<token>`) before the first paint, and saved
  on each toggle. Editor (non-view) sessions are session-only, defaulting to shown.
- **Regression test** — [hide-marks.spec.js](hide-marks.spec.js): loads a 2-page PDF,
  injects a counter with 5 markers, and asserts at the **pixel level** that the
  `#annCanvas` overlay is painted when shown and fully transparent when hidden, plus
  the eye ⇄ eye-slash icon swap, aria/title state, that the marker data survives the
  toggle, and that the hidden state persists across page navigation.

## Mobile right-side burger menu

On mobile the header was crowded with icon buttons. When a PDF is loaded on a phone
(`@media (max-width: 768px)`), four secondary header controls — **Hide marks**,
**Share**, **Download current page**, **Export project** — are now folded into a new
**right-side slide-in drawer** (`#headerBurger`), decluttering the header. Desktop is
unchanged.

- **Drawer mechanics mirror the left sidebar** — `#headerBurger` toggles
  `body.right-menu-open`; `#rightMenu` slides in from the right (`transform:
  translateX(100%)→0`) over a `#rightMenuBackdrop`, structurally cloned from the
  existing `#hamburger`/`#sidebarBackdrop`/`.sidebar` pattern. Burger visibility is
  **pure CSS** gated on the existing `body.has-pdf` class inside the mobile media
  query — no new JS show/hide.
- **Rows reuse desktop logic, no duplication** — `updateBurgerMenu()` (called at the
  end of `updateUI()`, after the option-visibility block) rebuilds `#rightMenuList`
  from the **currently-visible** `.download-page-option` / `.export-dropdown-option`
  buttons (whose `style.display` updateUI already computes), so the flattened list
  matches desktop exactly — including the single-page "smart" collapse (only the
  `this-canvas` download option is visible → one Download row) and the export gating.
  Each row **dispatches the original (CSS-hidden) control's click**: Download/Export
  options → their own `.click()`; Marks → `#hideMarksBtn`; Share → `#sidebarLogoShare`
  (editor → Share modal) or `#headerShareBtn` (signed-in view-link viewer → copy link).
  Each row also **clones its source control's `<svg>`** (eye / yellow printer / export
  glyph) into a leading icon (sized via `.right-menu-icon`), so the drawer is visually
  scannable and matches the header — no duplicated icon data.
  Dispatching clicks (rather than calling the functions) also sidesteps a scope split
  — `openShareProjectModal` lives in a deeper closure than `updateUI`.
- **Hiding the originals** — the four header controls carry a shared
  `consolidated-mobile` class; `body.has-pdf .header .consolidated-mobile { display:none
  !important }` (in the mobile media query) suppresses them on mobile, the `!important`
  overriding the inline `style.display` updateUI writes (and the now-redundant
  `#headerShareBtn.in-view-mode` rule). The DOM elements stay put — only their header
  rendering is hidden — so updateUI's logic and the drawer's row-building still read them.
- **Regression test** — [mobile-burger-menu.spec.js](mobile-burger-menu.spec.js) at a
  390px viewport: burger gated on a loaded PDF; the four controls hidden; expected rows
  + sections; the Marks row flips `state.hideMarks` and closes the drawer; the label
  reflects state on reopen; backdrop closes it; a single-page PDF collapses Download to
  one row; and a desktop-viewport case asserting the burger stays hidden and the header
  dropdowns stay visible.

### Desktop header overflow → compact mode

The same consolidation now also kicks in on **desktop** when the header is too narrow
to fit everything. Previously, below ~1080px the right-side header icons (eye / export /
download, widened further by the new eye button) were pushed past the right edge with
`overflow-x: visible` and **no way to scroll to them** — they were simply unreachable.

- **Overflow detection, oscillation-free** — `updateHeaderCollapsed()` runs on `resize`
  (rAF-throttled) and from `updateUI`. It measures the header in its **expanded** state
  — removes `body.header-collapsed`, reads `header.scrollWidth > header.clientWidth`,
  then re-adds the class if overflowing (all synchronous, so no flicker). Because the
  decision is always made against the *expanded* natural width, collapsing can't change
  the input and the toggle never oscillates at the boundary. On mobile (≤768px) it's a
  no-op — the media query still drives mobile.
- **Full compact layout** — CSS gated on `body.header-collapsed` makes `.header-tools-scroll`
  horizontally scrollable + collapses the spacer (so the left tools scroll instead of
  pushing the right cluster off), hides the `consolidated-mobile` right actions, shows
  `#headerBurger`, and enables the **same right slide-in drawer** as mobile. Settings /
  save-status stay visible as icons (and are also reachable via the desktop sidebar /
  status bar), so nothing is lost. The rules are duplicated from (not shared with) the
  mobile media query so mobile stays pure-CSS and unaffected.
- **Regression test** — [header-overflow.spec.js](header-overflow.spec.js): at 820px
  (desktop, narrow) the header collapses, the burger is visible **within** the viewport
  (not cut off), the right PDF icons are hidden, and the drawer opens with the actions;
  at 1400px it stays normal (no burger, dropdowns visible); and resizing wide↔narrow
  toggles it both ways.

## PWA / offline support

Made the app an installable PWA that works **fully offline for an already-loaded
takeoff** — built for estimators on phones in the field. The data layer was already
offline-tolerant (IndexedDB PDF cache + takeoff backups, hardened sync); the gap was that
the shell/JS/CSS/font/lib assets weren't cached and the runtime libs came from CDNs. This
was almost entirely an asset/caching/packaging change — no offline app logic. Shipped in
phases.

- **Phase 1 — self-host libs + fonts.** Vendored the six runtime libraries (pdf.js +
  worker, pdf-lib, html2canvas, jsPDF, supabase-js `2.108.0`, tus `4.3.1`) and the Google
  Fonts (DM Sans/Mono, Instrument Serif) under `vendor/` / `vendor/fonts/` with
  version-pinned filenames, and pointed the app at them. **The pdf.js `workerSrc` (app.js
  top) was repointed to the local worker** — it's fetched lazily on first render, so this
  is what makes offline (and large-PDF) rendering work. Now everything except Supabase is
  same-origin. `eslint.config.js` ignores `vendor/`.
- **Phase 2 — service worker.** [sw.js](sw.js) precaches the full same-origin shell (66
  assets) under a version-stamped cache (`counttooling-shell-vN`). Two-tier fetch:
  navigations/HTML **network-first** (always boot the freshest shell online; cached HTML
  offline), other same-origin assets **cache-first** so the offline shell is a coherent
  single version (avoids a mixed old/new shell on flaky deploys). Non-GET and cross-origin
  (Supabase REST/auth/realtime/storage **range-requests**/TUS/functions) pass straight to
  the network. `skipWaiting` + `clients.claim`; `activate` purges old versions. Registered
  at the top of `init()` so the view-link path gets it too. A dedicated `sw.js` eslint
  group uses the serviceworker globals.
- **Phase 3 — manifest + icons + meta.** [manifest.webmanifest](manifest.webmanifest)
  (standalone; theme `#17171a`, bg `#0f0f11`; 192/512/maskable icons; clean `start_url`
  that never bakes in `?t=`/`?devAuth=1`). Icons are a yellow takeoff-reticle generated by
  `npm run build:pwa-icons` ([scripts/build-pwa-icons.js](scripts/build-pwa-icons.js))
  using the existing Playwright Chromium — no new deps. Head meta: `apple-touch-icon`,
  `theme-color`, `apple/mobile-web-app-capable`, status-bar-style `black-translucent`
  (which pairs with the existing `--safe-top` header padding to fill the notch).
  `navigator.storage.persist()` is requested after auth so the OS doesn't evict the
  offline corpus.
- **Phase 4 — standalone polish + coordination.** A `--safe-bottom` token + `.status-bar`
  bottom padding clears the iOS home indicator in standalone mode (the bottom half of the
  earlier safe-area work). `doGlobalReloadNow` now also best-effort clears Cache Storage
  (fire-and-forget — must not block the reload); network-first HTML makes this
  non-load-bearing for correctness.
- **Deploy discipline (no build step):** bump `CACHE_VERSION` in [sw.js](sw.js) on every
  deploy that changes a precached asset, or the SW won't detect the update (the admin
  global-force-reload is the backstop). *(Since automated: the manual bump kept being
  forgotten, so `CACHE_VERSION` is now a content hash stamped by `npm run build:sw` and
  checked in `npm run check`.)* GitHub Pages caches `sw.js` ~10 min, so updates
  lag slightly. **iOS:** an installed app has a separate storage partition — sign in + open
  a takeoff once online before offline works.
- **Regression test** — [pwa.spec.js](pwa.spec.js): manifest linked/parseable with
  sized + maskable icons that resolve; head meta present; SW registers and precaches the
  shell (worker/app/HTML); and the headline — warm the SW online, go offline, reload, and
  assert the app boots **and renders a PDF from the cached worker** (no fake-worker
  fallback, no page errors). Local only (Playwright is excluded from CI).

## SEO — Tier 1 technical hygiene

The app had only a `<title>`. It's admin-provisioned (no public signup) and an auth-gated
SPA, so the SEO ceiling is low — the value here is **link-share previews + privacy + clean
indexing**, not lead-gen ranking (a marketing landing page + content would be the real
organic lever; out of scope).

- **Static head tags** ([index.html](index.html), after `<title>`): meta description
  (benefit-forward), `rel=canonical`, full Open Graph + Twitter Card set, and
  `WebApplication` JSON-LD with `sameAs` to the sister sites. All absolute URLs.
- **Privacy noindex** — a tiny inline head script injects `<meta name="robots"
  content="noindex, nofollow">` when the URL carries `?t=` (private view links hold customer
  takeoffs) or `?devAuth=1` (localhost bypass); the clean `/` stays indexable. Crawlers honor
  a JS-injected robots meta, and `robots.txt` deliberately does **not** disallow `?t=` (so the
  crawl reaches the noindex).
- **Branded social card** — `og-image.png` (1200×630): dark brand background, gold reticle
  logo + "CountTooling" wordmark (Instrument Serif), benefit tagline (DM Sans), and a faint
  blueprint/takeoff motif. Generated by `npm run build:og-image`
  ([scripts/build-og-image.js](scripts/build-og-image.js)) via the existing Playwright
  Chromium with the vendored brand fonts base64-embedded — no new deps.
- **`robots.txt` + `sitemap.xml`** at repo root (sitemap = just `/`). These plus the og-image
  are **crawler-only**, so they're left out of the `sw.js` precache (no `CACHE_VERSION` bump).
- **Regression** — [seo.spec.js](seo.spec.js): the tags/JSON-LD/og-image on `/` (indexable),
  and the noindex on `?t=`/`?devAuth=1`. Local only.
- **Follow-up (no code):** verify the domain in Google Search Console + submit the sitemap.

## SEO — Tier 2: relocate app to /app/, marketing landing at / (Phase 1)

Tier 1 was technical hygiene; the real organic lever is indexable content. But `/` was the
auth-gated app (a crawler saw an empty canvas). Phase 1 makes room: the **app moves to
`/app/`** and **`/` becomes a static marketing landing**. (Phase 2 builds out the full
landing + a guides section.) Admin-provisioned, so the landing's CTA is just "Open the app".

- **App relocated** — `index.html` → `app/index.html`; its `<script>`/`<link>` refs switched
  to **root-absolute** (`/config.js`, `/vendor/*`, `/features/*`, `/app.js`, …) so the shared
  assets stay at repo root and only the HTML moved. The app shell is now `noindex` with a
  `/app/` canonical (the landing owns public SEO); pdf.js `workerSrc` was already root-absolute.
- **Service worker scoped to `/app/`** — `register('/sw.js', { scope: '/app/' })`; precache
  `/` + `/index.html` → `/app/` + `/app/index.html`; nav fallback → `/app/index.html`;
  `CACHE_VERSION` `v1`→`v2`. The marketing site at `/` is plain/network-served (lightweight,
  great CWV). Manifest `id`/`start_url`/`scope` → `/app/`, icons root-absolute.
- **Backward-compat** — new view links already target `/app/?t=` (built from `location.pathname`);
  the landing has a blocking head script that forwards old `/?t=` and `/?devAuth=1` to `/app/`,
  plus a one-time unregister of any stale root-scoped service worker.
- **Minimal landing** at `/` (superseded by the Phase 2 generator): branded hero + feature
  list + "Open the app" CTA, carrying the canonical/OG/JSON-LD moved off the app shell.
- **Tests** — the ~17 app specs (and `cloud-test-helpers.js`) `goto('/')`→`goto('/app/')`;
  `pwa.spec.js` asserts the `/app/` scope + new precache paths; `seo.spec.js` now tests the
  landing at `/` and the `?t=`/`?devAuth=1` → `/app/` forwards.
- **Verified:** `npm run check` green; the full local Playwright suite (51 tests) passes; the
  app boots online + offline at `/app/` (SW scope `…/app/`, cache `…-v2`); `/` serves the
  landing; old `/?t=`/`/?devAuth=1` forward to `/app/`.

## SEO — Tier 2: evergreen Help/Guides section at /guides/ (Markdown-authored)

The real organic lever is indexable content. This adds a **Help/Guides section at `/guides/`**
the owner fills with help articles by **writing Markdown and running one build command** — no
per-article HTML/SEO boilerplate, output stays pure static HTML.

- **Authoring** — drop `content/guides/<slug>.md` with front-matter (title, description,
  updated, order, category), run `npm run build:guides`, commit the `.md` + generated files.
  Steps documented in `content/guides/README.md`.
- **Generator** — `scripts/build-guides.js` (mirrors `build-toc.js`): renders each article via
  a shared `layout()`/`head()`/`header()`/`footer()` (static nav/SEO — crawlable), builds the
  `/guides/` index, and regenerates `sitemap.xml`. Output is deterministic (dates from
  front-matter), so the `--check` mode is stable; `npm run check` now runs
  `build:guides -- --check` to fail CI if the committed HTML is stale. Uses **`marked`** (new
  build-time-only devDependency; ESM-only → loaded via dynamic `import()` from the CommonJS
  script). The deployed site stays pure static HTML.
- **Per-page SEO** — each article: unique title/description, self-canonical, OG `article` +
  Twitter (reusing `og-image.png`), and `Article` + `BreadcrumbList` JSON-LD; the index gets
  `CollectionPage` + `BreadcrumbList`. Real internal links (home ↔ guides ↔ app, breadcrumbs).
- **Shared `marketing.css`** — extracted the landing's inline styles into a top-level
  `marketing.css` (brand tokens + base + article **prose** styles) used by both the landing
  and the guides; the landing now links it and gained a **"Guides"** nav + footer link.
- **Seed content** — two real articles (`how-to-do-a-pdf-takeoff`, `plumbing-takeoff`) drafted
  from actual features, as a copy template.
- **Tests** — `guides.test.js` (Node, **in CI**): every generated page has one self-canonical
  + parseable JSON-LD, every internal link resolves, and the sitemap matches the pages.
  `guides.spec.js` (Playwright, local): the index + an article render with correct SEO/JSON-LD
  and working links. Verified: `npm run check` green (105 unit tests); both specs pass; the
  index + article render on-brand and the landing is unchanged after the CSS extraction.

### Guides — annotated screenshots

The text-only guides now carry **generated, annotated screenshots** (reproducible, not
hand-captured). The blocker was the blank sample PDF, so two new committed-artifact generators:

- **`scripts/build-sample-plan.js`** (`npm run build:sample-plan`) renders an inline SVG
  commercial floor plan (rooms, restroom fixtures, doors, dimensions, title block) to
  `samples/sample-plan.pdf` via Playwright `page.pdf()` — a realistic, non-confidential backdrop.
- **`scripts/build-screenshots.js`** (`npm run build:screenshots`) is self-contained (a tiny
  zero-dep static server + Playwright): it drives the real app at `/app/`, loads the sample plan,
  injects a takeoff (counters on each fixture as fractions of the real PDF page size, a measured
  line, a page scale, the legend), opens dialogs, overlays **numbered callout badges + highlight
  boxes anchored to real DOM elements**, and writes `guides/img/*.png` (2× for crispness). Shots
  are declared in a `SHOTS` manifest. Initial set: a plan-with-takeoff hero, a sidebar-tally
  "counting" shot, and annotated **Set Scale** + **Export PDFs** dialogs — wired into the
  matching articles with ①②③ steps.
- Both are manual (browser; PNG pixels aren't deterministic) → **not** in `npm run check`, like
  `build:og-image`. `marketing.css .prose img` frames/centers images; `guides.test.js`
  link-integrity fails CI if an article references a missing image; `guides.spec.js` asserts an
  article's screenshot actually loads. Authoring documented in `content/guides/README.md`.

## Counts vanishing at extreme zoom (canvas-blank guard)

Counter markers disappeared at extreme zoom and reappeared after zooming around — a
render/memory issue, not data loss. At high zoom three large canvases coexist
(`pdfOffscreenCanvas` + `pdfCanvas` + `annCanvas`), each up to the device's probed area cap
(~64M px); under memory pressure the last-allocated one (the annotation overlay) silently
allocates but paints blank. The existing per-single-canvas, boot-probed cap
(`detectMaxCanvasArea`/`clampEffectiveDpr`) didn't account for coexistence or current memory.

- **Free the offscreen after copy** (`pdfOffscreenCanvas.width = height = 0`) — 3 coexisting
  canvases → 2.
- **Budget the area cap** via a shared `renderAreaSafety` knob (starts at 0.5) applied to
  `maxArea` inside `effectiveDpr`; both `renderPdf` and `renderAnnotations` read the same knob,
  so buffer sizes stay consistent.
- **Read-back guard + ratchet:** after sizing/copying `pdfCanvas`, `canvasCornerReadsBack`
  (factored out of the boot probe) checks it actually allocated; on a blank read it ratchets
  `renderAreaSafety` down (bounded, ~3 steps) and re-renders — a silent blank becomes a softer
  but visible render instead of vanished counts, and a `canvas_render_blank` event is logged.
- The Save Status export envelope gained a passive `display` block (`devicePixelRatio`, probed
  `canvasCaps`, `renderAreaSafety`, last-render dims) so an affected user's exported logs reveal
  their environment.
- Tests: `clampEffectiveDpr` area-budget unit cases; `zoom-canvas-cap.spec.js` (overlay matches
  PDF + painted, single-blank ratchet, always-blank termination).

## Takeoff length tallies denominated in decimal feet

Copy to /Tooling showed different line lengths than the Line Types sidebar: both accumulate
per-line lengths in the page's scale unit (ft/in/m/cm/yd) but formatted differently — the
sidebar as feet-inches (`12'-6"`), the export as a decimal in the page unit (`150.00 in` on an
inch-scaled sheet). Fixed structurally: convert each line to feet **before summing** (also fixes
a latent mixed-unit summation bug) and format decimal feet everywhere.

- New pure helpers `formatFeet` (geometry.js), `lineLengthFeetForTotals` (line-metrics.js); app.js
  wrappers `getLineLengthFeetForTotals` (+`window.*` for report.js) and `getLineRealWorldLengthFeet`.
- Converted to decimal feet: Line Types sidebar, Lines list (totals + per-line), Summary panel +
  count-detail modal, footer totals, Multiply/Delete-zone preview modals, embedded PDF legend; and
  report.js Copy to /Tooling, Copy Summary (email/text), printable Report (unit token now constant
  `ft`; the `<unit> of <name>` + decimal export shape is unchanged, so PipeTooling/TakeoffTooling
  importers keep working). On-canvas per-line labels + the Measure ruler keep feet-inches.
- Tests: `formatFeet` + `lineLengthFeetForTotals` unit cases; `copy-tooling-feet.spec.js` asserts
  the three surfaces agree in feet on inch- and foot-scaled pages.

## View-link page/mark rotation misalignment (bake-frame guard + cache revalidation)

A view-link recipient saw the PDF rotated under the marks ("rotated under the canvas"). The
rotation pipeline is self-consistent for identical {PDF, data} (rotation is baked into mark
coordinates by `rotateAnnotations` and restored alongside `page.rotation`; the render always
overrides the PDF's intrinsic `/Rotate`, which the app otherwise never reads), so the corruption
is a mismatch between the frame the marks were baked against and what the viewer reconstructs.
No incident data — this is defense-in-depth that makes the class detectable + non-silent.

- **Bake-frame stamp + verify** (detect → warn → log, never auto-correct): each saved page carries
  `bakeFrame {w,h,intrinsic}` (`computePageBakeFrame`); both deserialize funnels
  (`applyPageAnnotationsFromData`, `applyTakeoffBackupToState`) recompute the frame and, on
  mismatch, `console.warn` + a one-time toast + `page.bakeMismatch`. Pure `bakeFramesMatch` in
  geometry.js; additive + backward-compatible (no stamp → skip; the IDB backup carries a parallel
  `pageBakeFrames` array).
- **Save-before-share:** `copyOrCreateViewLinkToClipboard` flushes dirty state first so a link's
  live cloud data reflects a just-applied rotation.
- **View-cache revalidation:** `initViewOnlyMode` revalidates against the server when online
  (reusing the cached PDF blob by hash; offline falls back to cache) instead of trusting a stale
  snapshot — and fixes a latent bug where the cached blob was reused even when the PDF hash changed.
  Backed by `updated_at` added to the `get-view-project` Edge Function + the view-cache meta.
- **Rotation telemetry** in the Save Status envelope (`pageRotation`/`pageBake`/`bakeMismatchPages`).
- Tests: `rotation-share-roundtrip.spec.js` generates a `/Rotate-90` PDF in-browser, runs
  editor→viewer-reconstruct (incl. a real multi-page case that must not warn), asserts the
  stamp/round-trip/guard; + `bakeFramesMatch` unit cases.

## RFI flags (2026-08-29)

The CountTooling half of PipeTooling's cross-app RFI loop (`docs/RFI_LOOP_PLAN.md` R2):
`RFI:`-prefixed canvas notes are GC questions captured at the ambiguous spot; the new
sidebar **Copy RFI Flags** button exports them (all pages/canvases, tab-delimited,
project-name header) for paste into PipeTooling's RFI queue. `features/rfi-flags.js` +
`rfi-flags.spec.js`; button wired in the Output cluster of `app/index.html`.

## Agent takeoff door: import-takeoff + eval kernel (2026-08-29)

Wave 3 of PipeTooling's estimator-twin pipeline, CT side: `supabase/functions/import-takeoff`
(twin-only, own-project, idempotent-by-name, canvas-only, loud field-naming 400s — contract
in TAKEOFF_IMPORT.md) writes an agent's takeoff.json as a normal reviewable project in the
exact save-engine data shape; `takeoff-eval.js` (+node tests) diffs any takeoff against a
reference — counts per counter name, decimal feet per line-type name (unscaled px kept
separate) — the scoring rail for agent-vs-human comparison.

## Bid basis: the marked-up plans handoff to PipeTooling (2026-09-10)

When a plan set is too rough to bid to, the office bids to its marked-up copy and sends the
marked sheets with the proposal. PipeTooling's Cover Letter opens the project's view link with
`export=bid-basis&ref=<bid>`; `features/bid-basis.js` (pure model in `bid-basis-model.js`) opens
Export PDFs preset to the sheets that carry marks (`bidBasisPageSelections`: counters, runs,
ducts, rooms — highlights and notes alone never select a page), report first, notes at the back,
names the file `bid-basis_<ref>_<project>_<date>_<HHMM>.pdf` (bid first, so a computer search
finds it), and after the download shows the Downloaded card and `postMessage`s a manifest —
file name, sheets, mark totals, the takeoff's last-saved time, and the Canvas JSON snapshot —
to the PipeTooling tab that opened it, targeted at the PipeTooling origins only. A lighter
"loaded" notice goes out as soon as the plan opens so PipeTooling can flag "takeoff changed
since". Export PDFs was refactored on the way: `readSpecificPagesOptionsFromDom()` +
`runSpecificPagesExport(options)` replace the DOM-driven download function, and a new **Only
sheets with marks** bulk button makes the preset's selection repeatable by hand. Regression:
`bid-basis.spec.js` (popup flow end to end) and `bid-basis-model.test.js`. PipeTooling side:
v2.3219 (`bid_plan_basis_exports`, the Cover Letter card, the letter clause).

## Bid basis follow-ups: save picker, lighter render, the grant source (2026-09-10)

Three refinements to the handoff above. **Confirmed file name**: with the File System Access
API (Chrome / Edge) the bid-basis download asks WHERE to save before the render — the click's
user activation would not survive a minutes-long export — writes the PDF to the chosen handle,
and the manifest carries the name the person actually chose (`saveMethod: 'confirmed'`);
Safari / Firefox keep the plain download (`intended`); Cancel saves nothing, toasts, and re-opens
the dialog on the preset (`App.beginBidBasisSave` / `App.finishBidBasisSave` in
features/bid-basis.js, called from export-pdfs.js). **Lighter render**: the preset renders at
3x / 0.85 JPEG (`BID_BASIS_RENDER` in bid-basis-model.js; `readSpecificPagesOptionsFromDom`
now carries `exportScale` / `jpegQuality`, defaults 4 / 0.95 for the plain dialog). **Grant
source**: `_shared/viewGrant.mjs` accepts `via: 'pipetooling-bid-basis'` — PipeTooling's new
`bid-basis-grant` function names the estimator so `get-view-project` skips the email gate and
the access log shows who opened the takeoff (redeploy `get-view-project`). Regression:
`bid-basis.spec.js` (picker confirmed / cancel / refused) and `view-grant.test.js`.
PipeTooling side: v2.3226.

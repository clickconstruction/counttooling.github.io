# CountTooling — Feature List

Every user-facing feature in the app, with one sentence on why it's useful.
Compiled 2026-07-31 from the live app, ARCHITECTURE.md's feature catalog, and the /guides/ articles.

## Getting plans in

- **PDF upload (multi-file, up to 50 MB)** — Start the takeoff directly on the actual plan set, with no printing, converting, or importing into a desktop tool first.
- **Prepare PDF (keep/drop from a sheet grid, rotate pages)** — Cut a 200-sheet set down to just the sheets you're bidding before you ever start counting: tap the sheets you don't need, or Keep none and tap the ones you do.
- **Sheets name themselves** — Each page is labelled from its own title block, "P-101 · Plumbing Plan", instead of "bid-set.pdf, p24", so the sidebar, the trim grid, the report and the legend read like the drawing index without anyone typing a name. A scan or a sheet with no title block keeps the file name, and a name you type always wins.
- **Append pages** — Add the addendum or a late sheet to an in-progress takeoff without redoing anything.
- **Page rotation (R)** — Fix a sideways-scanned sheet so the drawing and all your marks read right-side up.
- **Page renaming + title truncation** — Call sheets what estimators call them ("P-201 Underground") so the sidebar is navigable at a glance.
- **Marked-page badges & navigation** — Yellow badges show which sheets have a scale and which have marks, and Shift+arrows jump straight between marked sheets on a big set.

## Scale & calibration

- **Per-page scale (two-point, presets, or custom)** — Calibrate each sheet its own way — click a known dimension, pick `1/4" = 1'`, or type a ratio — so every measurement is real feet, not pixels.
- **Sheet-size correction for compressed PDFs** — Detects when a PDF was rescaled from its original sheet size and corrects preset scales, so a half-size print doesn't silently cut every length in half. A corrected apply flows straight into the verify check (two clicks on a printed dimension; Esc keeps the applied scale).
- **Verify-your-scale check mode** — Measure a known dimension and see the % error before you trust a whole bid to an assumed scale.
- **Synthetic scale bar** — A dashed reference bar drawn on the sheet lets you eyeball a preset scale against a known dimension at any time.
- **Scale zones** — A detail or isometric drawn at a different scale on the same sheet measures correctly without re-scaling the page. On a compressed/rescaled sheet, zone presets carry the same sheet-size correction as the page, so detail and plan agree.
- **Multiply zones** — Count one typical floor, wrap it in a ×10 zone, and the totals reflect all ten — no duplicate clicking. Every counter total surface shows the multiplied ("with repeats") number; hovering a sidebar or Summary badge shows how many marks are physically placed.
- **Ghost / Stamp (G)** — Rubber-band a typical (a restroom group, a unit) into a translucent copy that rides the cursor, drop it where the next one goes, and Stamp it down as real counted marks; the ghost itself never counts, and after a stamp it is back in hand for the next spot, so a four-restroom floor is one capture and four stamps.

## Counting

- **Counters (custom name, color, icon)** — One click per fixture with a symbol that reads on a busy sheet, tallied live as you go. The Create tab opens prefilled with the next unused icon's name (on a fresh project, C lands straight on it), and an exact duplicate create is auto-renamed ("Water Closet 2") in a fresh color so it can't silently split a tally.
- **Custom SVG icon upload + bundled trade icon library** — Your counters can look like the actual fixture (P-trap, floor drain, 45-elbow), so the marked-up plan stays legible to anyone. A search box above the icon grid filters the library by name instead of scrolling ~250 cells.
- **Groups** — Subtotal related items (one restroom group, one riser) so a dense sheet stays organized and auditable. Per-project and out of the way: the Groups section only appears when a project uses groups (or opts in via Project Settings), so the sidebar stays clean for everyone else. A group can be an **alternate**, the section a customer wants priced with and without: one switch on the group, and the Summary, the report and both exports set it apart from the base bid with its own totals.
- **Counter settings (size, opacity, rings, numbers, outline)** — Marks stay legible at any zoom level and print scale.
- **Auto-pick from plan tags** — Turn it on (the A key, or the Auto-pick pill beside Counter) and a click beside a tag the plan prints, a B beside a light or an FS-1 beside a floor sink, lands on that tag's counter with one counter armed for all of them; a ring and the counter's icon show it before the click. Off by default, so the counter you arm is always the counter you place.
- **Quick Count / Quick Plumbing / Quick Line creators** — Build a properly-named palette item ("2\" PVC Waste") from Size/Type/Material pickers in two clicks instead of typing — and a new Quick Count counter never duplicates an existing counter's icon+color: the color auto-rotates to a free palette entry (the panel previews the color it will mint). Creating a counter or line type — from any create surface — also arms its drawing tool, so the next plan click places the new item.
- **Show only counters / line types used (this page or this project)** — Filter the sidebar palettes to what's actually placed — on the sheet you're counting or anywhere in the bid — with an "N hidden by filter" note so nothing looks lost.
- **Child counts** — Attach "2 × connector per run" to a conduit type or "2 × ground screw per count" to a box, and the fittings tally themselves into the summary and every export — including per-N-ft rules for straps and supports.
- **Fittings from bends** — Turn it on for a line type and every run of that type counts its own elbows: each bend nearer 45° or nearer 90° is that fitting, each drop at an end is a 90, and the fitting each class produces is yours to name and count ("1/4 bend" for DWV, "45° elbow × 2" for a swept 90). Derived rows under the type in the Summary and every export, never marks; a chip at each bend shows what the tally will say; a Bid Check row beside the hangers row. When the read is wrong, edit the run and right-click the vertex: "No fitting here" for a jog drawn to route around text, "Count as 45" or "Count as 90" to force one, "Read from the angle" to take the override back.

## Measuring

- **Quick lines & polylines** — Trace straight runs and bending runs alike and get the real-world length off the page scale instantly. With a line type active, P starts tracing immediately — no dialog.
- **Chain tool (T)** — One click per fixture: each click drops a counter and draws the connecting run back to the last one automatically — a 10-head sprinkler branch is 10 clicks, not 28.
- **Arc line types** — Curved runs measure along the sweep, not the chord, so long-radius work isn't undercounted.
- **Line drops** — Add vertical rise/fall at either end of a run so risers and stacks are in the footage, not forgotten.
- **Length labels that slide** — Right-click a run whose length shows and **Move label** slides the label along its line to where it reads, clear of the plan's own dimensions or a neighbouring run; it never leaves its line, and **Reset label** sends it home.
- **Measure tool (D)** — A two-click distance check without adding anything to the takeoff; the distance sits in the footer and stays until you leave the sheet — no overlay to wait out.
- **Snap to 45° angles (J)** — Lines lock to horizontal, vertical, and 45° — the angles real pipe and conduit actually run — so the takeoff looks as clean as the drawing.
- **Grid overlay with snapping** — Lines follow a regular module for tidy, aligned tracing.
- **Room Sizer (V)** — Draw room boxes with ceiling heights and get ft² and ft³ per room — the inputs for airflow, air changes, and equipment sizing.
- **Duct tool** — Trace a duct run as one continuous line with size step-downs (`S` mid-trace); stroke width steps with the size, airside (Supply/Return/Exhaust) colors the run, and the SMACNA-style gauge table picks the metal automatically.
- **Auto duct fittings** — Corners log elbows, size steps log transitions, a run started on a run logs a tap — counted from the geometry, always reclassifiable or deletable from a right-click.
- **Two sample plans**: the **design-build sample plan** (an office TI, A-101, with a room schedule, panel and equipment notes and no MEP drawn — the sheet the three five-minute tours walk and the design lessons will) and the **engineered sample plan** (a restaurant plumbing sheet with its cook line, dish pit, water heater and CW / HW / gas piping drawn — the sheet for learning to read what an engineer drew), both one click from the empty canvas or Project Settings and opened through the ordinary intake.
- **Plan-and-spec callouts**: On an engineered M-sheet the trace reads the printed duct sizes out of the PDF's text layer: arming Duct beside a callout pre-fills the starting size ("from the plan: 24×12 near the cursor" — or, with nothing near the cursor, the one size the sheet prints: "… — the plan's only printed size"), and passing a different size mid-trace offers it on the hint card above the footer ("Plan says 20×12 here · S to pick it") and as the first choice in the `S` popover, where one click takes it — never applied on its own; scans simply behave as before.
- **Duct Schedule with Bid weight** — Straight duct by size (LF → lb), fittings counted at lb-eq each (or a one-tap Factor % for quick bids), liner/wrap sq ft, seam & waste as its own labeled % line, and one Bid weight number; Copy Schedule pastes the table anywhere, and the schedule rides the report, Export PDFs, and the legend.
- **Always-feet totals** — Every tally, summary, and export sums in decimal feet regardless of the sheet's scale unit, so numbers agree across mixed plan sets.

## Annotating & viewing

- **Highlights** — Flag a region for attention without affecting any counts.
- **Notes (movable, resizable)** — Put questions and reminders right on the sheet where they matter.
- **Legend overlay** — A draggable on-canvas summary keeps live counts and lengths in view while you work — and prints with the sheet.
- **Hide marks (eye toggle)** — Peel the whole takeoff off the drawing to read the bare plan, then flip it back — purely visual, data untouched — and hidden marks can't be grabbed by accident.
- **Drop-size peek + Drop sizes toggle** — Hover or tap any drop marker to read its rise/fall ("3 ft") without opening anything — viewers included — or flip one header toggle to label every drop on the sheet; off by default so a dense plan stays clean.
- **Canvas layers (multiple canvases per page)** — Keep alternates, trades, or bid options as separate overlays on the same sheet and switch with the arrow keys.
- **Show-all-canvases peek** — See every layer at once to compare, without changing what you're editing — or right-click the peek button to show just the current layer plus one or two chosen others.
- **Context menus (right-click / long-press)** — Edit or delete any mark in place instead of hunting the sidebar.
- **Right-click tool settings** — Right-click any tool button for its settings menu, so options are discoverable where the tool lives — including Set / edit scale on the Move and Measure tools, so a set scale is never buried.
- **Delete Area tool** — Rubber-band a rectangle and clear every mark inside it, with a confirming count before anything is deleted.
- **Undo/redo (50 steps)** — Rapid clicking is safe; mistakes are a keystroke away from gone.

## Speed & navigation

- **Instant zoom & pan (wheel, pinch, zoom rail)** — Big, dense sheets stay responsive — zoom commits are served from cache so the view sharpens immediately instead of re-rendering for seconds.
- **Deep zoom (to 5000%)** — Zoom in to 5000% on a desktop (1200% on a phone or a small-memory device) and the marks stay as crisp as the sheet: the visible area gets its own full-density overlay, so a congested detail reads at any depth with no white or black canvas.
- **Background page warm-up** — After a document opens, every page pre-renders in idle time, so jumping deep into a 40-page set is instant instead of a cold multi-second load.
- **Offline-grade caching of rendered pages** — Sheets you visited render from a persisted cache on reopen — yesterday's project opens warm today.
- **Aim loupe (mobile)** — Press-and-hold magnifier for precise mark placement with a finger.
- **Trackpad navigation** — Two fingers slide the sheet, a pinch zooms where the pointer is, and a mouse wheel still zooms; a laptop on a job site works the plan without a mouse. Automatic on a Mac; on Windows, one switch in Zoom Settings.
- **One key for scroll: zoom or slide (Z)** — Press Z and two fingers zoom at the pointer for the long jumps; press it again and they slide the sheet. The footer icon shows which.
- **Edge slide while drawing** — Hold a line in progress at the edge of the plan and the sheet slides to show what is past it; no need to stop, pan and start again.
- **Move keeps your line (M, then L or P)** — Press M to slide the sheet mid-line and the line waits: L picks a Line back up from its first point, P a polyline, U a duct run.
- **Hotkeys for every tool** — M/S/C/L/P/U/D/H/N/V/X/R and friends keep one hand on the keyboard and one on the mouse (U traces duct; mid-trace S steps its size).
- **Keyboard Map** — A visual keyboard where every mapped key lights up — see the whole shortcut surface at a glance instead of reading a list.
- **Hold Cmd to peek hotkeys** — Hold Cmd (or Alt) for a beat and every tool button shows its hotkey badge in place — learn the shortcuts without leaving the sheet.
- **Quick Keys (number row)** — Bind your own counters and line types to 1–0, so switching what you're placing is a keystroke, not a sidebar trip; bindings ride your saved Artboard between bids.

## Output & reporting

- **Live footer totals** — A running `[counts | length]` across all pages and canvases, zones applied, always in view.
- **Live length while drawing** — The footer coaching hint shows the running feet-inches of the line or polyline you're tracing, updating with the cursor — like pulling a tape, no commit needed.
- **Summary panel + count detail** — Click any total for a per-page breakdown with thumbnails showing exactly where the items are.
- **Show Report** — A printable report scoped to this canvas, this page, or the whole project.
- **Export PDFs** — A marked-up deliverable PDF with adjustable marker/line sizes, the report, and highlights/notes bundled in — ready to send.
- **Copy to PipeTooling** — The whole takeoff as tab-delimited counts on the clipboard, with a view link back to the source plan, ready to paste into a bid. A pre-copy scale check (shared with Copy Summary) flags any page whose lines have no scale (pages without marks are ignored), and unscaled runs export as separate `px of` rows — pixel lengths are never summed into a feet total. The Copied confirmation says what went over, by unit — "29 counts (1,122 ea) · 6 line types (444.74 ft)" — the same split PipeTooling reports on import, so the two ends reconcile.
- **Open in TakeoffTooling** — Hands an electrical takeoff to TakeoffTooling (assemblies, MC labor units, supplier pricing) as a structured payload: every row carries its unit (ea / ft / px), its group, its pages and its child counts nested under it, plus the project name and the plans link — nothing is retyped or re-inferred on arrival. Runs behind the same pre-copy scale check as Copy to PipeTooling.
- **Copy Summary (email/text)** — A plain-text summary for dropping straight into an email. Runs the same pre-copy scale check, and unscaled runs appear as their own `px` bullets flagged "no scale set".
- **Download current page** — One sheet, marks included, as a quick PDF.
- **Canvas JSON export/import** — Move a takeoff between projects or people as a small file, PDF not required.

## The rulebook

- **A public rulebook at /rules/** — Every public trade rule the app applies (NEC fill limits, the 3% voltage-drop recommendation, the K constant, device mount heights, make-up; the SMACNA-style gauge schedule, sheet weight, Duct Schedule factors, room airflow; hanger spacing for PEX, copper, PVC and cast iron), written as the app applies it and cited by section and edition — never the code's text reprinted, never company practice — with a searchable index and the same list as `rules.json` for software.
- **Rules that cannot drift from the code** — Every value that lives in code points at its rule and `npm run check` fails when they disagree, so a number cannot change in one place without the other.
- **§ chips on derived rows** — A Bid Check row, the Chain palette's vertical, the Duct Schedule's gauge and weight, a hanger child count: each wears a small citation chip; click it for the value as the app applies it, the section, the editions checked, what uses it, and the rule page. Counts you clicked never carry one.
- **Hangers from the rulebook** — Name a line type with its material and size ("1in PEX", '3/4" Cu') and Child counts offers its hanger row (1 per 32 in for PEX at 1 in), stamped with the rule; Bid Check warns while a supported material counts none. Child counts take an interval in inches or feet.
- **Codes & jurisdiction per project** — Project Settings says which editions the rules resolve against (IPC or UPC, NEC, SMACNA) and the jurisdiction; the chip's popover says "this project" and warns when a rule was not checked against that edition or is cited from a different code family. Remembered for your next bid.

## Cloud & collaboration

- **Auto-save every 5 seconds + local backups** — Work is continuously saved to the cloud and to on-device backups, so a crash, a dead battery, or a bad connection costs you nothing. The "Project from Last Session" restore prompt works signed-out and fully offline — the backup lives on your device — and re-uploading the same PDF brings your marks back even when the backup lost its copy of the file.
- **Save Status bell** — Always know whether you're synced, saving, or offline — with an exportable log when something needs diagnosing.
- **Project sharing (viewer/editor roles)** — Colleagues see or edit the same takeoff without emailing files around.
- **Check-out / turn-in (one editor at a time)** — Two people can never save over each other; the lock frees itself after 30 idle minutes so a project is never stuck. Turning in offers Close project right on the confirmation, a [Close] appears in the header beside the edit-status banner while you view a project you edited this session, and the same door sits at the foot of the header cloud menu — no more reloading the tab to get out.
- **View links (no sign-in)** — Send a GC or inspector an email-gated link to the live takeoff — no account, access-logged, revocable anytime. A subcontractor opening plans from their PipeTooling portal skips the email gate entirely: PipeTooling vouches for them with a signed, short-lived grant on the link, and the access log names them.
- **Viewer scale sharing** — A view-link recipient can set a page scale and it shares back to the project, so field questions get answered without a round trip.
- **Artboard (cloud palette)** — Your counters, line types, modifiers, and Quick Key layout follow your account to any device — set up once, reuse every bid; loading mid-bid re-links your placed marks by name, nothing stops counting.
- **My Standards** — See which counters and line types you actually use across all your projects and add the standards to your Artboard in one click.
- **All Bids board + bid review handoff** — An overseer, lead or admin sees every bid in the company on one board, newest first, with search and an estimator filter (a company running digital twins gets a People · Twins · All switch, so the fleet's backtests stay out of the way). An estimator marks a bid Ready for review from Project Settings; it joins a pinned lane, oldest waiting first, and opening it shows a Reviewing bar with Request changes…, Mark reviewed and Next ready, so a morning of reviews is one loop, not forty trips to the board.
- **Lead role (takes over bids)** — A lead estimator sees every bid, checks out any, frees a stuck lock, manages who has access, and hands a bid to another estimator with one click, without the keys to accounts and deletes an admin holds.
- **Admin toolkit** — Create/manage users, transfer project ownership, force turn-in, audit per-user activity, and push a global reload — all inside the app.

## Platform

- **Installable app (PWA)** — Add to home screen for a one-tap, full-screen app on phone, tablet, or desktop.
- **Full offline mode** — Once a takeoff is loaded, counting, measuring, and marking all work with no signal — built for basements and mechanical rooms — and sync when you're back.
- **Touch-first tablet support** — Pan, pinch, long-press, and the aim loupe make field markup on a tablet feel natural.
- **Works without the cloud** — With no account at all, the app is still a fully functional local takeoff tool.

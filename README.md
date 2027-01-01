# Snip & Place

*Made for keeps.*

Arrange photos for your journal or scrapbook, print them at the size you chose
and follow the cut guide. The menu beside **Print preview** opens the other
tools, the tour and third-party licences.

Four tools that share one promise:

| Tool | For |
|---|---|
| **Reference card** | Finding out whether your printer scales at all. One page of shapes at known sizes. |
| **Sheet sizer** | Artwork somebody else made. Measure one sticker, print the sheet at true size. |
| **Cut path** | A sticker with a messy painted-on border. Throw that edge away and build a real vector cut path. |
| **Journal** | Arrange a collection into journal pages, pack the prints onto your choice of paper and follow the cuts strip by strip. |

```
Journal                       Sheet sizer
Pick format + layout          Drop a sticker sheet in
        ↓                             ↓
Drop photos into slots        Drag a line across one circle
  (or: drop a trip in and            ↓
   arrange the spreads)       Type "12 mm"
        ↓                             ↓
Add more spreads              PDF at true physical size
        ↓                             ↓
Generate → Print PDF          Print at 100% → punch
        ↓
Print at 100% → guillotine
```

### Backing up a journal

Open the journal name (**Project options**) and choose **Back up journal**.
Keep the downloaded `.snipplace` file private. It contains the page layout,
print settings, original photos used on the pages and the latest **Just added**
batch. Other unused photos in the shared tray stay in this browser.

Choose **Restore backup** in the destination browser, select the file and
choose **Restore as a copy**. Older `.littlerule` files work without renaming
or converting them. Check the pages and generate a fresh PDF for the cut
guide. Keep the original browser data until you have checked the copy.
Moving to a new web address also needs this step. There is no cloud sync.

### Launch preview

Open `/?open=weekend` for the two-page A5 Amalfi weekend sample, or
`/?open=sample` for the four-page Standard TN sample. Both are temporary.
On narrow screens use the book button to switch between one page and two.
Open `/welcome` for the interactive print example and planned price. The studio at
`/` remains free. Use `/?licence=preview` to rehearse the export prompt.
See [Polar sandbox setup and checks](docs/polar-sandbox.md) before testing
any purchase. No live checkout is configured by this change.

### Using the journal

1. **Arrange** your photos by date, file name, current order or reverse order.
   **Just added** appends unused photos from your latest import to the existing
   pages. That batch stays with this journal through Undo and reload.
   **This journal only** rearranges photos already on these pages.
   **Keep my current order** reads each page from left to right, then down.
   A hero below a row of photos comes after that row.
   **Entire photo collection** includes the shared tray, even photos used in
   other journals. You have to select this option yourself. The other journals
   stay intact. Rearranging keeps requested copies, individual rotations,
   straightening and cut shapes. Crops are fitted to the new slots.
   Choose a journal size and a limit of one to eight photos per page. Open
   **All pages** to drag pages into order or use the arrow buttons. Drag a
   photo between slots or select **Swap** and pick another slot. Undo and
   redo cover layout and print changes. Removing a source photo is permanent.
2. **Print sheets** shows how your photos fit on the selected paper. Choose **Trimmer** for
   shared cuts or **Scissors** for 3 mm gaps. If a different setting saves a
   sheet, the preview offers the change. **Before you print** shows the paper
   count and flags low resolution, labels on photos and missing cut marks.
   New journals start with photo numbers off. If you enable them with less
   than 3 mm between photos, check the warning before printing.
   The A4 PDF starts with a layout plan. The three smaller paper sizes
   export just the photo sheets. Print the indicated pages at 100% / Actual size.
3. **Cut guide** highlights each horizontal cut, then each strip in order.
   Select a print to see **Where it goes**, then **Back to sheet** to resume
   the same step. **Show cut guide** after a download starts at sheet one,
   even if you previewed a later sheet.
   The journal remembers the last exported layout, even after reloading.
   If you change what will print, download the new PDF before following
   the updated guide. The pink highlights stay on screen.
   Check the 100 mm rule on the print before you cut.

Open **Project options** to switch saved journals or try the Amalfi Coast
sample. Sample edits are temporary. **Start with my photos** opens a new
saved journal when you select your own photos. Your journals share a local
photo tray. Clearing the tray keeps photos used in other journals. If another
tab has saved newer edits, choose **Save a copy** to keep both versions.
The app refreshes the tray when switching journals. Add one batch at a time.
While a save is pending, this tab keeps a temporary copy of the journal
settings and layout for reload recovery. Photos stay in IndexedDB. Wait for
**Saved in this browser** before closing the tab. If a photo was deleted
elsewhere and can no longer be recovered, the app asks before leaving a
slot empty in a separate copy.

The starter artwork is generated for the app. The bundled fonts and their
licences live in `public/fonts`. The two sticker tools also have samples
you can open without choosing a file.

In **Sheet sizer**, use **Tile** to keep the measured size of an oversized
sheet. **Scale to fit** shows the smaller print size before download.
**One sheet** warns if the edges will be cropped. Landscape PDF artwork
turns with its frame. In **Cut path**, enter the width of the whole source
image. A new border can extend outside that image. Check the finished
dimensions in the preview. A border chosen during the first trace is applied
before exports become available. If a detected sticker loses its cut line,
export pauses. Check the width of the whole sheet and adjust the border or
blade radius until each sticker has a cut line. If tracing fails, **Retry
trace** keeps the artwork and your settings.

Cut path checks the finished shape, including any border, before making a
PDF. On A4, the trim guide allows 186 × 255 mm after margins and the footer.
The marked PDF allows 180 × 219 mm to keep clear of the registration marks.
If the cut is too large, reduce the width or border, or keep the full size
using SVG or PNG. The PDF options never shrink artwork to fit.

### Choosing photo paper

In **Journal → Print sheets → Paper size**, choose the paper loaded in your
printer. The choice is saved with this journal. A4 is the default for both
new and existing journals. Changing paper repacks the same prints and copies
at their chosen size. Change **Journal size** only if the book itself changes.

| Paper | PDF sheet in mm | Space for photos in mm |
|---|---|---|
| 6 × 4 in | 152.4 × 101.6 | 142.4 × 80.6 |
| 7 × 5 in | 177.8 × 127 | 167.8 × 106 |
| A5 | 148 × 210 | 138 × 189 |
| A4 | 210 × 297 | 200 × 274 |

The inch sizes use landscape sheets to make room for the 100 mm rule.
The available space already accounts for the margins and ruler. Bleed and
gaps take space inside that area. **Rotate to fit** can turn individual
prints on paper while keeping their orientation in the journal. If the
unrotated photos fit on fewer sheets, the app uses that arrangement.

If even one print is too big, the app lists the affected pages and pauses
printing and cutting. Select a photo to edit it or use the suggested
setting if one fits the whole job. A change of paper after export needs
a new PDF before you use the cut guide.

For 6 × 4, 7 × 5 and A5, print all the PDF pages. Select the matching paper
size, choose **Actual size (100%)** and turn off fit-to-page and borderless
enlargement. Measure the rule on the first sheet before printing the rest.
The separate reference card still uses A4. To check a photo’s destination,
select it in **Print sheets** or **Cut guide**.

### Editing a page

Select a numbered thumbnail under the book. **Layouts** opens in **Change layout**
mode for that page. On smaller screens, tap **Layout** below the book to open
the same controls. Choosing a layout updates the selected page. If photos
would lose their slots, you can cancel. Moving a photo cancels a pending
change so you can check the updated count. Use **Add spread** to append a page.
**Delete** beside the page number removes that page after confirmation. Its
photos stay in the tray and **Undo** restores the page.

All six formats have seven extra layouts you can choose by hand.
**Full page · 80%** leaves 10% of the page width or height at each edge.
**Hero at bottom** leaves space above for writing. Two more layouts place
two or three smaller photos above the main image. **Washi & stickers** has
7 mm horizontal tape, 12 mm vertical tape and suggested sticker positions.
The coloured guides appear only in the editor. They reserve space without
adding anything to the photo sheets.

Trying another layout or swapping photos keeps each photo's zoom level.
Select a photo and choose **Turn & fill** to rotate it a quarter turn and
reset the zoom to fill its frame. Different proportions will crop the edges.
For a wider or narrower photo, select **Resize frame** and drag either side.
You can also focus a handle and use the arrow keys for 1 mm steps, or hold
Shift for 0.1 mm. The height stays fixed. **Reset frame width** restores
the layout's width. A custom width belongs to that frame on that page.
Changing its layout or journal size replaces those widths. After resizing,
export a new PDF before cutting.

### Arranging a trip

Dropping two hundred holiday photos in and placing them by hand is two hundred
drags before you have looked at a single page. **Arrange a trip** does the
first pass:

- **Date order** (the default) comes from the capture time inside the file — the EXIF block a
  camera writes — so two cameras on one trip interleave correctly, which file
  names never do. No capture time, and it falls back to the file date, then to
  the name, and says which it used.
- **Spreads break where the days break**, unless you turn that off.
- **One photo per burst.** A trip is forty photographs and a hundred and sixty
  second attempts. Each photo carries a small signature — an 8×8 thumbnail with
  the exposure normalised out — and shots that look alike *and* were taken
  within two minutes of each other are treated as one, with the sharpest kept.
  Both halves matter: the signature alone would collapse two photographs that
  happen to share a horizon, and the clock alone would collapse a burst with
  whatever you turned round and photographed next. The ones it sets aside stay
  in your tray; nothing is deleted.
- **The layout is chosen to suit the photos.** The arranger leaves the seven
  manual layouts for you to choose. It scores the others on how much each crop would
  throw away and how soft it would print at that size, and works back from the
  end of each day so a day of seven photos does not finish with two lonely
  pages.
- **Photos are never reordered to make a layout fit**, and never rotated —
  chronology is the spine of a trip journal, and a sideways horizon is not a
  fix.

What comes out is ordinary spreads. Re-flow them, swap photos, re-crop, delete
one. Undo puts the project back exactly as it was.

The app owns the geometry, so nothing is inferred. Crop, size, rotation and
required DPI are all values the app set. Every sheet it produces carries the
same 100 mm calibration rule, drawn by one function — measure it before you
trust anything else on the page.

## The guided tour

A first visit opens a ten-step walk through the four tools; the **Tour** button
in the top bar replays it. It drives the tool switcher itself, so each step
points at a control that is actually there, and it hands your tool back when it
closes.

The order is the advice. It starts on the reference card whichever tool you
opened it from, because every millimetre the other three promise is measured
against a page you have not checked yet. After that it is one step per thing
that actually goes wrong: printing at anything but 100%, Width meaning the
whole image rather than one sticker, and the 100 mm rule on every sheet being
the last chance to catch a printer that scaled the page.

## Running it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit + PDF acceptance tests
npm run build
```

No backend. Everything runs in the browser; projects and photos live in
IndexedDB.

### Loading tools

Only the selected tool downloads on startup. The first tour starts directly
on Reference card. Returning visitors open their last tool. During a visit,
switching tools keeps the previous workspace and its edits in memory.
A tool that fails to download offers **Try again** without reloading the app.
Failed PDF exports can be retried with the same download button. The retry
loads fresh copies of the affected code and its dependencies. Journal also
waits for its stylesheet before showing the editor.

- Journal opens saved work using the browser's image decoder. Photo metadata,
  duplicate checks, Arrange a trip and sample images load when needed.
  The print preview and cut guide use the same packing code as the PDF.
- PDF generation loads on download. Sheet sizer also needs the PDF libraries
  to open PDF artwork. Its PDF.js worker only runs for PDF input.
- Cut path loads its image processing code and starts tracing on the first
  sticker. PNG and SVG exports can run without a PDF writer.

Previously unused features need a connection to fetch their code. Photos and
projects stay on the device.

## Deploying

Netlify deploys from `main` using the settings in `netlify.toml`.

Keep the internal rewrite from `/assets/retry/:attempt/:file` to
`/assets/tools/current/:file` before the fallback to `index.html`. Each
attempt needs a fresh URL for relative imports. Vite preview applies the
same rewrite for local production tests.

1. Netlify → Add new site → Import from Git → this repo
2. Leave build command and publish directory blank — `netlify.toml` sets them
   (`npm run build` → `dist`)
3. Deploy

Two things worth knowing:

- **Node is pinned to 22.** Vite 8 requires `^20.19.0 || >=22.12.0` and
  Netlify's default image is older, so the build fails without the pin. There
  is a matching `.nvmrc` for local work.
- **There are no environment variables and no Netlify Functions.** v1 is
  entirely client-side: photos never leave the browser, and the PDF is built
  locally with `pdf-lib`. Nothing to configure, nothing to leak.

Ongoing deploys are just `git push origin main`.

## The acceptance tests

All four are physical, and none has been run on paper yet — that part is
yours.

- **S6, the journal:** print it, measure it. If the 100 mm calibration ruler on
  the sheet does not measure 100.0 mm, your printer scaled the page and nothing
  else counts. A 54 mm photo must measure 54 mm.
- **X5, the sizer:** print a real sticker sheet, punch it, **the punch fits.**
- **X1, the card:** the printed card's 100 mm rule measures 100.0 mm and its
  12 mm circle measures 12.0 mm.
- **P5, the cut path:** take a real AI-generated sticker with a wobbly border,
  run it through, **cut it on the plotter.** The edge should be even all the way
  round and match the printed border within a millimetre. Screen preview proves
  nothing here.

Everything short of the paper is checked automatically. `src/lib/pdf.test.ts`,
`refCard.test.ts` and `sizerPdf.test.ts` generate PDFs, inflate their content
streams and measure the boxes that actually got written — so "the artwork is
drawn 190 x 261 mm" and "the ruler is 100.0 mm" are assertions against real
output rather than against the calls that produced it. `e2e/scale.mjs` goes
further: it draws a sticker sheet with discs of an exactly known pixel
diameter, drags a deliberately sloppy line across one in a real browser, and
checks that snap-to-edge recovers the true diameter and that the resulting PDF
puts that disc on paper at the millimetre size it was told to.

```bash
npm test                 # unit + PDF tests
npm run build && npm run preview -- --port 5177 &   # then, against a real browser:
npm run e2e              # journal: drives the UI, generates a PDF, measures it
npm run e2e:scale        # reference card + sheet sizer, same treatment
npm run e2e:cutpath      # cut path builder, against a wobbly-bordered sticker
npm run e2e:trip         # arranging a trip: real JPEGs with real EXIF, in the wrong order
npm run e2e:tour         # guided tour and on-demand loading in the production build
npm run e2e:licences     # the licences page: notices present, focus returned on close
npm run e2e:render       # renders the PDF pages to e2e-out/*.png to look at
```

The journal tests exercise concurrent saves, rapid reloads, journal switching,
sample isolation, undo and redo, paper savings, PDF checks and cutting progress.
Trip tests cover all three photo choices and repeated placements. Scale tests
render the downloaded PDF to check both ends of a landscape sheet and measure
the visible colour in exported stickers. On the production build, the tour
suite counts JavaScript across all startup requests for each tool. It tests
delayed panel loading, broken stylesheets and modules, retained edits and
cancellation during PDF loading. Cut path tests also interrupt a worker,
measure a border chosen during tracing and verify oversized PDF protection.
CI runs lint, the unit tests, the
build and every script above on each pull request. Unit tests run one file
at a time to reduce CPU contention during border measurements.

## Changing the name or a dependency

- **Name:** change `APP_NAME` in `src/lib/app.ts`, then the name in
  `package.json` and `package-lock.json`. A test fails if they disagree, or if the name is written anywhere else. Leave
  the `cutsheet` storage keys alone: saved work lives under them.
- **Dependency:** run `npm run licences`, which rebuilds the in-app licence
  list. A test fails if the list is out of date.

## How it fits together

| Module | Job |
|---|---|
| `data/formats.ts` | The six journal page sizes |
| `data/templates.ts` | 45 hand-drawn layouts + the registry both sets feed |
| `data/generated.ts` | 19 layouts across six sizes, including seven manual choices per size |
| `lib/frames.ts` | Per-page frame widths and crop fitting |
| `lib/refCard.ts` | The scale reference card: shapes, punch bleed, layout |
| `lib/imperial.ts` | Which millimetre sizes really are inch fractions |
| `lib/sheetSizer.ts` | Sizer arithmetic: scale, dpi, fit vs tile |
| `lib/edgeSnap.ts` | Snap-to-edge for the measure tool |
| `lib/sheetSource.ts` | Loading PNG / JPEG / PDF artwork |
| `lib/sizerPdf.ts` | Sizer output: true size, tiling, ruler |
| `lib/pdfDraw.ts` | Millimetre drawing helpers and the one 100 mm ruler |
| `lib/cutpath/edt.ts` | Exact Euclidean distance transform — circular morphology at any radius |
| `lib/cutpath/mask.ts` | P1: median pre-pass, alpha threshold, corner flood fill, route choice |
| `lib/cutpath/ink.ts` | P1 second route: flat-field, gradient, outline masking |
| `lib/cutpath/clean.ts` | P2: open/close, component filter, hole fill, merge detection |
| `lib/cutpath/trace.ts` | P3: marching squares via d3-contour, one polygon per sticker |
| `lib/cutpath/simplify.ts` | P4: RDP + Chaikin, with the node budget |
| `lib/cutpath/offset.ts` | P5/P6: clipper offset, then vector close + open at the blade radius |
| `lib/cutpath/composite.ts` | P7: scanline rasteriser and the border regeneration |
| `lib/cutpath/exportPath.ts` | P7: SVG, PDF, Cricut PNG sizing |
| `workers/cutpath.worker.ts` | P8: the whole pipeline, off the main thread |
| `lib/geometry.ts` | Crop maths: fill, pan, zoom, quarter turns, straighten |
| `lib/quality.ts` | 300/200 dpi bands, rechecked on every zoom |
| `lib/printItems.ts` | Spreads → one flat `PrintItem` list |
| `lib/packer.ts` | Shelf packer: full-width rows for a guillotine |
| `lib/raster.ts` | Canvas rendering, shared by preview and PDF |
| `lib/photoImport.ts` | Photo metadata and near-duplicate signatures |
| `lib/journalPaper.ts` | Journal print sizes and space reserved for the rule |
| `lib/packProject.ts` | Shared layout for the preview, cut guide and PDF |
| `lib/pdfRaster.ts` | High-resolution photo output for the journal PDF |
| `lib/pdf.ts` | Journal output with true-size sheets, ruler, crop marks and an A4 layout plan |
| `lib/db.ts` | IndexedDB persistence |

`PrintItem` is the seam. It carries finished physical size as a chosen value,
never an inferred one, and everything downstream reads only from it.

## Notes on the decisions

**Shelf packing, not maxrects.** The tool is a guillotine. Every row boundary
is one clean horizontal cut across the sheet; within a row the cuts are
straight verticals. Tighter packers produce cuts you cannot physically make.

**Gap defaults to 0 mm.** One cut gives two finished edges. 1/2/3 mm is there
if you want white space or you are using scissors.

**Straighten rotates the crop in pixel space, not normalised space.** Crops are
stored normalised 0..1, but that space is anisotropic for non-square photos —
rotating there would shear the crop. `lib/geometry.ts` does the rotation in
pixels and converts back, and the tests pin both the aspect and the bounds
across a 400-step random walk of zoom/pan/rotate at every angle.

**Resolution is never invented.** The rasteriser targets 300 dpi but caps at
what the source crop actually contains. If that lands under 300 dpi the quality
dot already said so at drop time — it warns, it does not block. Your printer,
your call.

**Crop marks sit on the cut line.** Full-width lane ticks go in the sheet
margin, clear of every photo. The vertical ticks inside a row are drawn on the
cut itself, where the blade removes them — which is what lets the default gap
be 0.

## Spec extensions

The v3 spec's data model is followed as written, with these additions, each
flagged in `src/types.ts`:

- `Placement.straighten_deg` — the spec lists straighten as a feature but the
  model had nowhere to keep the angle. At 0 it degenerates exactly to the
  spec's axis-aligned crop.
- `Placement.shape` — per-slot shape override, so shape is editable without
  mutating shared template seed data.
- `PrintItem.rotation` / `straighten_deg` / `shape` / `copies` / `label` — the
  renderer cannot reconstruct these from `crop` alone, and `label` is the P-ID
  shared between the layout plan and the sheets.
- `OutputSettings.cornerStyle` — see below.

## The scale tools

Two problems that look like one and are not:

1. **Your printer scales.** Print dialogs default to fit-to-page and quietly
   shrink by about 4%. A one-off calibration fixes this forever — that is the
   **reference card**.
2. **A sticker sheet has no inherent size.** A PNG someone sent you is
   2400 x 3300 px. Nothing in the file says the circles should be 12 mm, so
   there is no "correct" percentage to print at. That is the **sheet sizer**.

### Reference card

Circles at 8, 10, 12, 15, 19, 20, 25, 25.4, 32 and 38 mm, squares at 10, 20 and
25 mm, a 100 mm rule and a 1 inch bar. Type any diameter to add your own, in a
row of six so it lays across a sheet of stickers.

**Punch mode** adds 0.5 mm and labels by the punch rather than by what is drawn,
so a circle labelled "12 mm punch" is physically 12.5 mm. A 12 mm punch on a
12 mm printed circle leaves a white rim if you are even slightly off centre; on
a 12.5 mm circle the blade lands inside the ink every time.

Imperial equivalents are only shown where the two systems genuinely agree —
19 mm really is 3/4", 25.4 mm really is 1", and 25 mm is neither. Calling a
25 mm circle an inch is exactly how a punch stops fitting.

### Sheet sizer

```
Drop the sheet in → drag across one circle → type "12 mm"
        ↓
scale = target_mm / measured_px, and every other dimension follows
        ↓
PDF at true physical size → print at 100% → punch
```

No iteration, no eyeballing. The measuring is built for the last pixel rather
than the first: a 400% loupe while you drag, arrow keys for single pixels, and
**snap-to-edge** on release, which searches ±6 px along the drag axis for the
strongest contrast change. That last one is what turns "roughly on the edge"
into "on the edge" — and it matters, because a 0.5 mm slip on a 12 mm circle is
4% out across the whole sheet. The UI says to measure the largest feature you
can find, for the same reason.

**PDFs need no measuring.** A PDF carries real units, so its declared page size
is used directly and the page is embedded as vector rather than resampled. You
can turn that off and measure it by hand if the export declares a nominal size.

**Oversize handling.** Tiling keeps every sticker true size, across sheets with
a 5 mm overlap. Scale-to-fit is offered because people ask for it, and says on
the page itself that it is `SCALED TO n% - NOT TRUE SIZE`. Choosing one sheet
for artwork that does not fit gives you the middle of it at true size, cropped
to the printable box so the warning telling you that is still readable.

### What was deliberately left out

- **Punch guides** — a hairline circle at punch size centred on each detected
  sticker. That needs circle detection, which is a bigger job than it sounds.
  Manual measuring with snap-to-edge is a five-second job; build the guides when
  real sheets prove they are wanted.
- **Per-printer calibration.** If someone's printer is reliably 96%, the app
  could pre-compensate. That hides a problem rather than fixing it. Turn
  fit-to-page off instead.
- **Circle detection via Hough transform.** Same answer: not before there is
  demand.

## Cut path builder

An AI-generated sticker arrives with a white border **painted into the pixels**.
It wobbles, it is soft, and there is no geometry behind it — nothing for a
plotter to follow. Contour detection on that edge gives a drunk path.

So this does not try to clean it. **It discards it and regenerates.** Find the
artwork proper, throw away whatever fake border came with it, build a fresh
mathematically-offset one with a real vector path. That is why it works: it is
not tracing a bad edge, it is replacing it.

Seven stages, six controls:

```
mask → clean → trace → simplify → offset → make cuttable → composite
```

### Two ways to find the artwork

**Paper** floods inward from the corners. **Ink** masks what is darker than the
*local* paper or enclosed by a drawn outline. They fail in opposite directions,
so it is a choice, not a tuning knob.

The paper route's failure is the nasty one, because it is silent. On an
illustrated sheet — sepia foxes on aged cream stock — the pale fur is **2.5%**
away from the paper it sits on. Any tolerance wide enough to clear the paper
amputates it: measured on a fixture built from a real sheet, a 42 mm sticker
comes out 36 mm with its tail gone, and *the sticker count never changes*. So
the app now measures the amputation directly, by re-running the fill at a
tolerance too tight to reach anything but true paper, and says how much is being
eaten before you cut forty of them.

The ink route survives that, because the pale fur is kept by being *enclosed*
rather than by being dark. It also divides the paper out first, which matters:
past about 10% of vignette the flood fill cannot reach a lighter middle from a
darker corner, unreached paper turns into artwork, and separate stickers weld
together.

One thing that bit during the build and is worth knowing: **the ink route reads
the unfiltered image on purpose.** The 3×3 median pre-pass exists to kill JPEG
ringing, and it erases a one-pixel line outright — which is exactly the
structure this route reads. Filtering first lost the pale regions the route
exists to keep, and fragmented 12 shapes into 52.

**The background tolerance does double duty, and that is the mechanism.** Set it
high enough and the flood fill eats the painted-on border too, because that
border is near-white and touching the background. The live magenta overlay is
how you see it happening — and it is also how you catch the known failure, where
a white cloud or a snowman touching the frame gets eaten along with it. The
overlay makes that visible immediately, which is most of the fix; the protect
brush is for the first time it actually costs you.

**Making it cuttable is not a refinement.** A blade has a physical radius and
cannot turn inside it; anywhere the path asks it to, it tears the vinyl. After
offsetting, a vector *closing* removes every concavity tighter than the blade
radius and a vector *opening* rounds every convexity to it. Opening is then
idempotent — which is the precise statement of "the blade can follow this", and
what the tests assert rather than eyeballing a screenshot.

Worth knowing: at a +2 mm border the offset itself already resolves most tight
features, so the blade radius earns its keep mainly at 0 or negative offsets.

**The node budget is enforced on the path that reaches the plotter**, not on the
trace. Offsetting adds nodes — every round join is an arc — so checking earlier
would let a 400-node trace leave as a 700-node cut. If detailed artwork will not
fit, the tolerance is raised automatically and the readout says by how much,
rather than shipping something the plotter chews on.

### Output

| Target | File |
|---|---|
| Universal | SVG — artwork embedded, cut path on its own layer, document sized in mm |
| Cricut | Transparent PNG at exactly 300 dpi, path baked as the alpha boundary |
| Print & trim | PDF with the path as a hairline guide |
| Silhouette | PDF with registration marks — **see the caveat below** |

The Silhouette registration marks follow the published layout (filled square top
left, L-brackets top right and bottom left) but the exact dimensions vary between
Studio versions, and this has **not been verified against a real cut**. The
export says so on the page itself. Run one test sheet before trusting it.

## Open questions from the spec

- **Rounded corners by default?** Not decided in the seed data. It is a project
  setting (`cornerStyle`, default square) plus a per-slot override, so it can
  be answered by using it rather than by guessing.
- **Bleed.** Implemented at 0.3 mm, default off. Worth knowing before you test
  it on paper: overprint only helps if *each* edge gets its own cut, so turning
  it on widens the gap to hold two bleeds plus a waste strip, and you cut twice
  per boundary. It is genuinely incompatible with the one-cut-two-edges
  default — that trade-off is the answer to the open question, not a detail.
- **Column alignment in Trimmer mode.** Not built. Rows only, as the spec said
  to ship.

# Linked JSXGraph lessons

Linked figures require their dependency directory. Leave `embed-resources: false`
and distribute the generated files alongside the HTML page.

Use two sibling checkouts named jsxgraph and jsxgraph-quarto. The scene filter
takes its runtime from the standard source build at the full revision in
[surface-runtime.json](../surface-runtime.json). That file pins the commit and
the sha256 of the four runtime files: `jsxgraphcore.js`, `jsxgraph.css` and the
two plugin bundles `jsxgraph-surface.js` and `jsxgraph-time.js`. The existing
extension's release files and its ordinary code blocks are unchanged. No
generated JS bundle is committed. From this checkout with Node 24, GNU Make,
Python 3, Quarto 1.8.27 and a clean sibling JSXGraph tree:

```sh
git clone https://github.com/aacchhee/jsxgraph.git ../jsxgraph
git -C ../jsxgraph checkout --detach "$(node -p "require('./surface-runtime.json').commit")"
(cd ../jsxgraph && npm ci && make core surface)
python3 scripts/sync-surface.py
python3 scripts/sync-surface.py --check
quarto render surface.qmd
quarto render horizontal.qmd
quarto render clock.qmd
quarto render inline.qmd
quarto render scene3d.qmd
quarto render gallery.qmd
quarto render surface.qmd --to docx
python3 -m http.server 4321 --bind 127.0.0.1
```

Skip the clone if the checkout exists. `make surface` builds the plugin bundles
from the ES modules in `extensions/surface/`. The strict sync checks the commit,
a clean tree and every hash. While you work on the plugin itself, run
`python3 scripts/sync-surface.py --dev` instead. It copies the current files
without those checks. Never release a `--dev` copy.

The sync copies these files to `_extensions/jsxgraph/resources/linked/`
(gitignored):

| File | From | Role |
| --- | --- | --- |
| jsxgraphcore.js, jsxgraph.css | `distrib/` | JSXGraph |
| jsxgraph-surface.js | `distrib/` | surface lessons and 3D plots |
| jsxgraph-time.js | `distrib/` | 2D time lessons only |
| explorer.css | `extensions/surface/` | lesson styles, scoped to `.sx` |
| scenes.json | `extensions/surface/` | scene names, attributes, languages, messages and descriptions |

Open /surface.html, /horizontal.html, /clock.html, /inline.html,
/scene3d.html or /gallery.html. Serve the files over HTTP because the Quarto loader fetches
local dependencies. Copy the built _extensions/jsxgraph directory to another
Quarto project to use the filter. Keep the generated resource directory.
The plain version runs from extensions/surface/index.html in the JSXGraph tree.

Readers need Safari 15.4, Chrome or Edge 98, Firefox 94 or newer: the plugin
bundles are not transpiled. In an older browser a surface figure shows "Cannot
display this figure. This browser is too old for this interactive figure. …"
with the minimum versions. A browser that cannot even parse the bundles shows
the loader's "Cannot display this figure." message.

## Teaching examples

Set `filters: [jsxgraph]` and use an empty fenced CodeBlock. This is the node
type the assessment filters inspect. There is no raw HTML or JavaScript in QMD.

To use the linked scenes with a separate filter for ordinary JSXGraph boards,
install this copy as `_extensions/jsxgraph-scenes`. Run `jsxgraph-scenes` before
the ordinary board filter. The `jsxgraph-scenes` copy handles blocks with a
`scene` in the fence or in the front matter and passes other blocks on to the
next filter. Without another JSXGraph filter after it, ordinary blocks are shown
as source code.

````markdown
```{.jsxgraph scene="explorer" expression="7xy/e^(x^2+y^2)" x="0.5" y="0.25" overlays="direction"}
```

```{.jsxgraph scene="road" x="0.8"}
```
````

| Attributes in the same fence | Activity |
| --- | --- |
| scene="slope" angle="45" | Rotate the unit direction at (2, −1) on sin(xy) |
| scene="level" c="1" | Intersect the bowl with a horizontal plane, down to a single point |
| scene="saddle" angle="45" | Compare t² cos(2θ) at 0°, 45° and 90° |
| scene="plane" a="2" | Compare the rates −4 and −2√2 on the hemisphere |
| scene="clock" a="1" t="2" | Two time plots with open and closed endpoints |
| scene="circuit" t="0" | Voltage and phase from one time slider |
| scene="horizontal" assessment_id="horizontal" | Unanswered point picker without derivative controls |
| scene="plot3d" spec='{…}' | A 3D plot of the objects in `spec` (see below) |
| scene="parametric" | A translucent torus with a helix and normal vectors |
| scene="mobius" | A Möbius strip: two-sided shading, curves across the seam, a point on the strip |
| scene="intersect" | A paraboloid and a plane as two graphs, and their intersection curve |
| scene="vectors" | Gradient and normal at a draggable point, and three vectors a, b, a × b |
| scene="wave" a="1" | z = a sin x cos y with a slider and Play for a ∈ [0, 2] |
| scene="coordinates" | Graphs in spherical and cylindrical coordinates, and x = f(y, z), y = f(x, z) |
| scene="planes" | A plane by point and normal, a line by point and direction, the trace curve |
| scene="frenet" s="1" | Viviani's curve with T, N, B, the osculating circle and κ, τ; Play moves the point |
| scene="critical" | Critical points classified by the second-derivative test, with examples |
| scene="lagrange" | Extrema of xy on x² + y² = c with ∇f, ∇g and λ |

Angles are in degrees. The Slope and Saddle sliders wrap negative angles,
so `angle="-45"` selects 315°. Initial parameters snap to the same steps as
the slider. For an editable explorer, supply both x and y or omit both.
Use `overlays="gradient,direction"` and `angle="-45"` to show both arrows.

The scene definitions live in the plugin, not in this extension:
`scenes.json` lists each scene with its module (`surface` or `time`), the
attributes it accepts, its language and its text, and `presets.js` and
`time.js` hold the behaviour. The filter reads `scenes.json` when it renders.
An unknown scene stops the render with the list of valid names. An attribute
the scene does not take (from x, y, a, s, t, c, angle, expression, overlays and
spec) gives a warning and is dropped. On `wave` and `frenet`, `a` and `s` set
the initial value of the scene's parameter (clamped to the slider). The loader knows no scene names. It
gets the module, language and messages of each scene from the filter.

Non-HTML output uses the scene's short mathematical explanation from
`scenes.json`. Set `fallback="…"` to supply an alternative, including a
translated exercise prompt. The same text follows each figure in a hidden
paragraph: the figure's views (the 3D view, or both time plots) and its frame
point to it with `aria-describedby`, so screen readers can read it while
JavaScript runs. A frame gets its own copy of the text for the views inside
it. Destroying a figure leaves the paragraph in place. The time plots are also
named by their titles. A frame's title names the figure in its language
("Interactive figure: …", "Interaktiv figur: …"). When the page is printed, a
figure that has not been mounted yet (an inline figure or a lazy frame that was
never scrolled into view) prints this text instead of an empty box.

### 3D plots

The `plot3d` scene draws the objects of its `spec` attribute. `spec` is a JSON
object of at most 8 KB. Write it in single quotes so that the JSON can use
double quotes. Without `spec` the scene shows a default plot. Give every block
with `spec` a `fallback="…"` that describes your figure: the description of
`plot3d` in `scenes.json` belongs to the default plot. Without it the filter
warns and uses a generated text that only counts and names the object types.

````markdown
```{.jsxgraph scene="plot3d" spec='{"objects":[{"id":"bowl","type":"graph","z":"x^2+y^2","x":[-1.5,1.5],"y":[-1.5,1.5]},{"id":"rings","type":"levels","of":"bowl","levels":5,"on":"both"}]}' fallback="The bowl z = x² + y² with five level curves on the surface and on the floor."}
```
````

Object types are `graph` (also `axis: "x"` or `"y"`), `parametric`,
`cylindrical`, `spherical`, `plane`, `curve`, `line`, `vector`, `point`,
`levels`, `intersection`, `gradient`, `normal` and `frame`. Optional keys are
`box`, `boxAspect`, `camera`, `resolution`, `zClip`, `controls` and `params`
(sliders, with Play for animated ones). Expressions use the same restricted
parser as the explorer, with x and y, u and v, t, r, theta, phi or rho, and the
declared parameters. The plugin README in `extensions/surface/` documents every
key. [scene3d.qmd](../scene3d.qmd) shows the 3D scenes and a shared frame.

A spec has limits. Ids start with a letter and are not `constructor` or
`prototype`. There are at most 32 objects, and a work budget allows about 15
curved surfaces plus 64 level curves, or 8 intersections at resolution 250.
A spec over the budget shows an error at `objects` in the figure.

### The 3D gallery

[gallery.qmd](../gallery.qmd) mounts one window per ready-made scene, inline
and shared: `mobius`, `intersect`, `vectors`, `wave`, `coordinates`, `planes`,
`frenet`, `critical` and `lagrange`, and `wave` once more with `lang="nb"`.
Each window has a heading, one paragraph and the scene's description as its
fallback (`<noscript>`, non-HTML output, or the error state).

### Languages

`scenes.json` gives each scene a `lang` and an English `description`; new
scenes and the time scenes also have `i18n.nb.description`. A block's
`lang="nb"`, or `lang: nb` in the document, selects the Norwegian description
as the fallback, the Norwegian load and display messages, and the Norwegian UI
strings (`labels.nb` in `scenes.json`: controls, Play, Copy link, the curvature
readout, the critical point and Lagrange readouts, the explorer's buttons,
headings, notes, examples and messages, and the titles and readout of the time
scenes, whose numbers then use a decimal comma). Formula error messages from
the parser stay in English. A scene whose own language is Norwegian
(`horizontal`) stays Norwegian.

### Shareable links

With `share="true"` on a block, or `jsxgraph: {scene-share: true}` in the
front matter (and `share="false"` on a block to opt out), a surface scene keeps
its state in the page address: camera, slider values, points, controls, and
for explorers the point, angle, overlays and formula. A **Copy link** button
copies the address. The entry is `#sx.<key>=<payload>`; other parts of the hash
are kept, and the address is changed with `history.replaceState`, so the back
button is not affected. The key is the block identifier (`#planes-demo`), else
the scene name with `-2`, `-3`, … for repeats in document order. Following a heading keeps shared entries alongside the anchor. Pasting
a different shared link for the same page updates the matching figures in
place.

A block identifier also becomes the element id, so a page can link to the
figure. For a frame it is also the id that the assessment bridge answers to,
so the frame's `id` and its bridge id stay the same. An identifier that another
block uses as `assessment_id` or `iframe_id`, or that an earlier scene already
uses, would give two elements one id: the filter warns and the figure keeps a
generated id. Blocks with `assessment_id` or `iframe_id` use that id.

Sharing is always off for blocks with `assessment_id` or `iframe_id`: a link
must not carry an answer. Time scenes are not shared.

The loader reads `sx.<key>` when the scene mounts and passes on only a
payload that matches `^[A-Za-z0-9_-]{1,4000}$` (a hash over 8000 characters is
ignored). The plugin decodes it into a small plain JSON object and validates
every field again (ranges, known ids, the formula through the restricted
parser); invalid fields are skipped. Inline scenes write the hash themselves.
A frame posts `{type: 'jsxgraph-share', key, payload}` to the page; the loader
accepts it only from that frame's window, for that frame's key and with a
payload matching the pattern, writes the hash and answers with
`{type: 'jsxgraph-share-url', key, url}`, which the frame's Copy link uses.
When navigation changes a frame's entry, the loader forwards it as
`{type: 'jsxgraph-share-restore', key, entry}`. The frame accepts only its
own key from its parent and validates the decoded state again.

## Frames, lazy frames and inline scenes

Each scene is one of three kinds:

| Mode | When | What the page gets |
| --- | --- | --- |
| eager frame | the block has `assessment_id` or `iframe_id`, or `frame="eager"` | a sandboxed iframe, filled at once |
| lazy frame | default for a block without `assessment_id` or `iframe_id` | a sandboxed iframe, filled when it comes within 300 px of the viewport |
| inline | `frame="inline"` on the block, or `jsxgraph: {scene-frame: inline}` in the front matter | a `div.jsxgraph-scene` in the page, mounted when it comes into view |

A scene with `assessment_id` or `iframe_id` is always an eager frame, because
assessment hosts such as CTM address it as an `<iframe id>`. The filter warns if
such a block asks for another mode. A block identifier alone does not make a
frame eager. Frames keep the iframe markup and the assessment bridge, and the
iframe `id` is always the id that its bridge answers to.

The loader fetches each file once per page, when the page loads, so lazy
scenes need no network later. Frames get the stylesheets, `jsxgraphcore.js`
and one bundle as `data:` URLs (time scenes get `jsxgraph-time.js`, every
other scene `jsxgraph-surface.js`). Every frame still parses its own copy of
JSXGraph and keeps its own state, camera and boards.

Inline scenes share one runtime per page. The loader adds the stylesheets as
`<style>` and the scripts as `blob:` URLs once, in order, and then mounts each
scene into its `div`. The `div` takes the block identifier as its id (else a
generated id) and the scene's `lang`. Its `figure` property is the lesson
handle. Inline scenes have no assessment bridge, and leaving the page destroys
them. The lesson styles are scoped to `.sx`, so they do not touch the rest of
the page. [inline.qmd](../inline.qmd) mixes two inline scenes with an assessed
frame.

Ordinary `.jsxgraph` code blocks can share a page with inline lessons. Each
ordinary board loads the released core in its own sandboxed data-URL frame.
The inline figures use a single fork build in the page. The two runtimes have
separate `JXG` globals. Ordinary blocks still need their own local assets for
offline use and require a browser policy that permits data-URL frames.

At most six surface WebGL contexts are live across a page. When more
figures could run, visible frames take slots and the inline figures share
the rest. A frame leaving the viewport returns its slot before another
frame receives it. Figures without a slot use the CPU wireframe or an
offscreen snapshot until a context is available.

With `format: dashboard`, put each scene in a card (`::: {.card}`): outside a
card the layout can shrink a scene to 180 px.

A hidden figure (for example in an inactive tab) waits for a positive layout
width. The parent accepts size messages only from its own frames. Page
teardown releases resources. If a local file cannot be loaded, the scene shows
the `loadError` message of its language from `scenes.json`, for example
"Figuren kunne ikke lastes inn. Last siden på nytt." on a Norwegian scene.

## Answer collection and the CTM boundary

Use the [local parent](../horizontal.qmd) to exercise two independent
providers. The iframe registers one QuartoAssessment response for both views.
The JSON is {"point":null} or {"point":[x,y]}. The parent validates frame,
assessment ID, protocol, version and request ID. The extra jsxgraph-selection
event invalidates pending checks and removes the previous grade. Typing in
a coordinate field immediately clears the previous answer. Enter or Set point
commits the new pair. Any other asynchronous host must also invalidate pending
checks when it receives a selection change.

The [CTM example](../examples/ctm-horizontal.qmd) is a sibling math-exercise
block with a Python checker. The exact equations 4x(x²−1)=0 and 2y=0 give
(−1,0), (0,0) and (1,0). The middle solution is a saddle. The host separately
applies the stated Euclidean pointing tolerance 0.08. It validates the JSON
and ignores display data. Hints have no effect on acceptance.

CTM Assessment 0.13.0 at 8a779d4 with ctm-libs 0.9.0 at 972cae3 and
math-exercise 0.11.0 at 39df17e was inspected separately. A scratch render
using the component copies, offline-system.scss and a test manifest with
the expected versions reproduced the explicit local MathJax rejection in
ctm-libs/lua/assets.lua. It checks every .jsxgraph CodeBlock before the
extension runs. These scenes require no MathJax, but the host still stops.
There was no switch to CDN mode. Full CTM offline rendering and its handling
of in-flight edits remain unverified. The working parent is an independent
demonstration of the bridge.

## Checks

Render the six HTML pages first (surface, horizontal, clock, inline, scene3d
and gallery). In ../jsxgraph, the plugin has its own unit
and browser tests (see its `extensions/surface/README.md`).

```sh
(cd ../jsxgraph && node --test 'extensions/surface/test/*.test.js')
CHROMIUM=/opt/pw-browsers/chromium python3 tests/linked.py
JXG_TEST_PLAYWRIGHT=/path/to/playwright/index.mjs node --test
git checkout screenshots
```

`tests/linked.py` uses Python Playwright and Chromium. Set CHROMIUM to the
executable; the default is /opt/pw-browsers/chromium if it exists, else
/usr/bin/chromium. It starts a loopback HTTP server, measures two loads,
switches offline after load, and checks real UI interactions, 320 px touch
emulation, disposal, hidden tabs, the parent and the example checker. Map
and orbit drags each run five warm-up frames and 30 measured pointer moves
with SwiftShader. The test prints median and p95 frame intervals. If p95 exceeds
50 ms, it measures the same drag twice more to check for scheduling delays
on shared runners. Both repeats must meet the limit. Set
`JXG_DRAG_P95_MS=25` for the strict 25 ms target on an idle machine.
The linked CI job uses `JXG_DRAG_P95_MS=off` to check all drag samples without a timing threshold.

The test checks that frames with an explicit assessment id load at once and
lazy frames only near the viewport,
that inline.qmd transfers JSXGraph once and still grades its framed scene,
the Norwegian load error, and the 3D plots on scene3d.qmd. On gallery.qmd it
mounts every window, plays `wave` (a changes within a second), reads the
frenet κ readout, the four critical points, the λ readout and the Norwegian
Play button, and round-trips shared links: the `planes` camera and the
`lagrange` point survive a reload, and a shared frame on scene3d.qmd writes the
page hash through the share bridge. The run overwrites
the [desktop](../screenshots/desktop.png) and [phone](../screenshots/phone.png)
screenshots; restore them with `git checkout screenshots` unless you mean to
update them.

### Test amendments

- M9 (visibility on the `level` lesson): the visible far-arc point is
  [1, 0, 1], not [0, 1, 1] as first specified. At the reset camera (azimuth
  −0.55, elevation 0.52, z shown at 0.74 of the box) the sight line from
  (0, 1, 1) re-enters the bowl near (−1.70, −1.77, 6.0), inside the domain, so
  that point really is hidden. The explorer's browser test ray-casts through
  the displayed box and agrees with `isOccluded`.

### Measuring this build

After syncing, run this command in the Quarto checkout to count the raw
plugin bytes added to a plain page. The total excludes JSXGraph itself,
the 2D time bundle and the HTML wrapper.

```sh
wc -c _extensions/jsxgraph/resources/linked/jsxgraph-surface.js _extensions/jsxgraph/resources/linked/explorer.css
```

For network costs, `tests/linked.py` prints the measured cold and warm
transfer sizes and time to first use for the plain explorer and the
three-figure Quarto lesson. These are the first and second visits in one
headless Chromium context at 1280 × 940 CSS pixels. The loopback server uses
uncompressed HTTP and a one-hour cache lifetime. The browser's transfer
size includes estimated headers. The timer stops once the answer API
and map SVG are available and two animation frames have run.

Record the runtime commit, browser version and machine load with the
results. SwiftShader timings depend on host CPU use. These checks do
not measure phone hardware or network loss before initial loading.

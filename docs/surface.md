# Linked JSXGraph lessons

Use two sibling checkouts named jsxgraph and jsxgraph-quarto. The scene filter
takes its runtime from the standard source build at the full revision in
[surface-runtime.json](../surface-runtime.json). The existing extension's
release files and its ordinary code blocks are unchanged. No generated JS
bundle is committed. From this checkout with Node 24, GNU Make, Python 3,
Quarto 1.8.27 and a clean sibling JSXGraph tree:

```sh
git clone https://github.com/aacchhee/jsxgraph.git ../jsxgraph
git -C ../jsxgraph checkout --detach "$(node -p "require('./surface-runtime.json').commit")"
(cd ../jsxgraph && npm ci && make core)
python3 scripts/sync-surface.py
python3 scripts/sync-surface.py --check
quarto render surface.qmd
quarto render horizontal.qmd
quarto render clock.qmd
quarto render surface.qmd --to docx
python3 -m http.server 4321 --bind 127.0.0.1
```

Skip the clone if the checkout exists. Open /surface.html, /horizontal.html
or /clock.html. Serve the files over HTTP because the Quarto loader fetches
local dependencies. Copy the built _extensions/jsxgraph directory to another
Quarto project to use the filter. Keep the generated resource directory.
The plain version runs from extensions/surface/index.html in the JSXGraph tree.

## Teaching examples

Set `filters: [jsxgraph]` and use an empty fenced CodeBlock. This is the node
type the assessment filters inspect. There is no raw HTML or JavaScript in QMD.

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

Angles are in degrees. The Slope and Saddle sliders wrap negative angles,
so `angle="-45"` selects 315°. Initial parameters snap to the same steps as
the slider. For an editable explorer, supply both x and y or omit both.
Use `overlays="gradient,direction"` and `angle="-45"` to show both arrows.

The scene definitions are in the plugin's presets.js and time.js. For more
options see its README. Quarto collects resources once per page. Only the
2D assets are requested by the time activities. Sandboxed srcdoc frames
instantiate their own state, including camera and board. The parent caches
the local bytes and accepts size messages only from its own frames. A hidden
figure waits for a positive layout width. Page teardown releases resources.
Non-HTML output uses a short mathematical explanation. Set `fallback="…"` to
supply an alternative, including a translated exercise prompt.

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

```sh
node --test tests/board-layout.test.mjs tests/graph-editor.test.mjs ../jsxgraph/extensions/surface/math.test.cjs
python3 tests/linked.py
```

The second command uses Python Playwright and system Chromium (override
CHROMIUM to change executable). Render the three HTML pages first. It starts
a loopback HTTP server, measures two loads, switches offline after load,
and checks real UI interactions, 320 px touch emulation, disposal, hidden tabs,
the parent and the example checker. See [desktop](../screenshots/desktop.png)
and [phone](../screenshots/phone.png).

One Chromium 154 headless run, Linux, 1280 × 940 CSS pixels, no throttling,
uncompressed HTTP and max-age 3600. Browser transferSize includes estimated
headers. First usable here means live answer API, map SVG and two animation
frames. Cold and warm are first and second visits in the same context.

| Page | Cold bytes | Warm bytes | Cold ms | Warm ms |
| --- | ---: | ---: | ---: | ---: |
| Plain | 1,079,785 | 0 | 682 | 327 |
| Three-figure Quarto lesson | 1,855,287 | 0 | 751 | 541 |

The plain plugin adds 73,756 raw JS/CSS bytes beyond JSXGraph and the HTML
wrapper. The shared JSXGraph JS and CSS total 1,001,781 bytes. Thirty
synthetic drag samples after five warmups, one move per animation frame,
gave median / p95 intervals of 16.7 / 16.9 ms on the map and 19.1 / 24.2 ms
while rotating. This is local timing, not a device guarantee. Real phones,
alternate browser engines and a network outage before initial loading were
not tested. The plain README covers numerical and projection limits.

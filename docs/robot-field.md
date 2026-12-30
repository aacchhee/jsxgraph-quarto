# A reusable robot field

Start with [the wall exercise](../examples/robot-field.qmd) and its [mat](../examples/robot-field.json).
Render it with CTM Assessment and this extension. For an ungraded board use
`filters: [jsxgraph]` and just the first block. Each board reads local data at
render time. No request to a robot or a model repository is made in class.

## Reproduce the reviewed runtime

Use a separate branch for these changes. The Quarto changes apply to main,
to the combined fixes in PRs 9, 10 and 11, and to the linked-surface branch.
Keep the course's linked assets and scene filter on that branch. In each
project use the complete combined extension, including its original runtime.

The tested 2D build uses the fixes on JSXGraph main at
`b9e4ea3ccdea20f3b2433ccbd8258f7e603e7c5b`. In a checkout of that revision
run `npm ci` and `make core`. Then run the following from the filter checkout.

```sh
python scripts/stage-robot-core.py ../jsxgraph path/to/course/_extensions/jsxgraph
```

The script verifies the build and installs it with its licence. Only boards
with `robot_field` use it. Without that optional build the filter honours the
usual runtime settings. A linked scene keeps its own compatible core.

## Share the same mat

```{.jsxgraph robot_field="robot-field.json" robot_profiles="bobb3e.yml" robot="bobb3e" aspect_ratio="1400/720"}
const editor = JXG.RobotField.createBoard(BOARDID);
```

Copy the robot's `simulation.yml` from ev3-models beside the lesson as
`bobb3e.yml`. Select a key with `robot` to override a saved profile.
Omit both attributes to use the file's robot or the standard classroom drive.
For programmatic layouts use `robot_field="true"` and pass a document.

```js
const R = JXG.RobotField;
const mat = R.field([R.wall(925,360,50,420), R.strip(570,360,50,420,1,17)],
                    R.start(220,360,0));
const view = R.createBoard(BOARDID, {document:mat, editable:'all'});
const fieldJSON = JSON.stringify(view.document(true));
```

`robot-field` v1 uses a 1400 × 720 mm mat with an upper-left origin. X goes
right, Y down. Angles run clockwise in degrees from right. Start is the axle
centre. Up to 24 rectangles use centre, width and height. The optional sixth
argument to strip is measured reflected light in integer percent, 0 to 100,
independent of the EV3 colour ID. The default percentages for black through
brown are 8, 22, 35, 62, 47, 78 and 17. The last patch covers earlier patches.

A field-only document carries the start. `view.document()` adds wiring and
geometry. `R.encodeRobot(setup)` gives a separate `robot-profile` document.
`R.decode(document, currentSetup)` applies a mat or profile while preserving
its counterpart. A profile has a wheel pair, forward sign, spacing and diameter
in mm, four ordered sensor types, optional drive ratio, offsets, colour order
and spacing. `R.robot({model:'bare', motors:['B']})` is a stationary test brick.
Use `R.preset(catalogue, id)` to validate a YAML dictionary entry.

## Assessment

The default allows moving just the robot. Use `editable:false` for display
or `'all'` for an editor. A drag snaps to 5 mm. Arrows move by 10 mm, or by
1 mm with Shift. With `assessment_id` call `editor.register()` in the
assessment frame. The answer contains version and pose. All-object editors
also report items. Grade against the instructor's known walls and sensor
offset, as in the example. A student can submit arbitrary values.

The board draws geometry, live range and supplied poses. The Studio engine
executes programs, samples surfaces and calculates trajectories. A saved
field contains no lesson, answer key, trace or recording.

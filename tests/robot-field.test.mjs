import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cleanup, findQuarto, renderProject } from './support/render.mjs';

const R = createRequire(import.meta.url)('../_extensions/jsxgraph/robot-field.js').RobotField;
const mat = JSON.parse(readFileSync(new URL('../examples/robot-field.json', import.meta.url)));
test('one mat, different robots, independent portable documents', () => {
  const bare = R.robot({model:'bare', motors:['B']});
  const setup = R.decode(mat, bare);
  assert.deepEqual(setup.sensors, ['', '', '', '']);
  const fixed = R.encode({...setup, source:'lesson', trace:[[10]], readings:[4]});
  assert.deepEqual(fixed, {...mat, robot:bare});
  const second = R.decode(R.encodeRobot(R.robot({sign:-1})), setup);
  assert.equal(second.sign, -1);
  assert.equal(second.model, '');
  assert.deepEqual(R.encode(second, true), mat);
  setup.items[0].x = 1100;
  assert.equal(fixed.field.items[0].x, 925);
  assert.equal(second.items[0].x, 925);
});
test('reflectance is independent of colour ID', () => {
  for (const level of [0, 33, 100]) {
    const field = R.field([R.strip(400, 250, 40, 40, 1, level)]);
    assert.equal(R.encode(R.decode(field), true).field.items[0].reflection, level);
  }
  for (const level of [true, null, -1, 100.1, 50.5]) {
    assert.throws(() => R.field([{...R.strip(400, 250, 40, 40), reflection:level}]));
  }
});
test('rays include the edges of the wall, matching the exercise', () => {
  const s = R.decode(mat);
  assert.equal(R.range(s), 600);
  for (const y of [150, 570]) assert.equal(R.range({...s, x:620, y}), 200);
  for (const y of [149, 571]) assert.equal(R.range({...s, x:620, y}), 700);
  assert.equal(R.range({...s, heading:-90}), 280);
  assert.equal(R.range({...s, heading:180}), 140);
  assert.equal(R.range({...s, x:619.5}), 200);
  assert.equal(R.range({...s, x:618.5}), 202);
});
test('bad field, unknown preset, collision and stale profile fail explicitly', () => {
  for (const bad of [{units:'cm'}, {version:2}, {start:R.start(840,360)}, {start:null},
    {field:{...mat.field, items:Array(25).fill(mat.field.items[0])}}]) {
    assert.throws(() => R.decode({...mat, ...bad}));
  }
  assert.throws(() => R.preset({},'missing'));
  assert.throws(() => R.preset({a:{ports:'BC'}},'a'));
  assert.throws(() => R.robot({model:'bare', motors:['B','B']}));
  assert.throws(() => R.robot({colorOrder:[4,1]}));
  assert.throws(() => R.robot({ports:'AA'}));
});
const quarto = findQuarto();
test('Quarto embeds the helper and YAML selection in the opted-in frame only', {skip:!quarto}, () => {
  const doc = ['---','filters: [jsxgraph]', 'jsxgraph:', '  src_mjx: ""', '---', '',
    '```{.jsxgraph robot_field="mat.json" robot_profiles="bot.yml" robot="demo"}',
    'const field = JXG.RobotField.createBoard(BOARDID);','```','',
    '```{.jsxgraph}', 'const regular = JXG.JSXGraph.initBoard(BOARDID, {});','```',''].join('\n');
  const files = {'index.qmd':doc, 'mat.json':JSON.stringify(mat),
    'bot.yml':'demo:\n  ports: BC\n  diameter: 56\n  spacing: 120\n  sign: -1\n  sensors: ["", "", color, ultrasonic]\n'};
  const r = renderProject({quarto, files, doc:'index.qmd'});
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.frames.length, 2);
    const scripts = frame => [...frame.html.matchAll(/data:text\/javascript;base64,([A-Za-z0-9+/=]+)/g)]
      .map(m => Buffer.from(m[1], 'base64').toString()).join('\n');
    assert.ok(scripts(r.frames[0]).includes('JXG.RobotField.selection'));
    assert.ok(!scripts(r.frames[1]).includes('JXG.RobotField'));
  } finally { cleanup(r.dir); }
});

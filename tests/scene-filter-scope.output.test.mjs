import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, extensionDir, findQuarto, renderProject } from './support/render.mjs';

const quarto = findQuarto();

test('the copy installed as jsxgraph-scenes leaves ordinary boards to the next filter', { skip: !quarto }, (t) => {
  const sceneDir = '_extensions/jsxgraph-scenes/';
  const files = {
    'index.qmd': `---
filters: [jsxgraph-scenes, jsxgraph]
---

~~~{.jsxgraph #lesson scene="planes"}
~~~

~~~{.jsxgraph assessment_id="ordinary"}
const board = JXG.JSXGraph.initBoard(BOARDID, {boundingbox: [-2, 2, 2, -2]});
board.create('point', [1, 0]);
~~~
`,
    '_extensions/jsxgraph/upstream-runtime.json': '{"runtimeVersion":"1.14.2"}',
    [sceneDir + 'resources/linked/scenes.json']: '{"scenes":{"planes":{"module":"surface","description":"Planes"}}}'
  };
  for (const file of ['_extension.yml', 'upstream-runtime.json', 'lua/jsxgraph.lua', 'lua/linked.lua', 'linked-loader.js', 'graph-editor.js']) {
    files[sceneDir + file] = readFileSync(join(extensionDir, file));
  }
  for (const file of ['jsxgraphcore.js', 'jsxgraph.css', 'jsxgraph-surface.js', 'explorer.css']) {
    files[sceneDir + 'resources/linked/' + file] = '';
  }
  const result = renderProject({ quarto, files, doc: 'index.qmd' });
  t.after(() => cleanup(result.dir));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.html, /id="lesson"[^>]*data-linked=/);
  assert.equal(result.frames.length, 1);
  assert.match(result.frames[0].element, /id="ordinary"/);
  const core = result.frames[0].html.match(/<script src="([^"]+\/jsxgraphcore\.js)">/)?.[1];
  assert.equal(core, 'https://cdn.jsdelivr.net/npm/jsxgraph@1.14.2/distrib/jsxgraphcore.js');
  assert.match(result.frames[0].html, /board\.create\('point', \[1, 0\]\)/);
});

test('the copy installed as jsxgraph-scenes draws blocks whose scene is set in the front matter', { skip: !quarto }, (t) => {
  const sceneDir = '_extensions/jsxgraph-scenes/';
  const files = {
    'index.qmd': `---
filters: [jsxgraph-scenes]
jsxgraph:
  scene: planes
---

~~~{.jsxgraph #lesson}
~~~
`,
    [sceneDir + 'resources/linked/scenes.json']: '{"scenes":{"planes":{"module":"surface","description":"Planes"}}}'
  };
  for (const file of ['_extension.yml', 'upstream-runtime.json', 'lua/jsxgraph.lua', 'lua/linked.lua', 'linked-loader.js', 'graph-editor.js']) {
    files[sceneDir + file] = readFileSync(join(extensionDir, file));
  }
  for (const file of ['jsxgraphcore.js', 'jsxgraph.css', 'jsxgraph-surface.js', 'explorer.css']) {
    files[sceneDir + 'resources/linked/' + file] = '';
  }
  const result = renderProject({ quarto, files, doc: 'index.qmd' });
  t.after(() => cleanup(result.dir));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.html, /id="lesson"[^>]*data-linked=/);
});

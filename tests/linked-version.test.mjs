import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, findQuarto, renderProject } from './support/render.mjs';

const quarto = findQuarto();
test('a change in a scene asset changes the dependency URL', { skip: !quarto }, t => {
  function url(core) {
    const dir = '_extensions/jsxgraph/resources/linked/';
    const files = {
      'index.qmd': '---\nfilters: [jsxgraph]\n---\n\n~~~{.jsxgraph scene="planes" fallback="Planes"}\n~~~\n',
      [dir + 'scenes.json']: '{"scenes":{"planes":{"module":"surface","description":"Planes"}}}',
      [dir + 'jsxgraphcore.js']: core,
      [dir + 'jsxgraph-surface.js']: '// surface',
      [dir + 'explorer.css']: '/* explorer */',
      [dir + 'jsxgraph.css']: '/* core */'
    };
    const result = renderProject({ quarto, files, doc: 'index.qmd' });
    t.after(() => cleanup(result.dir));
    assert.equal(result.status, 0, result.stderr);
    return result.html.match(/src="([^"]*jsxgraph-linked[^"]*\/linked-loader\.js)"/)[1];
  }
  assert.notEqual(url('// first'), url('// second'));
});

test('surface and time pages share one version for the same staged runtime', { skip: !quarto }, t => {
  function version(scene, time = '// time') {
    const dir = '_extensions/jsxgraph/resources/linked/';
    const files = {
      'index.qmd': `---\nfilters: [jsxgraph]\n---\n\n~~~{.jsxgraph scene="${scene}" fallback="Figure"}\n~~~\n`,
      [dir + 'scenes.json']: '{"scenes":{"planes":{"module":"surface"},"clock":{"module":"time"}}}',
      [dir + 'jsxgraphcore.js']: '// core',
      [dir + 'jsxgraph-time.js']: time,
      [dir + 'jsxgraph-surface.js']: '// surface',
      [dir + 'explorer.css']: '/* explorer */',
      [dir + 'jsxgraph.css']: '/* core */'
    };
    const result = renderProject({ quarto, files, doc: 'index.qmd' });
    t.after(() => cleanup(result.dir));
    assert.equal(result.status, 0, result.stderr);
    return result.html.match(/jsxgraph-linked-([^/"]+)\/linked-loader\.js/)[1];
  }
  const surface = version('planes');
  assert.equal(version('clock'), surface);
  assert.notEqual(version('planes', '// revised time'), surface);
});

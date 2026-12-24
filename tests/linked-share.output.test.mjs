// Repeated scenes must not write the same entry of the page address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, findQuarto, renderProject } from './support/render.mjs';

const quarto = findQuarto();
test('repeated shared scenes get different keys', { skip: !quarto }, t => {
  const dir = '_extensions/jsxgraph/resources/linked/';
  const files = {
    'index.qmd': '---\nfilters: [jsxgraph]\n---\n' + '\n~~~{.jsxgraph scene="planes" share="true"}\n~~~\n'.repeat(3),
    [dir + 'scenes.json']: '{"scenes":{"planes":{"module":"surface","description":"Planes"}}}'
  };
  for (const name of ['jsxgraphcore.js', 'jsxgraph-surface.js', 'explorer.css', 'jsxgraph.css']) files[dir + name] = '';
  const result = renderProject({ quarto, files, doc: 'index.qmd' });
  t.after(() => cleanup(result.dir));
  assert.equal(result.status, 0, result.stderr);
  const keys = [...result.html.matchAll(/data-linked="([^"]+)"/g)].map(m => JSON.parse(m[1].replaceAll('&quot;', '"')).share.key);
  assert.deepEqual(keys, ['planes', 'planes-2', 'planes-3']);
});

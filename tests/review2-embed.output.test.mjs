// SEC-3: a scene's frame id, its cfg.id and its assessment bridge's id stay one id. A block
// identifier (#id) names all three; one that another block's assessment_id or an earlier scene
// already uses is refused with a warning, so the page never has two elements with one id. Needs
// Quarto (see tests/support/render.mjs); skipped without it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanup, findQuarto, renderProject } from './support/render.mjs';

const quarto = findQuarto();
const skip = quarto ? false : 'Quarto not found (set QUARTO or put quarto on the PATH)';

// The board workflow runs from an ordinary clone without staged plugin assets. Only scene
// metadata enters the filter. Browser coverage in linked.py uses the real pinned runtime.
function renderScenes(document, scenes) {
  const prefix = '_extensions/jsxgraph/resources/linked/';
  const files = { 'a.qmd': document };
  for (const name of ['jsxgraphcore.js', 'jsxgraph-surface.js', 'jsxgraph.css', 'explorer.css'])
    files[prefix + name] = '';
  files[prefix + 'scenes.json'] = JSON.stringify({ messages: { en: {}, nb: {} }, scenes });
  return renderProject({ quarto, files, doc: 'a.qmd' });
}

const block = (attrs) => ['```{' + attrs + '}', '```', ''];
const QMD = [
  '---', 'title: t', 'filters: [jsxgraph]', '---', '',
  ...block('#q1 .jsxgraph scene="road"'),
  ...block('.jsxgraph scene="horizontal" assessment_id="q1"'),
  ...block('#named .jsxgraph scene="road"'),
  ...block('#named .jsxgraph scene="slope"'),
  ...block('#inl .jsxgraph scene="road" frame="inline"'),
  ...block('.jsxgraph scene="saddle"')
].join('\n');

const unescape = (text) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (tag, name) => tag.match(new RegExp('\\s' + name + '="([^"]*)"'))?.[1];

test('the frame id, cfg.id and the bridge id are one id; a taken block identifier is refused', { skip }, () => {
  const scenes = Object.fromEntries(['road', 'horizontal', 'slope', 'saddle'].map(name =>
    [name, { module: 'surface', lang: 'en', description: name }]));
  const r = renderScenes(QMD, scenes);
  try {
    assert.equal(r.status, 0, r.stderr);
    const hosts = [...r.html.matchAll(/<(iframe|div)\b[^>]*\bdata-linked="[^"]*"[^>]*>/g)].map(([tag, kind]) => {
      const cfg = JSON.parse(unescape(attr(tag, 'data-linked')));
      const bridge = attr(tag, 'data-bridge');
      return {
        kind, id: attr(tag, 'id'), cfg: cfg.id, scene: cfg.scene, describedBy: attr(tag, 'aria-describedby') ?? attr(tag, 'data-description'),
        bridge: bridge && Buffer.from(bridge, 'base64').toString('utf8').match(/const assessmentId = "([^"]*)";/)?.[1]
      };
    });
    assert.equal(hosts.length, 6);
    for (const h of hosts) {
      assert.equal(h.id, h.cfg, 'element id is cfg.id: ' + JSON.stringify(h));
      if (h.kind === 'iframe') assert.equal(h.bridge, h.id, 'the bridge answers to the frame id: ' + JSON.stringify(h));
      assert.equal(h.describedBy, h.id + '-desc');
      assert.equal(r.html.split(' id="' + h.id + '"').length, 2, 'one element with id ' + h.id);
    }
    const ids = hosts.map((h) => h.id);
    // #q1 is the later block's assessment_id; the second #named repeats the first.
    assert.match(ids[0], /^JXG/);
    assert.deepEqual(ids.slice(1, 3), ['q1', 'named']);
    assert.match(ids[3], /^JXG/);
    assert.deepEqual([hosts[4].kind, ids[4]], ['div', 'inl']);
    assert.match(ids[5], /^JXG/);
    assert.match(r.stderr, /block identifier #q1 is another block's assessment_id or iframe_id/);
    assert.match(r.stderr, /block identifier #named is used by an earlier scene/);
  } finally { cleanup(r.dir); }
});

test('translated explorer fallbacks use the authored formula and translated coordinate defaults', { skip }, () => {
  const document = [
    '---', 'title: t', 'filters: [jsxgraph]', 'lang: nb', '---', '',
    ...block('.jsxgraph scene="explorer" expression="sin(x*y)"'),
    ...block('.jsxgraph scene="explorer" x="1.25" y="2" frame="inline"'),
    ...block('.jsxgraph scene="explorer"'),
    ...block('.jsxgraph scene="explorer" fallback="Forfatterens tekst"')
  ].join('\n');
  const r = renderScenes(document, {
    explorer: {
      module: 'surface', lang: 'en', attrs: ['x', 'y', 'expression'], description: 'Default',
      defaults: { x: '0.5', y: '0.25', expression: 'x*y' },
      descriptionTemplate: 'Study {expression} at ({x}, {y}).',
      i18n: { nb: { description: 'Standardtekst', defaults: { x: '0,5', y: '0,25' },
        descriptionTemplate: 'Undersøk {expression} i ({x}; {y}).' } }
    }
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual([...r.html.matchAll(/<noscript>(.*?)<\/noscript>/g)].map(m => m[1]), [
      'Undersøk sin(x*y) i (0,5; 0,25).', 'Undersøk x*y i (1,25; 2).', 'Standardtekst', 'Forfatterens tekst'
    ]);
  } finally { cleanup(r.dir); }
});

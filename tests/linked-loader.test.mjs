// Exercise the real parent loader without a browser. The opaque frames only communicate
// via postMessage. Their windows are distinct and never expose a child document.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const loader = readFileSync(new URL('../_extensions/jsxgraph/linked-loader.js', import.meta.url), 'utf8');

function page(count = 2) {
  const listeners = new Map();
  const send = (type, event = {}) => listeners.get(type)?.forEach(fn => fn(event));
  const location = new URL('https://example.org/lesson.html');
  const frames = Array.from({ length: count }, (_, i) => {
    const sent = [], id = 'f' + i;
    return { id, sent, dataset: { linked: JSON.stringify({ id, mode: 'lazy', module: 'surface', share: { key: id } }) },
      contentWindow: { postMessage: message => sent.push(message) } };
  });
  const ctx = {
    URL, location, history: { replaceState(_state, _title, url) { location.href = url; } },
    document: { currentScript: { src: location.href }, createElement: () => ({}), head: { append() {} },
      querySelectorAll: selector => selector.startsWith('iframe') ? frames : [] },
    IntersectionObserver: class { observe() {} disconnect() {} },
    fetch: async () => ({ ok: true, blob: async () => ({}) }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); }
  };
  ctx.window = ctx;
  vm.runInNewContext(loader, ctx);
  const post = (frame, data) => send('message', { source: frame.contentWindow, data });
  for (const frame of frames) post(frame, { type: 'jsxgraph-linked-size', height: 100 });
  return { frames, location, post, send };
}

test('frame sharing preserves anchors, forwards only changed entries and rejects unrelated frames', () => {
  const { frames: [a, b], location, post, send } = page();
  const entry = { type: 'jsxgraph-share', key: a.id, payload: 'eyJ2IjoxfQ' };
  post(b, entry);
  post(a, { ...entry, payload: '<wrong>' });
  post({}, { type: 'jsxgraph-linked-size', height: 500 });
  assert.equal(a.height, 102);
  assert.equal(location.hash, '');
  post(a, entry);
  assert.equal(location.hash, '#sx.f0=eyJ2IjoxfQ');
  location.hash = '#chapter';
  send('hashchange');
  assert.equal(location.hash, '#chapter&sx.f0=eyJ2IjoxfQ');
  location.hash = '#sx.f0=eyJ2IjoxLCJwIjpbMCwxXX0';
  send('hashchange');
  send('hashchange');
  const restores = frame => frame.sent.filter(m => m.type === 'jsxgraph-share-restore');
  assert.deepEqual(restores(a).map(m => [m.key, m.entry]), [['f0', 'eyJ2IjoxLCJwIjpbMCwxXX0']]);
  assert.equal(restores(b).length, 0);
  assert.equal(a.sent.at(-1).url, location.href);
});

// Exercise the real parent loader without a browser. The opaque frames only communicate
// via postMessage. Their windows are distinct and never expose a child document.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const loader = readFileSync(new URL('../_extensions/jsxgraph/linked-loader.js', import.meta.url), 'utf8');

function page(count = 2, mode = 'lazy') {
  const listeners = new Map(), observers = [];
  const send = (type, event = {}) => listeners.get(type)?.forEach(fn => fn(event));
  const location = new URL('https://example.org/lesson.html');
  const frames = Array.from({ length: count }, (_, i) => {
    const sent = [], id = 'f' + i;
    return { id, sent, getAttribute() {}, dataset: { linked: JSON.stringify({ id, mode, module: 'surface', share: { key: id } }) },
      contentWindow: { postMessage: message => sent.push(message) } };
  });
  const ctx = {
    URL, location, history: { replaceState(_state, _title, url) { location.href = url; } },
    document: { currentScript: { src: location.href }, createElement: () => ({}), head: { append() {} },
      getElementById: () => ({textContent: 'x </script> y'}),
      querySelectorAll: selector => selector.startsWith('iframe') ? frames : [] },
    IntersectionObserver: class {
      constructor(callback, options) { if (!options?.rootMargin) observers.push(callback); }
      observe() {}
      disconnect() {}
    },
    FileReader: class { readAsDataURL() { this.result = 'data:,'; this.onload(); } },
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
  const visible = (...targets) => observers.forEach(fn => fn(frames.map(target =>
    ({ target, isIntersecting: targets.includes(target) }))));
  return { frames, location, post, send, visible };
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

test('the seventh visible frame waits for a verified release before using the sixth slot', () => {
  const { frames, post, visible } = page(8);
  visible(...frames);
  const budget = frame => frame.sent.filter(m => m.type === 'jsxgraph-gl-budget').map(m => m.max);
  assert.deepEqual(frames.map(budget), [[1], [1], [1], [1], [1], [1], [], []]);
  const [first, second] = frames;
  visible(...frames.slice(1));
  assert.deepEqual(budget(first), [1, 0]);
  const ack = { type: 'jsxgraph-gl-released', id: first.id };
  post(second, ack);
  post(first, { ...ack, id: second.id });
  assert.deepEqual(budget(frames[6]), []);
  post(first, ack);
  assert.deepEqual(budget(frames[6]), [1]);
  post(first, ack);
  assert.deepEqual(budget(frames[7]), []);
});

test('sandbox startup reserves no slots and accepts only the parent’s 0 or 1 for its own id', async () => {
  const { frames: [frame] } = page(7, 'eager');
  await new Promise(resolve => setImmediate(resolve));
  const script = frame.srcdoc.match(/<script>([\s\S]+?)<\/script>/)[1];
  assert.ok(script.includes('x \\u003c/script> y'));
  const handlers = {}, replies = [];
  const parent = { postMessage: m => replies.push(m) };
  const budget = { max: 6, live() { return this.max; } };
  vm.runInNewContext(script, {
    JXG: { GL3D: { GLBudget: budget } }, parent,
    document: { getElementById() {} }, ResizeObserver: class { observe() {} },
    addEventListener(type, fn) { handlers[type] = fn; }
  });
  const grant = { type: 'jsxgraph-gl-budget', id: frame.id, max: 1 };
  handlers.message({ source: {}, data: grant });
  handlers.message({ source: parent, data: { ...grant, max: 7 } });
  handlers.message({ source: parent, data: { ...grant, id: 'other' } });
  assert.equal(budget.max, 0);
  handlers.message({ source: parent, data: grant });
  assert.equal(budget.max, 1);
  handlers.message({ source: parent, data: { ...grant, max: 0 } });
  assert.equal(budget.max, 0);
  assert.deepEqual(replies.map(m => [m.type, m.id]), [['jsxgraph-gl-released', frame.id]]);
});

test('a disk page explains local file restrictions and suggests preview', async () => {
  const host = { dataset: { linked: '{"mode":"eager"}' }, before(node) { this.message = node.textContent; } };
  const location = new URL('file:///lesson.html');
  const ctx = {
    location, URL, console: { error() {} }, addEventListener() {},
    document: { currentScript: { src: 'file:///libs/linked-loader.js' }, head: { append() {} },
      createElement: () => ({ setAttribute() {} }),
      querySelectorAll: selector => selector.startsWith('iframe') ? [host] : [] },
    fetch: () => Promise.reject(Error('Blocked local request'))
  };
  ctx.window = ctx;
  vm.runInNewContext(loader, ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(host.message, /local files.*quarto preview/i);
});

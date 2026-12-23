// Test the documented installation and measurement instructions against the files we ship.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { extensionDir, repoRoot } from './support/render.mjs';

const read = file => readFileSync(join(repoRoot, file), 'utf8');

test('manual installation covers both loaders and the SVG settings match the Lua defaults', () => {
  const readme = read('README.md');
  const lua = read('_extensions/jsxgraph/lua/jsxgraph.lua');
  const manual = readme.split('**Manually**')[1].split('---')[0];
  for (const file of readdirSync(extensionDir).filter(f => f.endsWith('.js') || f === 'upstream-runtime.json'))
    assert.ok(manual.includes(file), 'manual installation omits ' + file);
  const style = lua.match(/\n        style = '([^']+)'/)[1];
  assert.ok(readme.split('| `style`')[1].split('\n')[0].includes(style));
  for (const dom of readme.split('DOM Generator Options')[1].split('**Note**')[0].matchAll(/`(\w+)`/g))
    assert.ok(lua.includes(dom[1]), 'unsupported DOM generator ' + dom[1]);
});

test('the size command measures the surface plugin and stylesheet from the staged build', () => {
  const docs = read('docs/surface.md');
  const files = docs.match(/^wc -c (.*)$/m)?.[1].split(/\s+/);
  assert.deepEqual(files, ['jsxgraph-surface.js', 'explorer.css'].map(file =>
    '_extensions/jsxgraph/resources/linked/' + file));
  assert.doesNotMatch(docs, /adds [\d,]+ raw JS\/CSS bytes/);
});

test('the gallery explains the fallback source and leaves it to the scene filter', () => {
  const gallery = read('gallery.qmd');
  assert.match(gallery.split('\n## ')[0], /scene.s (?:own )?description/i);
  const blocks = [...gallery.matchAll(/^```\{.*\.jsxgraph .*scene="\w+".*\}$/gm)];
  assert.ok(blocks.length > 0);
  for (const [block] of blocks) assert.doesNotMatch(block, /fallback=/);
});

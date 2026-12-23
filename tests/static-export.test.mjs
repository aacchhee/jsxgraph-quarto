import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { loadPlaywright } from './support/browser.mjs';
import { documentWithBoard, missing, project, render } from './support/static.mjs';

for (const [name, source, diagnostic] of [
  ['an exception in board code', documentWithBoard('missingFunction();'), /ReferenceError: missingFunction/],
  ['an unreachable core', documentWithBoard('', { core: 'http://127.0.0.1:9/core.js' }), /127\.0\.0\.1:9/]
]) {
  test('the Node exporter terminates after ' + name, { skip: missing }, async t => {
    const dir = project(t, { 'board.qmd': source });
    const { log } = await render(dir);
    assert.match(log, diagnostic);
    assert.match(log, /Node\.js execution failed/);
  });
}

for (const [name, code, env, diagnostic] of [
  ['a syntax error', 'const value = ;', {}, /SyntaxError/],
  ['a missing browser', '', { PLAYWRIGHT_BROWSERS_PATH: 'missing-browsers' }, /executable doesn't exist/i]
]) {
  test('Quarto fails the static render for ' + name, { skip: missing }, async t => {
    const dir = project(t, { 'board.qmd': documentWithBoard(code) });
    const { status, log } = await render(dir, 'board.qmd', 'html', env);
    assert.match(log, diagnostic);
    assert.ok(status > 0, log);
    assert.doesNotMatch(log, /static board .* done/);
    assert.equal(existsSync(join(dir, 'board.html')), false);
  });
}

// Exercise the real exporter. Exit status alone cannot detect a missing picture.
for (const [format, output, suffix] of [['html', 'board.html', '.svg'], ['latex', 'board.tex', '.pdf']]) {
  test('static ' + format + ' references a rendered board', { skip: missing }, async t => {
    const dir = project(t, { 'board.qmd': documentWithBoard("board.create('point', [1, 1], {name: 'Marker'});") });
    const { status, log } = await render(dir, 'board.qmd', format);
    assert.equal(status, 0, log);
    const folder = join(dir, '.temp_jsxgraph');
    const images = readdirSync(folder).filter(name => name.endsWith(suffix));
    assert.equal(images.length, 1);
    assert.ok(readFileSync(join(dir, output), 'utf8').includes(images[0]));
    const image = readFileSync(join(folder, images[0]));
    if (format === 'html') {
      assert.match(image.toString(), /<svg\b[\s\S]*Marker/);
    } else {
      assert.equal(image.subarray(0, 5).toString(), '%PDF-');
    }
  });
}

test('static PNGs store 288 dpi and three pixels per CSS pixel', { skip: missing }, async t => {
  const dir = project(t, { 'board.qmd': documentWithBoard('') });
  const { status, log } = await render(dir, 'board.qmd', 'docx');
  assert.equal(status, 0, log);
  const folder = join(dir, '.temp_jsxgraph');
  const file = readdirSync(folder).find(name => name.endsWith('.png'));
  const png = readFileSync(join(folder, file));

  // PNG stores pixels per metre on both axes. The pHYs chunk must precede IDAT.
  const densities = [];
  for (let start = 8; start < png.length;) {
    const end = start + 8 + png.readUInt32BE(start);
    const type = png.toString('ascii', start + 4, start + 8);
    if (type === 'IDAT') break;
    if (type === 'pHYs') {
      assert.equal(png.readUInt32BE(start), 9);
      assert.equal(png.readUInt32BE(end), crc32(png.subarray(start + 4, end)));
      densities.push([png.readUInt32BE(start + 8), png.readUInt32BE(start + 12), png[start + 16]]);
    }
    start = end + 4;
  }
  assert.deepEqual(densities, [[11339, 11339, 1]]);
  assert.equal(png.readUInt32BE(16), 3 * 320);
  assert.equal(png.readUInt32BE(20), 3 * 240);
});

// The two colours occur only in the HTML labels. Inspect painted pixels so a
// successful screenshot of an empty board cannot make this test pass.
const labels = `
board.create('point', [0, 1], {
  name: 'Marker', fillColor: 'black', strokeColor: 'black',
  label: { strokeColor: '#ff0000', fontSize: 20 }
});
board.create('text', [-3, -1, 'Free text'], {strokeColor: '#0000ff', fontSize: 20});
`;

for (const format of ['docx', 'pptx', 'typst']) {
  test(format + ' paints the point name and free text', { skip: missing }, async t => {
    const dir = project(t, { 'board.qmd': documentWithBoard(labels) });
    const { status, log } = await render(dir, 'board.qmd', format);
    assert.equal(status, 0, log);
    const folder = join(dir, '.temp_jsxgraph');
    const file = readdirSync(folder).find(name => /\.(png|svg)$/.test(name));
    let image = readFileSync(join(folder, file));
    const svg = file.endsWith('.svg');
    if (svg) {
      // Model readers that render only the SVG part of the image.
      image = Buffer.from(image.toString().replace(/<foreignObject\b[^]*?<\/foreignObject>/g, ''));
    }
    const src = 'data:image/' + (svg ? 'svg+xml' : 'png') + ';base64,' + image.toString('base64');
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    const colours = await page.evaluate(async src => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      let red = 0, blue = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] - data[i + 2] > 128) red++;
        if (data[i + 2] - data[i] > 128) blue++;
      }
      return { red, blue };
    }, src);
    assert.ok(colours.red > 20, 'missing point name');
    assert.ok(colours.blue > 20, 'missing free text');
  });
}

test('the static SVG uses the styled border colour and dashes', { skip: missing }, async t => {
  const source = documentWithBoard('').replace('height="240"',
    'height="240" style="border: 5px dashed red; border-radius: 20px"');
  const dir = project(t, { 'board.qmd': source });
  const { status, log } = await render(dir);
  assert.equal(status, 0, log);
  const folder = join(dir, '.temp_jsxgraph');
  const file = readdirSync(folder).find(name => name.endsWith('.svg'));
  const svg = readFileSync(join(folder, file), 'utf8');
  const border = svg.match(/<rect\b[^>]*stroke-width="5"[^>]*>/)?.[0];
  assert.match(border, /stroke="rgb\(255, 0, 0\)"/);
  assert.match(border, /stroke-dasharray="[^"]+"/);
  assert.match(border, /rx="20"/);
});

function referencedBoards(dir, doc) {
  const html = readFileSync(join(dir, doc + '.html'), 'utf8');
  return [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+\.svg)"/g)].map(match => match[1]);
}

test('parallel documents keep their own board pictures', { skip: missing }, async t => {
  const names = ['North', 'South', 'East', 'West'];
  const files = Object.fromEntries(names.map(name => [
    name + '.qmd', documentWithBoard(`board.create('text', [-2, 1, '${name}']);`)
  ]));
  const dir = project(t, files);
  const results = await Promise.all(names.map(name => render(dir, name + '.qmd')));
  for (const { status, log } of results) assert.equal(status, 0, log);

  // Read only after all writers finish so we also catch a later overwrite.
  const paths = names.map(name => {
    const images = referencedBoards(dir, name);
    assert.equal(images.length, 1);
    const svg = readFileSync(join(dir, images[0]), 'utf8');
    assert.ok(svg.includes(name), name + ' references another document’s board');
    return images[0];
  });
  assert.equal(new Set(paths).size, names.length);
});

test('unchanged static renders reuse files and produce identical HTML', { skip: missing }, async t => {
  const source = documentWithBoard('');
  // Identical blocks still need distinct files within a single document.
  const dir = project(t, { 'board.qmd': source + '\n' + source.slice(source.indexOf('~~~')) });
  async function snapshot() {
    const { status, log } = await render(dir);
    assert.equal(status, 0, log);
    assert.equal(new Set(referencedBoards(dir, 'board')).size, 2);
    return {
      files: readdirSync(join(dir, '.temp_jsxgraph')).sort(),
      html: readFileSync(join(dir, 'board.html'), 'utf8')
    };
  }
  const first = await snapshot();
  const second = await snapshot();
  assert.deepEqual(second.files, first.files);
  assert.equal(second.html, first.html);
});

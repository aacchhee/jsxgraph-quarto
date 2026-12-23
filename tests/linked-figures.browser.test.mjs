import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPlaywright } from './support/browser.mjs';

const pw = await loadPlaywright();
const loader = readFileSync(new URL('../_extensions/jsxgraph/linked-loader.js', import.meta.url), 'utf8');
const runtime = `
window.mountSurfaceLesson = () => ({ shareState() {}, destroy() {} });
window.SurfaceShare = { decode: s => s, attach: (figure, opts) => opts };
`;

// Exercise the parent loader and sandbox in Chromium independently of the staged bundles.
function check(name, run) {
  test(name, { skip: !pw && 'Playwright unavailable' }, async t => {
    const browser = await pw.chromium.launch(process.env.CHROMIUM_EXECUTABLE ?
      { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const open = async ({ hash = '', before = '', after = '', mode = 'inline', script = '/loader.js',
      surface = runtime, core = '', style = '' } = {}) => {
      const cfg = { mode, id: 'fig', share: { key: 'fig' }, module: 'surface', scene: 'planes' };
      const tag = mode === 'inline' ? 'div' : 'iframe';
      const html = `<!doctype html><script src="${script}"></script><body>${before}
        <${tag} class="jsxgraph-scene" style="${style}" id="fig" data-linked='${JSON.stringify(cfg)}'
          data-bridge="" data-description="desc" aria-describedby="desc"></${tag}>
        <p id="desc" hidden>A diagram of two planes</p>${after}`;
      await page.route('https://test.local/**', route => {
        const path = new URL(route.request().url()).pathname;
        const body = { '/loader.js': loader, '/jsxgraphcore.js': core, '/jsxgraph-surface.js': surface }[path];
        return route.fulfill(path === '/' ? { contentType: 'text/html', body: html }
          : { contentType: path.endsWith('.js') ? 'text/javascript' : 'text/css', body: body ?? '' });
      });
      await page.goto('https://test.local/' + hash);
    };
    await run(page, open);
  });
}

check('a deck sees the plain anchor and the figure receives the shared state', async (page, open) => {
  await open({ hash: '#/two&sx.fig=abc', before: '<script>window.slide = location.hash</script>' });
  await page.waitForSelector('#fig[data-mounted]', { state: 'attached' });
  assert.deepEqual(await page.evaluate(() => [slide, fig.share.initial]), ['#/two', 'abc']);
  await page.waitForFunction(() => location.hash === '#/two&sx.fig=abc');
});

check('eager frames start with a width before the first resize delivery', async (page, open) => {
  await page.addInitScript(() => {
    window.ResizeObserver = class { observe() {} disconnect() {} };
  });
  await open({ mode: 'eager', before: '<div style="height:4000px"></div>' });
  await page.waitForFunction(() => fig.dataset.loaded === '');
});

for (const mode of ['eager', 'lazy']) {
  check('hidden ' + mode + ' frames wait for layout', async (page, open) => {
    await open({ mode, style: 'display:none' });
    if (mode === 'eager') await page.waitForFunction(() => !!fig.srcdoc);
    else assert.equal(await page.locator('#fig').getAttribute('srcdoc'), null);
    assert.equal(await page.locator('#fig').getAttribute('data-loaded'), null);
    await page.locator('#fig').evaluate(el => el.style.display = 'block');
    await page.waitForFunction(() => fig.dataset.loaded === '');
  });
}

check('a loader embedded without its assets explains the failure', async (page, open) => {
  await open({ script: 'data:text/javascript;base64,' + Buffer.from(loader).toString('base64') });
  assert.match(await page.locator('[role=alert]').innerText(), /could not load/);
});

for (const mode of ['inline', 'eager']) {
  check('dark Reveal slides give ' + mode + ' figures a white background', async (page, open) => {
    await open({ mode, before: '<style>body{background:#222;color:white}</style><div class="reveal"><div class="slides"><section>',
      after: '</section></div></div>' });
    await page.waitForSelector('#fig[data-mounted], #fig[data-loaded]', { state: 'attached' });
    const root = mode === 'inline' ? page.locator('#fig') : page.frameLocator('#fig').locator('body');
    assert.equal(await root.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
  });
}

for (const fail of [false, true]) {
  check('the AMD loader is restored after ' + (fail ? 'a script error' : 'loading'), async (page, open) => {
    await open({
      before: `<script>window.saved = window.define = Object.assign(function(){}, { amd: {} });
        ${fail ? "URL.createObjectURL = () => 'invalid:script'" : ''}</script>`,
      core: 'window.sawAMD = typeof define === "function" && !!define.amd'
    });
    await page.waitForSelector(fail ? '[role=alert]' : '#fig[data-mounted]', { state: 'attached' });
    assert.equal(await page.evaluate(() => window.define === window.saved), true);
    if (!fail) assert.equal(await page.evaluate(() => window.sawAMD), false);
  });
}

check('tall figures and their controls fit in a Reveal slide', async (page, open) => {
  await open({ before: '<div class="reveal"><div class="slides" style="height:700px"><section><h2>Title</h2>',
    after: '</section></div></div>',
    surface: runtime + 'window.mountSurfaceLesson = node => { node.innerHTML = "<div style=height:850px></div><button>Reset</button>"; return {}; };' });
  await page.waitForSelector('#fig button');
  await page.waitForFunction(() => fig.getBoundingClientRect().bottom <= document.querySelector('.slides').getBoundingClientRect().bottom);
  assert.ok(await page.evaluate(() => fig.querySelector('button').getBoundingClientRect().bottom <=
    document.querySelector('.slides').getBoundingClientRect().bottom));
});

check('failed figures show the authored description beside the error', async (page, open) => {
  await open({ surface: 'window.mountSurfaceLesson = () => {throw Error("bad scene")}' });
  await page.waitForSelector('[role=alert]');
  assert.ok(await page.locator('#desc').isVisible());
  assert.ok(await page.locator('#fig').isHidden());
});

check('AMD modules arriving while inline scripts load still register', async (page, open) => {
  await open({ before: `<script>
    window.modules = [];
    window.define = Object.assign(name => modules.push(name), { amd: {} });
    const append = document.head.append.bind(document.head);
    document.head.append = function (node) {
      if (node.dataset.jsxgraphRuntime) {
        const late = document.createElement('script');
        late.textContent = "define('late', [], () => 1)";
        append(late);
      }
      append(node);
    };
  </script>` });
  await page.waitForSelector('#fig[data-mounted]', { state: 'attached' });
  assert.deepEqual(await page.evaluate(() => window.modules), ['late', 'late']);
});

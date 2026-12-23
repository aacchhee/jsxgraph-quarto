"""Run after rendering surface, horizontal, clock, inline, scene3d and gallery. No external service required."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlparse
import os
import math
import statistics
import json
import base64
import re

from playwright.sync_api import expect, sync_playwright

repo = Path(__file__).resolve().parents[1]
shots = repo / 'screenshots'
shots.mkdir(exist_ok=True)


class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=repo.parent, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=3600')
        super().end_headers()

    def log_message(self, *args):
        pass


FIELD = '.sx-map [data-sx=field]'
# The explorer handle of a lesson page (#lesson) or of index.html (figure).
HANDLE = "(document.querySelector('#lesson')?.explorer ?? globalThis.figure)"
INSPECT = HANDLE+".inspect()"


def get_frame(page, selector):
    el = page.locator(selector)
    el.scroll_into_view_if_needed()
    frame = el.element_handle().content_frame()
    frame.wait_for_selector('.sx-map svg')
    frame.wait_for_function('document.querySelector(".sx-map svg").clientWidth>100')
    frame.wait_for_function("typeof figure !== 'undefined' && !!figure")
    return frame


def answer(f):
    return f.evaluate('figure.answer().point')


def coords(f, x, y):
    f.fill('input[name=x]', str(x))
    f.fill('input[name=y]', str(y))
    f.press('input[name=y]', 'Enter')


def camera(page, f):
    previous = answer(f)
    el = f.locator('.sx-view')
    el.scroll_into_view_if_needed()
    box = el.bounding_box()
    x, y = [box[k]+box[s]/2 for k, s in [('x','width'),('y','height')]]
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+65,y+22,steps=6)
    page.mouse.up()
    el.press('+')
    el.press('ArrowLeft')
    f.click('.sx-reset')
    assert previous == answer(f)


def width_ok(page):
    for f in page.frames:
        assert f.evaluate('document.documentElement.scrollWidth<=innerWidth || !innerWidth'), f.url


def exercise(page, f):
    assert answer(f)==[.5,.25]
    camera(page,f)
    f.click('.sx-view')
    p=answer(f)
    assert p!=[.5,.25] and all(-2<=v<=2 for v in p)
    f.locator(FIELD).first.click(force=True,position={'x':40,'y':60})
    assert answer(f)!=p
    entry='input[name=formula]'
    f.fill(entry,'sin(')
    f.press(entry,'Enter')
    assert f.inner_text('.sx-error') and '7·x·y' in f.text_content('.sx-interpreted')
    assert f.locator('.sx-interpreted math mfrac').count()==1
    f.fill(entry,'x^2+y^2')
    f.press(entry,'Enter')
    coords(f,1,1)
    assert answer(f)==[1,1] and f.inner_text('.sx-z')=='f(P) = 2'
    for key in ['x','y','plane','gradient','direction']:
        f.check('[type=checkbox][name='+key+']')
    live=f.inner_text('.sx-live')
    assert '2.828' in live and 'Uphill' in live and '(2, 2)' in live, live
    field=f.locator(FIELD).first
    field.scroll_into_view_if_needed()
    r=field.bounding_box()
    def pixel(x,y):
        return (r['x']+r['width']*(x+2)/4,r['y']+r['height']*(2-y)/4)
    page.mouse.move(*pixel(1.622,1.622))
    page.mouse.down()
    page.mouse.move(*pixel(1.86,1),steps=5)
    page.mouse.up()
    assert abs(float(f.input_value('[name=angle]')))<2
    assert answer(f)==[1,1]
    f.fill('[name=angle]','225')
    assert 'Downhill' in f.inner_text('.sx-live')
    f.fill('[name=angle]','135')
    assert 'Level' in f.inner_text('.sx-live')
    f.select_option('select',label='Cone')
    coords(f,0,0)
    assert 'unavailable' in f.inner_text('.sx-live')
    for key in ['x','y','plane','gradient','direction']:
        f.uncheck('[type=checkbox][name='+key+']')


def sizes(page):
    return page.evaluate("""()=>{
      const r=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(e=>e.name.startsWith('http')&&!e.name.endsWith('favicon.ico'));
      return {bytes:r.reduce((s,e)=>s+e.transferSize,0), decoded:r.reduce((s,e)=>s+e.decodedBodySize,0),core:r.filter(e=>e.name.endsWith('jsxgraphcore.js')).length,surface:r.filter(e=>e.name.endsWith('jsxgraph-surface.js')).length};
    }""")


def measure(page,url):
    for run in ['cold','warm']:
        page.goto(url)
        if url.startswith(quarto):
            f=page.locator('#terrain').element_handle().content_frame()
        else:
            f=page.main_frame
        f.wait_for_function('typeof figure!=="undefined" && !!figure?.answer && !!document.querySelector(".sx-map svg")')
        f.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))')
        time=round(page.evaluate('performance.now()'))
        stats=sizes(page)
        print(url.split('/')[-1],run,stats,'ready ms',time,flush=True)
        assert stats['core']==1 and stats['surface']==1, stats
        if run=='cold':
            page.goto('about:blank')
    return f


def drag(f, selector):
    # Nearest-rank p95. The teaching target is 25 ms, with one more 25 ms
    # allowed for scheduling and software rendering on a shared CI runner.
    limit = os.environ.get('JXG_DRAG_P95_MS', '50')
    budget = None if limit == 'off' else float(limit)
    assert budget is None or (math.isfinite(budget) and budget > 0), budget
    # A single late batch can reflect shared-runner scheduling. Require both
    # repeat batches to pass. Never retry the rest of the linked suite.
    def measure_batch():
        values = drag_samples(f, selector)
        assert len(values) == 30 and all(math.isfinite(t) and t >= 0 for t in values)
        p95 = sorted(values)[math.ceil(.95 * len(values)) - 1]
        print(selector, 'median, p95 ms', round(statistics.median(values), 1), round(p95, 1), flush=True)
        return values, p95

    values, p95 = measure_batch()
    if budget is not None and p95 > budget:
        print(selector, 'above budget, checking two more batches', flush=True)
        for _ in range(2):
            values, p95 = measure_batch()
            assert p95 <= budget, f'{selector} p95 {p95:.1f} ms exceeds {budget:g} ms (target 25 ms)'
    return values


def drag_samples(f, selector):
    return f.evaluate("""async selector=>{
        const el=document.querySelector(selector),r=el.getBoundingClientRect(),times=[];
        // Synthetic moves on the same captured pointer, one sample per frame.
        const event=(name,x)=>el.dispatchEvent(new PointerEvent(name,{bubbles:true,pointerId:1,isPrimary:true,clientX:r.left+r.width*x,clientY:r.top+r.height*.46}));
        const capture=el.setPointerCapture;
        el.setPointerCapture=()=>{};
        event('pointerdown',.35);
        for(let i=0;i<35;i++){
            const start=performance.now();
            event('pointermove',.35+i/125);
            await new Promise(requestAnimationFrame);
            times.push(performance.now()-start);
        }
        event('pointerup',.62);
        el.setPointerCapture=capture;
        return times.slice(5);
    }""",selector)


def test_data():
    return [[{'point':None},None],[{},None],[{'point':[1]},None],[{'point':[1,0,0]},None],
            *[({'point':[x,y]},score) for x,y,score in [
                (-1,0,1),(0,0,1),(1,0,1),(1.079,0,1),(.08,0,1),(.081,0,0),(1,.081,0),
                (.5,0,0),(1.6,0,None),('0',0,None),(None,0,None),(True,0,None)]]]


def test_checker():
    text=(repo/'examples/ctm-horizontal.qmd').read_text().split('#| checker: |\n')[1].split('\n\n')[0]
    ns={}
    exec('\n'.join(line[5:] for line in text.splitlines()),ns)
    for payload,expected in test_data():
        assert ns['check'](payload,{})['score']==(expected or 0)


def request_grade(page, frame_id, point):
    # This reply also drains selection messages posted by the frame before the request.
    # Activate the real button by keyboard so a resize cannot move it under the pointer.
    frame = page.locator('#' + frame_id)
    reply = frame.evaluate(ASK)
    assert reply['reply'] == frame_id and reply['payload'] == {'point': point}, reply
    page.locator('#' + frame_id + ' + button').press('Enter')
    return page.locator('#' + frame_id + ' + button + output')


def assessment(page):
    page.goto(quarto+'horizontal.html')
    eager_frames(page,['horizontal','second'])
    a=get_frame(page,'#horizontal')
    assert answer(a) is None
    camera(page,a)
    assert answer(a) is None
    for payload,expected in test_data():
        assert page.evaluate('a=>grade(a).score??null',payload)==expected, payload
    assert page.evaluate('grade({point:[0.1,0]},.11).score===1')
    assert page.evaluate('grade({point:[NaN,0]}).score===undefined')
    out = request_grade(page, 'horizontal', None)
    expect(out).to_contain_text('Velg')
    coords(a,1,0)
    expect(request_grade(page, 'horizontal', [1, 0])).to_have_text('Riktig.')
    a.fill('[name=x]', '0.5')
    assert answer(a) is None and a.input_value('[name=y]') == '0'
    assert 'Velg punkt' in a.inner_text('.sx-live')
    expect(out).to_be_empty()
    expect(request_grade(page, 'horizontal', None)).to_contain_text('Velg')
    a.fill('[name=x]', '2')
    a.press('[name=x]', 'Enter')
    assert answer(a) is None and 'Velg et punkt' in a.inner_text('.sx-error')
    coords(a,1,0)

    # Hold the demo checker's next callback. The old answer must be in flight when we
    # change the point, and delivering its grade afterwards must leave the output empty.
    page.evaluate("""() => {
        const schedule = window.setTimeout;
        window.setTimeout = (callback, delay, ...args) => {
            if (delay !== 350) return schedule(callback, delay, ...args);
            window.setTimeout = schedule;
            window.deliverGrade = callback;
        };
    }""")
    request_grade(page, 'horizontal', [1, 0])
    page.wait_for_function("typeof window.deliverGrade === 'function'")
    expect(out).to_have_text('Sjekker …')
    a.evaluate('figure.restore({point:[.5,0]})')
    expect(out).to_be_empty()
    page.evaluate("window.deliverGrade()")
    expect(out).to_be_empty()
    expect(request_grade(page, 'horizontal', [.5, 0])).to_contain_text('begge snittene')
    b=get_frame(page,'#second')
    assert answer(b) is None
    b.locator('.sx-view').tap()
    assert answer(b) is not None
    b.click('.sx-clear')
    assert answer(b) is None
    b.locator('.sx-map').tap()
    assert answer(b) is not None and answer(a)==[.5,0]
    coords(b,0,0)
    expect(request_grade(page, 'second', [0, 0])).to_have_text('Riktig.')
    assert 'begge snittene' in out.inner_text()
    width_ok(page)


def arrow_side(page):
    # M8: screen offset of the arrow tip from P, and the DOM colours of both.
    shape = page.evaluate('''()=>{const i=document.querySelector('#lesson').explorer.inspect();
        const fill = s => {const el=document.querySelector('.sx-view [data-sx='+s+']');
            const shape=el && (el.matches('path,polygon,ellipse,circle') ? el : el.querySelector('path,polygon,ellipse,circle'));
            return shape ? getComputedStyle(shape).fill : null;};
        return {dx: i.arrow.tip[0]-i.point.screen[0], arrow: fill('arrow'), P: fill('P')};}''')
    assert shape['arrow'] == 'rgb(161, 14, 72)' and shape['P'] == 'rgb(219, 40, 93)', shape
    return shape['dx']


def check_visibility(page, scene):
    view = page.locator('.sx-view')
    view.scroll_into_view_if_needed()
    page.wait_for_function(INSPECT+".mode !== 'pending' && document.querySelector('.sx-view svg').clientWidth > 300")
    if scene == 'level':
        # M9 (amended): at c=1 on the bowl the far arc is visible, but the near wall hides the
        # left part of the circle until we rotate upwards. The visible far-arc point checked is
        # [1,0,1], not [0,1,1] as first specified: at the reset camera (azimuth -0.55, elevation
        # 0.52, z shown at 0.74 of the box) the sight line from (0,1,1) re-enters the bowl near
        # (-1.70, -1.77, 6.0), inside the domain, so (0,1,1) really is hidden. The explorer browser
        # test ray-casts through the displayed box and agrees. See docs/surface.md, "Checks".
        def state():
            return page.evaluate('''()=>{const i=document.querySelector('#lesson').explorer.inspect();
                return [i.isOccluded([1,0,1]), i.isOccluded([-1,0,1]), i.lines.rim?.hidden ?? null]}''')
        initial = state()
        assert initial[0] is False and initial[1] is True and initial[2] > 0, initial
        for _ in range(6):
            view.press('ArrowUp')
        page.wait_for_timeout(100)
        raised = state()
        assert raised[0] is False and raised[1] is False and raised[2] == 0, raised
        page.click('.sx-reset')
        page.wait_for_timeout(100)
        assert state() == initial, (state(), initial)
    elif scene == 'slope':
        # Look across a ridge from the far side of the sin(xy) surface.
        initial = page.inner_text('.sx-live')
        assert 'Downhill' in initial
        assert arrow_side(page) > 15
        box = view.bounding_box()
        x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+165, y-46, steps=4)
        page.mouse.up()
        page.wait_for_selector('.sx-rotate:has-text("P is hidden")')
        assert page.inner_text('.sx-live') == initial
        page.click('.sx-reset')
        assert 'P is hidden' not in page.inner_text('.sx-rotate')
        page.locator('input[type=range]').evaluate("""el=>{
            el.value=225; el.dispatchEvent(new Event('input'));
        }""")
        assert 'Uphill' in page.inner_text('.sx-live')
        assert arrow_side(page) < -15


def authoring(page):
    def mount(scene, **options):
        page.evaluate("""([scene, attrs])=>{
            window.demo=mountSurfaceLesson(document.querySelector('#lesson'),scene,attrs);
        }""", [scene, options])
        page.wait_for_function("document.querySelector('.sx-map svg')?.clientWidth > 100")

    mount('slope', angle='-45')
    assert page.input_value('[type=range]') == '315'
    assert '+0.883' in page.inner_text('.sx-live')
    assert page.evaluate('demo.clear() && demo.answer().point === null')
    assert not page.locator('.sx-map svg text:visible').count()
    mount('road', x='0.83')
    assert page.input_value('[type=range]') == '0.85'
    assert page.inner_text('.sx-slide output') == '0.85 km'
    assert page.evaluate('demo.answer().point[0]') == .85
    assert page.evaluate('demo.clear()')
    mount('plane', a='2')
    assert 'P is hidden' not in page.inner_text('.sx-rotate')
    ticks = page.locator('.sx-map svg text').all_text_contents()
    assert {'-2.25', '1.25', '0.75', '2.25'}.issubset(ticks), ticks
    assert page.evaluate('demo.clear()')

    mount('explorer', angle='-45', overlays='direction, gradient')
    assert page.input_value('[name=angle]') == '-45'
    assert page.is_checked('[name=gradient]')
    page.fill('[name=angle]', '164.06')
    assert 'E-4' in page.inner_text('.sx-live') and 'Downhill' in page.inner_text('.sx-live')
    page.fill('[name=angle]', '525')
    assert '(-0.966, 0.259)' in page.inner_text('.sx-live')
    # Switching scale with overlays on must never project stale curves.
    page.evaluate("""()=>{
        const ceil = Math.ceil;
        Math.ceil = x => {
            if(x > 1e6) throw Error('Unexpected projected length ' + x);
            return ceil(x);
        };
        try {
            const input=document.querySelector('[name=formula]');
            input.value='x/1000000000';
            input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        } finally { Math.ceil=ceil; }
    }""")
    assert 'E-9' in page.inner_text('.sx-scale')
    assert 'Downhill' in page.inner_text('.sx-live')
    coords(page, 2, 2)
    page.select_option('.sx-head select', label='Hemisphere')
    assert page.evaluate('demo.answer().point === null')
    assert 'handle' not in page.inner_text('.sx-tip')
    mount('explorer', expression='sin(')
    page.check('[name=direction]')
    page.click('.sx-view')
    assert page.inner_text('.sx-error') and page.evaluate('demo.answer().point === null')


def srcdoc(page, selector):
    return page.eval_on_selector(selector, 'el=>el.hasAttribute("srcdoc")')


def eager_frames(page, ids):
    # CTM smoke: explicitly addressed scenes are sandboxed iframes with the bridge, loaded at once.
    for id in ids:
        page.wait_for_function('id=>document.getElementById(id)?.hasAttribute("srcdoc")', arg=id)
        frame = page.evaluate('''id=>{const f=document.getElementById(id);
            return [f.tagName, f.getAttribute('sandbox'), !!f.dataset.bridge, JSON.parse(f.dataset.linked).mode]}''', id)
        assert frame == ['IFRAME', 'allow-scripts', True, 'eager'], (id, frame)


def lazy_frames(page):
    # M16: frames without an explicit id get their srcdoc only near the viewport.
    page.set_viewport_size({'width':1280,'height':400})
    page.goto(quarto+'surface.html')
    eager_frames(page, ['terrain'])
    page.wait_for_timeout(500)
    road, slope = 'iframe[title$=road]', 'iframe[title$=slope]'
    assert not srcdoc(page, road) and not srcdoc(page, slope)
    get_frame(page, road)
    assert srcdoc(page, road) and not srcdoc(page, slope)
    reply = page.locator(road).evaluate(ASK)
    assert reply['id'] == reply['cfg'] == reply['reply'] and reply['payload']['point'][0] == .8, reply
    tab = page.get_by_text('In a direction',exact=True)
    tab.scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    tab.click()
    page.locator(slope).wait_for(state='visible')
    get_frame(page, slope)
    assert srcdoc(page, slope)
    page.set_viewport_size({'width':1280,'height':940})


def inline_page(page):
    # M17: two inline scenes share one runtime with an eager assessed frame.
    page.goto(quarto+'inline.html')
    eager_frames(page, ['inline-check'])
    hosts = page.locator('div.jsxgraph-scene')
    assert hosts.count() == 2 and page.locator('iframe').count() == 1
    clock = hosts.nth(1)
    assert not clock.evaluate('el=>!!el.figure || !!el.querySelector(".sx")')
    for i in range(2):
        host = hosts.nth(i)
        host.scroll_into_view_if_needed()
        host.locator('.sx-map svg').first.wait_for()
    road = hosts.nth(0)
    assert road.evaluate('el=>el.figure.answer().point[0]') == .8
    assert clock.get_attribute('lang') == 'en' and '2.00, 1.00' in clock.inner_text()
    stats = page.evaluate('''()=>{const r=performance.getEntriesByType('resource').map(e=>e.name);
        const n=s=>r.filter(u=>u.endsWith(s)).length;
        return [n('/jsxgraphcore.js'), n('/jsxgraph-surface.js'), n('/jsxgraph-time.js')]}''')
    assert stats == [1, 1, 1], stats
    # share="true" on an assessed block is ignored: a URL must not pre-answer.
    assert page.evaluate("'share' in JSON.parse(document.getElementById('inline-check').dataset.linked)") is False
    a = get_frame(page, '#inline-check')
    coords(a, 1, 0)
    expect(request_grade(page, 'inline-check', [1, 0])).to_have_text('Riktig.')
    width_ok(page)
    assert page.evaluate('Object.keys(JXG.boards).length') >= 3
    page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
    assert page.evaluate('Object.keys(JXG.boards).length') == 0


def scene3d(page):
    # M19: plot3d with an authored spec and the parametric preset.
    page.goto(quarto+'scene3d.html')
    hosts = page.locator('div.jsxgraph-scene')
    assert hosts.count() == 2
    for i in range(2):
        hosts.nth(i).evaluate('el=>el.scrollIntoView()')
        hosts.nth(i).evaluate('''el=>new Promise(done=>{const check=()=>
            el.figure || el.previousElementSibling?.getAttribute('role')==='alert' ? done() : setTimeout(check,50);check();})''')
    alerts = page.locator('[role=alert]').all_inner_texts()
    assert not [text for text in alerts if text.strip()], alerts
    plot = hosts.nth(0)
    assert plot.evaluate("el=>['bowl','rings','helix'].every(id=>!!el.figure.object(id))")
    assert plot.locator('.sx-scene .sx-view svg').count() and hosts.nth(1).locator('.sx-scene').count()
    shared_frame(page)


def payload_state(page, key):
    # The decoded share entry sx.<key> of the page hash, or None.
    hash = page.evaluate('location.hash')
    for part in hash.lstrip('#').split('&'):
        if part.startswith('sx.'+key+'='):
            data = part.split('=', 1)[1]
            return json.loads(base64.urlsafe_b64decode(data + '=' * (-len(data) % 4)))
    return None


def shared_frame(page):
    # U10 in frame mode: the sandboxed frame posts its payload, the page checks it and writes its
    # own hash with replaceState, and answers with the URL that the frame's Copy link shows.
    length = page.evaluate('history.length')
    frame = page.locator('#torus-frame')
    frame.scroll_into_view_if_needed()
    f = frame.element_handle().content_frame()
    f.wait_for_function("typeof figure !== 'undefined' && figure.inspect().mode !== 'pending'")
    f.evaluate('figure.setCamera({azimuth: 0.25, elevation: 0.35})')
    page.wait_for_function("location.hash.includes('sx.torus-frame=')")
    assert page.evaluate('history.length') == length
    state = payload_state(page, 'torus-frame')
    assert state['k'] == 'scene' and abs(state['cam']['azimuth'] - 0.25) < 1e-6, state
    f.click('.sx-share')
    f.wait_for_selector('.sx-share-link')
    link = f.input_value('.sx-share-link')
    assert link.startswith(quarto+'scene3d.html#') and 'sx.torus-frame=' in link, link
    # A message that does not come from the frame is ignored by the page.
    page.evaluate("postMessage({type:'jsxgraph-share',key:'torus-frame',payload:'e30'},'*')")
    page.wait_for_timeout(100)
    assert payload_state(page, 'torus-frame') == state
    # Preserve a heading and apply another link without remounting the frame.
    saved = page.evaluate('location.hash')
    page.evaluate("location.hash = 'a-parametric-surface'")
    page.wait_for_function("location.hash.startsWith('#a-parametric-surface&sx.torus-frame=')")
    frame.scroll_into_view_if_needed()  # The heading jumped away from the frame. Resume its animation frames.
    f.evaluate('figure.setCamera({azimuth: 1.25})')
    page.wait_for_function("old=>!location.hash.includes(old.slice(1))", arg=saved)
    page.evaluate("saved=>location.hash=saved", saved)
    f.wait_for_function("Math.abs(figure.camera().azimuth - 0.25) < 1e-6")
    page.reload()
    frame = page.locator('#torus-frame')
    frame.scroll_into_view_if_needed()
    f = frame.element_handle().content_frame()
    f.wait_for_function("typeof figure !== 'undefined' && figure.inspect().mode !== 'pending'")
    cam = f.evaluate('figure.camera()')
    assert abs(cam['azimuth'] - 0.25) < 1e-6 and abs(cam['elevation'] - 0.35) < 1e-6, cam
    page.goto('about:blank')


GALLERY = [('mobius', 'en', 'mobius', 4), ('intersect', 'en', 'intersect', 4), ('vectors', 'en', 'vectors', 7),
           ('wave', 'en', 'wave', 2), ('coordinates', 'en', 'coordinates', 4), ('planes', 'en', 'planes', 5),
           ('frenet', 'en', 'frenet', 2), ('critical', 'en', 'critical', None), ('lagrange', 'en', 'lagrange', None),
           ('wave', 'nb', 'wave-nb', 2)]
WAIT_MOUNT = """el=>new Promise((done,fail)=>{const t=Date.now(),check=()=>{
    if(el.figure && el.figure.inspect().mode!=='pending') return done();
    if(el.previousElementSibling?.getAttribute('role')==='alert') return fail(Error(el.previousElementSibling.textContent));
    Date.now()-t>15000 ? fail(Error('not mounted')) : setTimeout(check,50);};check();})"""
WAIT_PLAY = """el=>new Promise((done,fail)=>{const t=performance.now(),check=()=>
    el.figure.inspect().params.a!==1 ? done() : performance.now()-t>1000 ? fail(Error('a did not change in 1 s')) :
    requestAnimationFrame(check);check();})"""
WAIT_CRITICAL = """el=>new Promise((done,fail)=>{const t=Date.now(),check=()=>
    el.figure.inspect().analysis?.critical?.length===4 ? done() : Date.now()-t>10000 ? fail(Error('no analysis')) :
    setTimeout(check,50);check();})"""
WAIT_LAMBDA = """el=>new Promise((done,fail)=>{const t=Date.now(),check=()=>
    /λ/.test(el.querySelector('.sx-readout')?.textContent||'') ? done() : Date.now()-t>10000 ? fail(Error('no λ readout')) :
    setTimeout(check,50);check();})"""
WINDOW_INFO = """el=>{const n=el.nextElementSibling,i=el.figure.inspect();
    return {fallback: n && n.tagName==='NOSCRIPT' ? n.textContent.trim() : '', objects: Object.keys(i.objects||{}).length,
            mode: i.mode, share: el.querySelectorAll('.sx-share').length,
            error: (el.querySelector('.sx-error')?.textContent||'').trim()}}"""


def gallery_host(page, i):
    host = page.locator('div.jsxgraph-scene').nth(i)
    host.evaluate('el=>el.scrollIntoView()')
    host.evaluate(WAIT_MOUNT)
    return host


def gallery(page):
    # The CalcPlot3D windows (FEATURES §8.4, §9): every window inline, mounted, with its fallback.
    page.set_viewport_size({'width':1280,'height':940})
    page.goto(quarto+'gallery.html')
    hosts = page.locator('div.jsxgraph-scene')
    assert hosts.count() == len(GALLERY) and page.locator('iframe').count() == 0
    cfgs = page.evaluate("""()=>[...document.querySelectorAll('div.jsxgraph-scene')].map(el=>{
        const c=JSON.parse(el.dataset.linked);return [c.scene,c.lang,c.share&&c.share.key,el.lang]})""")
    assert cfgs == [[s, l, k, l] for s, l, k, _ in GALLERY], cfgs
    scenes = json.loads((repo/'_extensions/jsxgraph/resources/linked/scenes.json').read_text())['scenes']
    for i, (scene, lang, key, count) in enumerate(GALLERY):
        host = gallery_host(page, i)
        info = host.evaluate(WINDOW_INFO)
        description = scenes[scene] if lang == 'en' else scenes[scene]['i18n'][lang]
        assert info['fallback'] == description['description'], (scene, info)
        assert info['share'] == 1 and not info['error'], (scene, info)
        assert info['mode'] in ('webgl2', 'webgl1', 'cpu'), (scene, info)
        if count is not None:
            assert info['objects'] == count, (scene, info)
        if scene == 'wave':
            play = host.locator('.sx-play')
            assert play.inner_text() == ('Spill av' if lang == 'nb' else 'Play'), play.inner_text()
            if lang == 'nb':
                assert info['fallback'].startswith('Flateskaren')
                assert host.locator('label.sx-control span').first.inner_text().strip() == 'Oppløsning'
                continue
            play.click()
            host.evaluate(WAIT_PLAY)
            play.click()
        elif scene == 'frenet':
            assert 'κ' in host.evaluate('el=>el.figure.inspect().readouts.F')
        elif scene == 'critical':
            host.evaluate(WAIT_CRITICAL)
            marks = host.evaluate("el=>[...el.querySelectorAll('.sx-map .sx-mark')].map(n=>n.dataset.type).filter(Boolean).sort()")
            assert marks == ['max', 'min', 'saddle', 'saddle'], marks
        elif scene == 'lagrange':
            host.evaluate(WAIT_LAMBDA)
    # Share round trip on planes: rotate, reload with the hash, the camera is restored.
    planes = gallery_host(page, 5)
    view = planes.locator('.sx-view')
    view.scroll_into_view_if_needed()
    box = view.bounding_box()
    x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x+90, y+25, steps=6)
    page.mouse.up()
    page.wait_for_function("location.hash.includes('sx.planes=')")
    page.wait_for_timeout(600)
    before = planes.evaluate('el=>el.figure.camera()')
    shared = payload_state(page, 'planes')['cam']
    assert abs(shared['azimuth'] - before['azimuth']) < 1e-5 and abs(before['azimuth'] + 0.55) > 0.05, (shared, before)
    # Lagrange: move P on the map; the point travels in the link too.
    lagrange = gallery_host(page, 8)
    field = lagrange.locator(FIELD).first
    field.scroll_into_view_if_needed()
    r = field.bounding_box()
    page.mouse.click(r['x'] + r['width']*0.3, r['y'] + r['height']*0.3)
    page.wait_for_function("location.hash.includes('sx.lagrange=')")
    page.wait_for_timeout(600)
    point = lagrange.evaluate('el=>el.figure.answer().point')
    assert point != [1, 0] and payload_state(page, 'lagrange')['p'] is not None, point
    page.reload()
    planes = gallery_host(page, 5)
    after = planes.evaluate('el=>el.figure.camera()')
    for k in ('azimuth', 'elevation'):
        assert abs(after[k] - shared[k]) < 1e-6, (k, after, shared)
    lagrange = gallery_host(page, 8)
    again = lagrange.evaluate('el=>el.figure.answer().point')
    assert all(abs(a - b) < 1e-5 for a, b in zip(again, point)), (again, point)
    width_ok(page)
    page.goto('about:blank')


def no_webgl(browser):
    # M14 (WP6): without WebGL the view draws a wireframe and the answer flow works.
    context = browser.new_context(viewport={'width':1280,'height':940})
    context.add_init_script('''(()=>{const get=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(type,...rest){return /webgl/i.test(type)?null:get.call(this,type,...rest)};})()''')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)[:300]))
    page.goto(plain+'index.html')
    page.wait_for_function('typeof figure!=="undefined" && !!document.querySelector(".sx-map svg")')
    assert 'wireframe' in page.inner_text('.sx-rotate')
    assert answer(page) == [.5, .25]
    page.click('.sx-view')
    assert answer(page) != [.5, .25]
    coords(page, 1, 1)
    assert answer(page) == [1, 1]
    assert not errors, errors
    context.close()


def export_image(page):
    # M15 (WP6): the exported view contains the GL surface as an <image>.
    page.goto(plain+'index.html')
    page.wait_for_function('typeof figure!=="undefined" && !!document.querySelector(".sx-map svg")')
    page.wait_for_function("figure.inspect().mode !== 'pending'")
    svg = page.evaluate("atob(figure.board3d.renderer.dumpToDataURI().split(',')[1])")
    assert '<image' in svg


def load_error(page):
    # M18: load errors use the scene's language from scenes.json.
    page.route('**/jsxgraph-surface.js', lambda route: route.abort())
    page.goto(quarto+'horizontal.html')
    alert = page.locator('[role=alert]').first
    alert.wait_for()
    assert 'Figuren kunne ikke lastes inn' in alert.inner_text() and alert.get_attribute('lang') == 'nb'
    page.unroute('**/jsxgraph-surface.js')


def main(browser):
    context=browser.new_context(viewport={'width':1280,'height':940},has_touch=True)
    page=context.new_page()
    errors=[]
    requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)[:300]))
    page.on('request',lambda r:requests.append(r.url) if r.url.startswith('http') else None)
    page.set_default_timeout(30000)
    for host in [plain+'index.html',quarto+'surface.html']:
        f=measure(page,host)
        if host.startswith(quarto):
            eager_frames(page,['terrain'])
        page.wait_for_timeout(250)
        before=len(requests)
        context.set_offline(True)
        if host.startswith(plain):
            page.screenshot(path=shots/'desktop.png',full_page=True)
            drag(f,'.sx-map')
            drag(f,'.sx-view')
            f.evaluate('figure.restore({point:[.5,.25]})')
            f.click('.sx-reset')
            page.set_viewport_size({'width':320,'height':860})
            page.wait_for_timeout(200)
            width_ok(page)
            page.screenshot(path=shots/'phone.png',full_page=True)
            f.locator('.sx-map').tap()
            assert answer(f)!=[.5,.25]
            f.evaluate('figure.restore({point:[.5,.25]})')
            page.set_viewport_size({'width':1280,'height':940})
            page.wait_for_timeout(200)
        exercise(page,f)
        if host.startswith(quarto):
            road=get_frame(page,'iframe[title$=road]')
            track=road.locator('input[type=range]')
            track.focus()
            track.press('ArrowRight')
            track.press('ArrowLeft')
            geometry="el=>[el.getBoundingClientRect().toJSON(),el===document.activeElement,getComputedStyle(el).outline]"
            rect=track.evaluate(geometry)
            assert track.input_value()=='0.8'
            track.press('ArrowRight')
            assert track.input_value()=='0.85' and rect==track.evaluate(geometry) and rect[1] and 'solid' in rect[2]
            assert answer(f)==[0,0]
            page.get_by_text('In a direction',exact=True).click()
            slope=get_frame(page,'iframe[title$=slope]')
            assert 'Downhill' in slope.inner_text('.sx-live')
            slope.press('input[type=range]','ArrowRight')
            assert slope.input_value('input[type=range]')=='46'
            page.set_viewport_size({'width':320,'height':860})
            page.wait_for_timeout(350)
            width_ok(page)
            page.get_by_text('Along a road',exact=True).click()
            get_frame(page,'iframe[title$=road]')
            assert track.input_value()=='0.85'
            width_ok(page)
        else:
            assert f.evaluate('!figure.restore({point:[9,0]})')
            f.evaluate('figure.destroy()')
            assert f.evaluate('Object.keys(JXG.boards).length')==0
        assert len(requests)==before,requests[before:]
        context.set_offline(False)
    assessment(page)
    lazy_frames(page)
    inline_page(page)
    scene3d(page)
    review_g0_described(page)
    review2_embed(page)
    gallery(page)
    page.set_viewport_size({'width':1080,'height':850})
    before=len(requests)
    page.goto(quarto+'clock.html')
    clock=get_frame(page,'iframe[title$=clock]')
    assert not any(url.endswith('/jsxgraph-surface.js') for url in requests[before:])
    assert sum(url.endswith('/jsxgraph-time.js') for url in requests[before:])==1, requests[before:]
    assert '2.00, 1.00' in clock.inner_text('.sx-controls')
    clock.locator('input').last.evaluate("el=>{el.value=4;el.dispatchEvent(new Event('input'))}")
    assert '0.00, 0.00' in clock.inner_text('.sx-controls')
    page.goto(plain+'lessons.html')
    for scene in ['level','saddle','plane','horizontal','road','slope']:
        page.select_option('select',scene)
        page.wait_for_selector('.sx-map svg')
        assert page.evaluate('Object.keys(JXG.boards).length')==2
        if scene in ('level', 'slope'):
            check_visibility(page, scene)
        if scene=='plane':
            root = page.locator('.sx-fixed math msqrt')
            assert root.locator('msup').count() == 2
            assert ''.join(root.text_content().split()) == '9−x2−y2'
            page.press('input[type=range]','End')
            assert '−4' in page.inner_text('.sx-live').replace('-','−')
    authoring(page)
    page.goto(plain+'time.html')
    assert page.locator('.sx-map svg').count()==4
    page.goto(plain+'index.html')
    page.wait_for_function('typeof figure!=="undefined"')
    export_image(page)
    no_webgl(browser)
    load_error(page)
    page.route('**/jsxgraph-surface.js', lambda route: route.abort())
    page.goto(quarto+'surface.html')
    page.locator('[role=alert]').first.wait_for()
    assert 'local files' in page.locator('[role=alert]').first.inner_text()
    assert not errors,errors
    assert all(urlparse(u).hostname=='127.0.0.1' for u in requests)
    print('PASS linked browser, host, checker and offline tests')


def review_g0_described(page):
    # A11Y-10, CRIT-2, CRIT-3: the description follows each figure (hidden), the inline view and the
    # frame point to it, a spec block has its own fallback, and print shows the text of a figure that
    # has not been mounted instead of an empty box. Call after scene3d(page).
    page.goto(quarto+'scene3d.html')
    page.wait_for_selector('.jsxgraph-scene[data-mounted] .sx-view')
    r=page.evaluate("""()=>{
        const host=document.querySelector('.jsxgraph-scene[data-mounted]'),view=host.querySelector('.sx-view'),
            d=document.getElementById(view.getAttribute('aria-describedby')),
            frame=document.querySelector('iframe[data-linked]'),
            fd=frame&&document.getElementById(frame.getAttribute('aria-describedby'));
        return {desc:d&&d.textContent,shown:d&&getComputedStyle(d).display,noscript:host.nextElementSibling.textContent,
            title:frame&&frame.title,frameDesc:fd&&fd.textContent};}""")
    assert r['desc'] and 'bowl z = x² + y²' in r['desc'] and r['shown']=='none', r
    assert r['noscript']==r['desc'], r
    assert r['title'].startswith('Interactive figure: ') and r['frameDesc'], r
    page.evaluate("document.querySelectorAll('.jsxgraph-scene')[1].removeAttribute('data-mounted')")
    page.emulate_media(media='print')
    shown=page.evaluate("""()=>[...document.querySelectorAll('.jsxgraph-scene')].map(h=>[
        getComputedStyle(h).display,getComputedStyle(document.getElementById(h.dataset.description)).display])""")
    page.emulate_media(media='screen')
    assert shown[0]==['block','none'] and shown[1]==['none','block'], shown


# A frame's description, from inside the frame (sandboxed, so not through contentDocument): the
# text each view's aria-describedby names, the board names, titles, readout and lang; and from the
# page, the frame's own description and title.
FRAME_A11Y = """()=>{const views=[...document.querySelectorAll('.sx-view,.sx-board')];
    return {by:views.map(v=>document.getElementById(v.getAttribute('aria-describedby'))?.textContent??null),
        names:[...document.querySelectorAll('.sx-board')].map(b=>b.getAttribute('aria-label')),
        titles:[...document.querySelectorAll('h3')].map(h=>h.textContent),
        readout:document.querySelector('.sx-controls > output')?.value,lang:document.documentElement.lang};}"""
PAGE_A11Y = "el=>({page:document.getElementById(el.getAttribute('aria-describedby')).textContent,title:el.title})"


def frame_a11y(frame):
    return {**frame.element_handle().content_frame().evaluate(FRAME_A11Y), **frame.evaluate(PAGE_A11Y)}


# The reply to a request addressed by the frame's element id.
ASK = """el=>new Promise((done,fail)=>{
    const id=el.id, cfg=JSON.parse(el.dataset.linked).id, protocol='jsxgraph-quarto-assessment';
    const receive=({source,data})=>{
        if(source!==el.contentWindow || data?.type!=='response' || data.protocol!==protocol ||
           data.version!==1 || data.requestId!=='review2') return;
        removeEventListener('message',receive);
        clearTimeout(timer);
        done({id,cfg,reply:data.assessmentId,payload:data.payload});
    };
    const timer=setTimeout(()=>{removeEventListener('message',receive);fail(Error('No reply from '+id));},6500);
    addEventListener('message',receive);
    el.contentWindow.postMessage({assessmentId:id,protocol,version:1,type:'request',requestId:'review2'},'*');
})"""


def review2_embed(page):
    # SEC-3: a block identifier (#torus-frame) names the frame and its bridge alike, so a host that
    # addresses the frame by its id gets an answer.
    page.goto(quarto+'scene3d.html')
    frame = page.locator('#torus-frame')
    frame.scroll_into_view_if_needed()
    f = frame.element_handle().content_frame()
    f.wait_for_function("typeof figure !== 'undefined' && !!document.querySelector('.sx-view')")
    r = frame.evaluate(ASK)
    assert r['id'] == r['cfg'] == r['reply'] == 'torus-frame', r
    # A11Y-10: the view in a frame is described by a copy of the description in the frame.
    a = frame_a11y(frame)
    assert a['by'] == [a['page']] and 'torus' in a['page'], a
    # Destroying a figure keeps the page's description (freeing a board removes the element that
    # its container's aria-describedby names).
    host = page.locator('.jsxgraph-scene').first
    host.evaluate('el=>el.scrollIntoView()')
    page.wait_for_selector('.jsxgraph-scene[data-mounted] .sx-view[aria-describedby]')
    kept = host.evaluate('''el=>{const id=el.dataset.description,view=el.querySelector('.sx-view');
        el.figure.destroy();return [!!document.getElementById(id),view.hasAttribute('aria-describedby')];}''')
    assert kept == [True, False], kept
    # CRIT-6 and A11Y-10 for the time scenes: boards named by their titles and described; lang="nb"
    # translates the titles, the readout, the numbers, the frame title and the description.
    page.goto(quarto+'clock.html')
    frames = page.locator('iframe[data-linked]')
    assert frames.count() == 2
    for i in range(2):
        frames.nth(i).scroll_into_view_if_needed()
        frames.nth(i).element_handle().content_frame().wait_for_selector('.sx-board svg')
    en, nb = [frame_a11y(frames.nth(i)) for i in range(2)]
    assert en['names'] == en['titles'] == ['Signal · t', 'Shifted signal · t − a'], en
    assert en['by'] == [en['page']] * 2 and en['page'].startswith('For a ≤ t < 4 the signals'), en
    assert nb['names'] == nb['titles'] == ['Spenning · V(t)', 'Fasediagram · (V, I)'], nb
    assert nb['by'] == [nb['page']] * 2 and nb['page'].startswith('Spenningskurven og fasediagrammet'), nb
    assert nb['title'].startswith('Interaktiv figur: Spenningskurven') and nb['lang'] == 'nb', nb
    assert re.fullmatch(r'\(V, I\) = \(\d,\d\d; \d,\d\d\)', nb['readout']), nb
    # The inline clock: its boards point to the page's description.
    page.goto(quarto+'inline.html')
    clock = page.locator('div.jsxgraph-scene').nth(1)
    clock.scroll_into_view_if_needed()
    clock.locator('.sx-board svg').first.wait_for()
    by = clock.evaluate('''el=>[...el.querySelectorAll('.sx-board')].map(b=>
        b.getAttribute('aria-describedby')===el.dataset.description&&document.getElementById(el.dataset.description).textContent)''')
    assert len(by) == 2 and all(text and text.startswith('For a ≤ t < 4') for text in by), by


if __name__=='__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), Static)
    Thread(target=server.serve_forever, daemon=True).start()
    origin = 'http://127.0.0.1:%d/' % server.server_port
    plain = origin+'jsxgraph/extensions/surface/'
    quarto = origin+'jsxgraph-quarto/'
    test_checker()
    with sync_playwright() as pw:
        default='/opt/pw-browsers/chromium' if os.path.exists('/opt/pw-browsers/chromium') else '/usr/bin/chromium'
        main(pw.chromium.launch(executable_path=os.getenv('CHROMIUM',default), args=[
            '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'
        ]))

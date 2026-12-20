"""Run after rendering the three QMD files. No external service required."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlparse
import os
import statistics
import json

from playwright.sync_api import sync_playwright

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


server = ThreadingHTTPServer(('127.0.0.1', 0), Static)
Thread(target=server.serve_forever, daemon=True).start()
origin = 'http://127.0.0.1:%d/' % server.server_port
plain = origin+'jsxgraph/extensions/surface/'
quarto = origin+'jsxgraph-quarto/'
FIELD = '.sx-map [data-sx=field], .sx-map > canvas'


def get_frame(page, selector):
    el = page.locator(selector)
    el.scroll_into_view_if_needed()
    frame = el.element_handle().content_frame()
    frame.wait_for_selector('.sx-map svg')
    frame.wait_for_function('document.querySelector(".sx-map svg").clientWidth>100')
    page.wait_for_timeout(160)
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
    assert f.inner_text('.sx-error') and '7·x·y' in f.inner_text('.sx-interpreted')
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


def drag(f,selector):
    values=f.evaluate("""async selector=>{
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
    print(selector,'median, p95 ms',round(statistics.median(values),1),round(sorted(values)[28],1),flush=True)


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


def assessment(page):
    page.goto(quarto+'horizontal.html')
    a=get_frame(page,'#horizontal')
    assert answer(a) is None
    camera(page,a)
    assert answer(a) is None
    for payload,expected in test_data():
        assert page.evaluate('a=>grade(a).score??null',payload)==expected, payload
    assert page.evaluate('grade({point:[0.1,0]},.11).score===1')
    assert page.evaluate('grade({point:[NaN,0]}).score===undefined')
    btn=page.get_by_text('Sjekk svar').first
    out=page.locator('output').first
    btn.scroll_into_view_if_needed()
    page.wait_for_timeout(350)
    btn.click()
    page.wait_for_timeout(780)
    assert 'Velg' in out.inner_text(),out.inner_text()
    coords(a,1,0)
    btn.click()
    page.wait_for_function("document.querySelector('output').textContent === 'Riktig.'")
    a.fill('[name=x]', '0.5')
    assert answer(a) is None and a.input_value('[name=y]') == '0'
    assert 'Velg punkt' in a.inner_text('.sx-live')
    page.wait_for_function("document.querySelector('output').textContent === ''")
    btn.click()
    page.wait_for_function("document.querySelector('output').textContent.includes('Velg')")
    a.fill('[name=x]', '2')
    a.press('[name=x]', 'Enter')
    assert answer(a) is None and 'Velg et punkt' in a.inner_text('.sx-error')
    coords(a,1,0)
    btn.scroll_into_view_if_needed()
    page.wait_for_timeout(350)
    btn.click()
    a.evaluate('figure.restore({point:[.5,0]})')
    page.wait_for_timeout(550)
    assert not out.inner_text(),out.inner_text()
    btn.scroll_into_view_if_needed()
    page.wait_for_timeout(350)
    btn.click()
    page.wait_for_timeout(780)
    assert 'begge snittene' in out.inner_text()
    b=get_frame(page,'#second')
    assert answer(b) is None
    b.locator('.sx-view').tap()
    assert answer(b) is not None
    b.click('.sx-clear')
    assert answer(b) is None
    b.locator('.sx-map').tap()
    assert answer(b) is not None and answer(a)==[.5,0]
    coords(b,0,0)
    page.get_by_text('Sjekk svar').last.scroll_into_view_if_needed()
    page.wait_for_timeout(400)
    page.get_by_text('Sjekk svar').last.click()
    page.wait_for_timeout(780)
    assert page.locator('output').last.inner_text()=='Riktig.'
    assert 'begge snittene' in out.inner_text()
    width_ok(page)


def arrow_side(page):
    # Locate the filled arrowhead on the actual overlay. The section and
    # tangent are thin strokes. Only the arrow has a solid red interior.
    return page.locator('.sx-view canvas').last.evaluate("""canvas=>{
        const {width:w, height:h}=canvas;
        const rgba=canvas.getContext('2d').getImageData(0,0,w,h).data;
        const red=i=>rgba[4*i]===161 && rgba[4*i+1]===14 &&
            rgba[4*i+2]===72 && rgba[4*i+3]===255;
        let point=0, count=0, head=0, best=0;
        for(let i=0; i<w*h; i++) {
            if(rgba[4*i]===219 && rgba[4*i+1]===40 && rgba[4*i+2]===93) {
                point+=i%w;
                count++;
            }
            if(!red(i)) continue;
            let filled=0;
            for(let x=-3;x<=3;x++)
                for(let y=-3;y<=3;y++)
                    if(red(i+x+y*w)) filled++;
            if(filled>best) {best=filled; head=i%w;}
        }
        if(!count || best<30) throw Error('Missing P or direction arrow, coverage '+best);
        return head-point/count;
    }""")


def check_visibility(page, scene):
    view = page.locator('.sx-view')
    view.scroll_into_view_if_needed()
    page.wait_for_function('document.querySelector(".sx-view canvas:last-child").width > 300')
    if scene == 'level':
        # At c=1 on the bowl the far arc is visible, but the near wall
        # hides the leftmost part of the circle until we rotate upwards.
        def opacity(elevation):
            return view.locator('canvas').last.evaluate("""(canvas, e) => {
                const {width: w, height: h} = canvas, scale = Math.min(w/3.31, h/3.05);
                const ctx = canvas.getContext('2d');
                // In mesh coordinates the circle has radius .5 and z = -.555.
                const sample = (x,y) => {
                    const u = w/2 + x*scale, v = h/2 + (.555*Math.cos(e)-y*Math.sin(e))*scale;
                    const rgba = ctx.getImageData(Math.round(u)-2, Math.round(v)-2, 5, 5).data;
                    return Math.max(...rgba.filter((_,i) => i%4===3));
                };
                return [sample(0,.5), sample(-.5,0)];
            }""", elevation)

        far, left = opacity(.52)
        assert far > 230 and 50 < left < 180, (far, left)
        for _ in range(6):
            view.press('ArrowUp')
        assert min(opacity(1.12)) > 230
        page.click('.sx-reset')
        assert opacity(.52) == [far, left]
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


def main(browser):
    context=browser.new_context(viewport={'width':1280,'height':940},has_touch=True)
    page=context.new_page()
    errors=[]
    requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)[:300]))
    page.on('request',lambda r:requests.append(r.url) if r.url.startswith('http') else None)
    page.set_default_timeout(6500)
    for host in [plain+'index.html',quarto+'surface.html']:
        f=measure(page,host)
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
    page.set_viewport_size({'width':1080,'height':850})
    before=len(requests)
    page.goto(quarto+'clock.html')
    clock=get_frame(page,'iframe')
    assert not any(url.endswith('/jsxgraph-surface.js') for url in requests[before:])
    assert sum(url.endswith('/jsxgraph-time.js') for url in requests[before:])==1, requests[before:]
    assert '2.00, 1.00' in clock.inner_text('.sx-controls')
    clock.locator('input').last.evaluate("el=>{el.value=4;el.dispatchEvent(new Event('input'))}")
    assert '0.00, 0.00' in clock.inner_text('.sx-controls')
    page.goto(plain+'lessons.html')
    for scene in ['level','saddle','plane','horizontal','road','slope']:
        page.select_option('select',scene)
        assert page.evaluate('Object.keys(JXG.boards).length')==1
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
    page.route('**/jsxgraph-surface.js', lambda route: route.abort())
    page.goto(quarto+'surface.html')
    page.locator('[role=alert]').first.wait_for()
    assert 'local files' in page.locator('[role=alert]').first.inner_text()
    assert not errors,errors
    assert all(urlparse(u).hostname=='127.0.0.1' for u in requests)
    print('PASS linked browser, host, checker and offline tests')


if __name__=='__main__':
    test_checker()
    with sync_playwright() as pw:
        default='/opt/pw-browsers/chromium' if os.path.exists('/opt/pw-browsers/chromium') else '/usr/bin/chromium'
        main(pw.chromium.launch(executable_path=os.getenv('CHROMIUM',default),args=['--no-sandbox']))

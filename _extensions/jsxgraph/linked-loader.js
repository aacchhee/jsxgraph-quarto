// Resolve from Quarto's dependency directory, including on nested lesson pages.
// Knows no scene names: linked.lua writes everything a scene needs into its cfg
// (module, lang, messages, mode), read from scenes.json at render time.
(() => {
    const base = new URL('.', document.currentScript.src);
    const english = {
        loadError: 'The figure could not load its local files. Reload the page to try again.',
        displayError: 'Cannot display this figure. ',
    };
    const text = (cfg, key) => cfg.messages?.[key] ?? english[key];
    // One bundle per module, built by `make surface` in ../jsxgraph.
    const bundle = (cfg) => (cfg.module === 'time' ? 'jsxgraph-time.js' : 'jsxgraph-surface.js');
    const read = (el) => JSON.parse(el.dataset.linked);
    // Hold the place of a scene that is not mounted yet, so lazy mounting has something to observe.
    const placeholder = document.createElement('style');
    placeholder.textContent = '.jsxgraph-scene{display:flow-root}.jsxgraph-scene:not([data-mounted]){min-height:620px}';
    document.head.append(placeholder);

    // Fetch each local file once per page. Opaque sandbox origins have separate
    // caches, so frames get the same bytes as data: URLs; inline scenes get blob: URLs.
    const cache = new Map();
    function memo(key, make) {
        if (!cache.has(key)) cache.set(key, make());
        return cache.get(key);
    }
    const blob = (name) =>
        memo(name, async () => {
            const response = await fetch(new URL(name, base));
            if (!response.ok) throw Error('Cannot load ' + name);
            return response.blob();
        });
    const dataURL = (name) =>
        memo('data:' + name, async () => {
            const bytes = await blob(name);
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(bytes);
            });
        });
    // Report a load or mount failure in the scene's language, in place of the scene.
    function alert(host, cfg, message, error) {
        const node = document.createElement(host.tagName === 'IFRAME' ? 'p' : 'div');
        node.setAttribute('role', 'alert');
        if (cfg.lang) node.lang = cfg.lang;
        node.textContent = message;
        host.hidden = true;
        host.before(node);
        if (error) console.error(error);
    }
    // Run `start` once the element comes near the viewport. Hidden elements (tabs) never intersect.
    function whenVisible(el, start) {
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) return;
                observer.disconnect();
                start();
            },
            { rootMargin: '300px' },
        );
        observer.observe(el);
    }

    async function frame(el) {
        const cfg = read(el);
        const js = ['jsxgraphcore.js', bundle(cfg)];
        const files = ['jsxgraph.css', 'explorer.css', ...js];
        let sources;
        try {
            sources = await Promise.all(files.map(dataURL));
        } catch (error) {
            alert(el, cfg, text(cfg, 'loadError'), error);
            return;
        }
        const url = (name) => sources[files.indexOf(name)];
        const lang = String(cfg.lang ?? 'en').replace(/[^\w-]/g, '');
        el.srcdoc = `<!doctype html><html lang="${lang}">
                <meta charset="utf-8">
                <link rel="stylesheet" href="${url('jsxgraph.css')}">
                <link rel="stylesheet" href="${url('explorer.css')}">
                <style>body{margin:4px;display:flow-root}</style>
                <div id="lesson"></div>
                ${js.map((file) => '<script src="' + url(file) + '"></script>').join('')}
                <script src="data:text/javascript;base64,${el.dataset.bridge}"></script>
                <script>
                const cfg=${JSON.stringify(cfg).replaceAll('<', '\\u003c')};
                const lesson=document.getElementById('lesson');
                let figure;
                const observer=new ResizeObserver(()=>{
                    if(!document.body.clientWidth)return;
                    if(!figure){
                        try {
                            start();
                        } catch (error) {
                            observer.disconnect();
                            lesson.setAttribute('role','alert');
                            lesson.textContent = cfg.messages?.displayError ?? ${JSON.stringify(english.displayError)};
                            lesson.textContent += error.message;
                        }
                    }
                    parent.postMessage({type:'jsxgraph-linked-size',height:document.body.offsetHeight+8},'*');
                });
                observer.observe(document.body);
                function start(){
                figure=(cfg.module==='time'?mountTimeLesson:mountSurfaceLesson)(lesson,cfg.scene,cfg.attrs);
                let revision=0;
                if(figure.answer){
                    JXG.QuartoAssessment.register({response:figure.answer});
                    figure.onChange(()=>parent.postMessage({type:'jsxgraph-selection',assessmentId:cfg.id,revision:++revision},'*'));
                }
                }
                addEventListener('pagehide',e=>{if(!e.persisted){observer.disconnect();figure?.destroy();}});
                </script>`;
    }

    // Inline scenes share one runtime per page: the fetched CSS as <style> and the
    // fetched scripts as blob: URLs, in order (async=false), each injected once.
    let runtime;
    function inlineRuntime(modules) {
        runtime ??= (async () => {
            const scripts = ['jsxgraphcore.js', ...[...modules].sort().map((m) => bundle({ module: m }))];
            const [css, js] = await Promise.all([
                Promise.all(['jsxgraph.css', 'explorer.css'].map(async (name) => (await blob(name)).text())),
                Promise.all(scripts.map(blob)),
            ]);
            for (const sheet of css) {
                const style = document.createElement('style');
                style.textContent = sheet;
                document.head.append(style);
            }
            const loads = js.map((bytes, i) => {
                const script = document.createElement('script');
                script.async = false;
                script.src = URL.createObjectURL(bytes.slice(0, bytes.size, 'text/javascript'));
                script.dataset.jsxgraphRuntime = scripts[i];
                const loaded = new Promise((resolve, reject) => {
                    script.onload = () => {
                        URL.revokeObjectURL(script.src);
                        resolve();
                    };
                    script.onerror = () => reject(Error('Cannot run ' + scripts[i]));
                });
                document.head.append(script);
                return loaded;
            });
            await Promise.all(loads);
        })();
        return runtime;
    }
    const mounted = new Set();
    function inline(host, ready) {
        const cfg = read(host);
        let started = false;
        const resize = new ResizeObserver(() => {
            if (started || !host.clientWidth) return;
            started = true;
            resize.disconnect();
            mount();
        });
        whenVisible(host, () => resize.observe(host));
        async function mount() {
            try {
                await ready;
            } catch (error) {
                alert(host, cfg, text(cfg, 'loadError'), error);
                return;
            }
            try {
                const lesson = cfg.module === 'time' ? window.mountTimeLesson : window.mountSurfaceLesson;
                // Mount into a child: lessons own their root's class list and children.
                const node = document.createElement('div');
                host.replaceChildren(node);
                host.figure = lesson(node, cfg.scene, cfg.attrs);
                host.dataset.mounted = '';
                mounted.add(host);
            } catch (error) {
                alert(host, cfg, text(cfg, 'displayError') + error.message, error);
            }
        }
    }

    function initialize() {
        const frames = [...document.querySelectorAll('iframe[data-linked]')];
        const hosts = [...document.querySelectorAll('div.jsxgraph-scene[data-linked]')];
        window.addEventListener('message', (event) => {
            if (event.data?.type !== 'jsxgraph-linked-size') return;
            const frame = frames.find((f) => event.source === f.contentWindow);
            const height = event.data.height;
            if (frame && Number.isFinite(height) && height > 0 && height < 10000)
                frame.height = Math.ceil(height) + 2;
        });
        // Start every transfer at load, so lazy scenes need no network later.
        const modules = new Set([...frames, ...hosts].map((el) => read(el).module ?? 'surface'));
        for (const module of modules)
            for (const name of ['jsxgraph.css', 'explorer.css', 'jsxgraphcore.js', bundle({ module })])
                blob(name).catch(() => {});
        for (const el of frames) {
            // Explicit ids are addressed by assessment hosts: load those at once.
            if (read(el).mode === 'lazy') whenVisible(el, () => frame(el));
            else frame(el);
        }
        if (hosts.length) {
            const inlineModules = new Set(hosts.map((el) => read(el).module ?? 'surface'));
            const ready = inlineRuntime(inlineModules);
            ready.catch(() => {});
            for (const host of hosts) inline(host, ready);
            addEventListener('pagehide', (event) => {
                if (event.persisted) return;
                for (const host of mounted) host.figure?.destroy?.();
                mounted.clear();
            });
        }
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    else initialize();
})();

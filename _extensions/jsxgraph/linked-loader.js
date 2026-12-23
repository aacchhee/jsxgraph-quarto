// Resolve from Quarto's dependency directory, including on nested lesson pages.
// Knows no scene names: linked.lua writes everything a scene needs into its cfg
// (module, lang, messages, mode), read from scenes.json at render time.
(() => {
    const source = document.currentScript.src;
    const base = source && !source.startsWith('data:') ? new URL('.', source) : null;
    const english = {
        loadError: 'The figure could not load its local files. Reload the page to try again.',
        displayError: 'Cannot display this figure. ',
    };
    function text(cfg, key) {
        if (key === 'loadError' && location.protocol === 'file:') {
            return cfg.lang === 'nb'
                ? 'Nettleseren blokkerer lokale filer. Åpne siden med quarto preview.'
                : 'The browser blocks access to local files. Open the page with quarto preview.';
        }
        return cfg.messages?.[key] ?? english[key];
    }

    // Shareable links (FEATURES §4.4): entries sx.<key>=<payload> of this page's hash. The loader
    // only moves payloads that match PAYLOAD; the plugin decodes and validates them field by field.
    const PAYLOAD = /^[A-Za-z0-9_-]{1,4000}$/;
    const MAX_HASH = 8000;
    const hashParts = () => {
        const hash = location.hash.replace(/^#/, '');
        if (hash.length > MAX_HASH) return null;
        return hash ? hash.split('&') : [];
    };
    // Reveal and native fragment navigation need an exact id. Keep the entries
    // available to early mounts while the browser resolves the anchor.
    let pending = [];
    function exposeAnchor() {
        const parts = hashParts() ?? [];
        const shared = parts.filter(part => /^sx\.[a-z0-9-]+=[\w-]+$/.test(part));
        if (!shared.length || shared.length === parts.length) return;
        pending = shared;
        const anchor = parts.filter(part => !shared.includes(part)).join('&');
        history.replaceState(history.state, '', '#' + anchor);
        const restore = () => {
            if (pending !== shared) return;
            pending = [];
            for (const part of shared) {
                const [key, payload] = part.slice(3).split('=');
                if (!readEntry(key)) writeEntry(key, payload);
            }
        };
        const ready = () => {
            if (window.Reveal?.isReady && !Reveal.isReady()) Reveal.on('ready', restore);
            else requestAnimationFrame(restore);
        };
        if (document.readyState === 'complete') ready();
        else window.addEventListener('load', ready, { once: true });
    }
    exposeAnchor();
    window.addEventListener('hashchange', exposeAnchor);

    function readEntry(key) {
        const head = 'sx.' + key + '=',
            part = [...(hashParts() ?? []), ...pending].find((p) => p.startsWith(head)),
            payload = part?.slice(head.length);
        return payload && PAYLOAD.test(payload) ? payload : null;
    }
    // Replaces (or appends) this key's entry with replaceState; false when the hash would be too long.
    function writeEntry(key, payload) {
        const parts = hashParts();
        if (!parts) return false;
        const head = 'sx.' + key + '=',
            i = parts.findIndex((p) => p.startsWith(head));
        if (i >= 0) parts[i] = head + payload;
        else parts.push(head + payload);
        const hash = parts.join('&');
        if (hash.length > MAX_HASH) return false;
        history.replaceState(history.state, '', location.href.replace(/#.*$/, '') + '#' + hash);
        return true;
    }
    // Used in both documents. Release the share listener and any pending write with its figure.
    function attach(figure, options) {
        const share = SurfaceShare.attach(figure, options);
        const destroy = figure.destroy;
        figure.destroy = function (...args) {
            share.detach();
            return destroy.apply(this, args);
        };
        return share;
    }
    // Lesson attributes plus the scene language (labels, locale, number format).
    const lessonAttrs = (cfg) => ({ ...cfg.attrs, lang: cfg.lang });
    // The figure's text description (A11Y-10, the hidden paragraph linked.lua emits after the
    // figure): the lesson's views (.sx-view: explorer and 3D scene; .sx-board: the time plots)
    // point to it. Freeing a JSXGraph board removes the element that its container's
    // aria-describedby names, so the figure's destroy drops the reference first. Frames run this
    // function's source too, so it uses nothing outside itself.
    function describe(root, figure, id) {
        const views = [...root.querySelectorAll('.sx-view, .sx-board')];
        for (const view of views) view.setAttribute('aria-describedby', id);
        const destroy = figure?.destroy;
        if (typeof destroy !== 'function') return;
        figure.destroy = function (...args) {
            for (const view of views)
                if (view.getAttribute('aria-describedby') === id) view.removeAttribute('aria-describedby');
            return destroy.apply(this, args);
        };
    }
    // One bundle per module, built by `make surface` in ../jsxgraph.
    const bundle = (cfg) => (cfg.module === 'time' ? 'jsxgraph-time.js' : 'jsxgraph-surface.js');
    const read = (el) => JSON.parse(el.dataset.linked);
    // Hold the place of a scene that is not mounted yet, so lazy mounting has something to observe.
    const placeholder = document.createElement('style');
    // Print (CRIT-2): a figure that never mounted (an inline host or a lazy frame not yet scrolled
    // to) prints its description instead of an empty 620 px box.
    placeholder.textContent =
        '.jsxgraph-scene{display:flow-root;background:white;color:#192e45;color-scheme:light}.jsxgraph-scene:not([data-mounted]){min-height:620px}' +
        '@media print{.jsxgraph-scene:not([data-mounted]),iframe[data-linked]:not([data-loaded]){display:none!important}' +
        '.jsxgraph-scene:not([data-mounted])+noscript+.jsxgraph-description,' +
        'iframe[data-linked]:not([data-loaded])+noscript+.jsxgraph-description{display:block!important}}';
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
            if (!base) throw Error('Linked figures need a separate dependency directory.');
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
        if (host.style) host.style.display = 'none';
        const id = host.dataset.description || host.getAttribute?.('aria-describedby');
        const description = id && document.getElementById(id);
        if (description) description.hidden = false;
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

    // A sandboxed frame has its own GLBudget. Start it without a slot and acknowledge a
    // revocation only after its live context has been released. This function also runs in srcdoc.
    function frameBudget(id) {
        const budget = globalThis.JXG?.GL3D?.GLBudget;
        if (!budget) return;
        budget.max = 0;
        function onBudget({ source, data }) {
            if (source !== parent || data?.type !== 'jsxgraph-gl-budget' || data.id !== id) return;
            if (data.max !== 0 && data.max !== 1) return;
            budget.max = data.max;
            if (data.max === 0 && budget.live() === 0)
                parent.postMessage({ type: 'jsxgraph-gl-released', id }, '*');
        }
        addEventListener('message', onBudget);
        addEventListener('pagehide', event => {
            if (!event.persisted) removeEventListener('message', onBudget);
        });
    }

    // Page-wide GL limit. Only active on pages that can exceed it across windows. Frames
    // outside the viewport return their slot immediately. Inline figures share the remainder.
    function pageBudget(frames, hosts) {
        const limit = 6;
        const surface = el => read(el).module === 'surface';
        const candidates = frames.filter(surface);
        if (!candidates.length || candidates.length + hosts.filter(surface).length <= limit) return null;
        const visible = new Set(), active = new Set(), releasing = new Set();
        let inlineBudget;
        const post = (frame, max) =>
            frame.contentWindow.postMessage({ type: 'jsxgraph-gl-budget', id: frame.id, max }, '*');

        function update() {
            const wanted = new Set([...visible].filter(f => f.contentWindow && f.dataset.loaded !== undefined)
                .slice(0, limit));
            for (const f of active) {
                if (!f.contentWindow) {
                    active.delete(f);
                    releasing.delete(f);
                } else if (!wanted.has(f) && !releasing.has(f)) {
                    releasing.add(f);
                    post(f, 0);
                }
            }
            // Keep counting outgoing slots until their owners acknowledge the release.
            const grants = [...wanted].filter(f => !active.has(f)).slice(0, limit - active.size);
            if (inlineBudget) inlineBudget.max = limit - active.size - grants.length;
            for (const f of grants) {
                active.add(f);
                post(f, 1);
            }
        }
        const observer = new IntersectionObserver(entries => {
            for (const { target, isIntersecting } of entries) {
                if (isIntersecting) visible.add(target);
                else visible.delete(target);
            }
            update();
        });
        for (const frame of candidates) observer.observe(frame);
        return {
            update,
            setInline(budget) {
                inlineBudget = budget;
                update();
            },
            released(frame, id) {
                if (frame.id !== id || !releasing.delete(frame)) return;
                active.delete(frame);
                update();
            },
            disconnect() { observer.disconnect(); }
        };
    }

    async function frame(el, share, budget) {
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
        cfg.lessonAttrs = lessonAttrs(cfg);
        if (share) {
            // Navigation can happen while the frame is waiting for its local files.
            cfg.share.initial = share.sent = share.entry;
        }
        // A description in the page cannot describe a view in the frame's document: the frame
        // gets its own copy.
        cfg.description = document.getElementById(el.getAttribute('aria-describedby'))?.textContent ?? '';
        el.srcdoc = `<!doctype html><html lang="${lang}">
                <meta charset="utf-8">
                <link rel="stylesheet" href="${url('jsxgraph.css')}">
                <link rel="stylesheet" href="${url('explorer.css')}">
                <style>body{margin:4px;display:flow-root;background:white;color-scheme:light}</style>
                <div id="lesson"></div>
                <p id="jsxgraph-description" hidden></p>
                ${js.map((file) => '<script src="' + url(file) + '"></script>').join('')}
                <script src="data:text/javascript;base64,${el.dataset.bridge}"></script>
                <script>
                const cfg=${JSON.stringify(cfg).replaceAll('<', '\\u003c')};
                ${budget && cfg.module === 'surface' ? `(${frameBudget})(cfg.id);` : ''}
                const lesson=document.getElementById('lesson');
                let figure;
                function layout(){
                    if(!document.body?.clientWidth)return;
                    if(!figure){
                        try {
                            start();
                        } catch (error) {
                            observer.disconnect();
                            lesson.setAttribute('role','alert');
                            lesson.textContent = cfg.messages?.displayError ?? ${JSON.stringify(english.displayError)};
                            lesson.textContent += error.message;
                            const description = document.getElementById('jsxgraph-description');
                            description.textContent = cfg.description;
                            description.hidden = false;
                        }
                    }
                    parent.postMessage({type:'jsxgraph-linked-size',height:document.body.offsetHeight+8},'*');
                }
                const observer=new ResizeObserver(layout);
                observer.observe(document.body);
                if(cfg.mode==='eager')layout();
                function start(){
                figure=(cfg.module==='time'?mountTimeLesson:mountSurfaceLesson)(lesson,cfg.scene,cfg.lessonAttrs);
                const description=document.getElementById('jsxgraph-description');
                description.textContent=cfg.description;
                if(cfg.description)(${describe})(lesson,figure,description.id);
                let revision=0;
                if(figure.answer){
                    JXG.QuartoAssessment.register({response:figure.answer});
                    figure.onChange(()=>parent.postMessage({type:'jsxgraph-selection',assessmentId:cfg.id,revision:++revision},'*'));
                }
                // Shared state goes to the parent, which writes its own URL hash.
                if(cfg.share&&globalThis.SurfaceShare&&typeof figure.shareState==='function'){
                    const key=cfg.share.key;
                    (${attach})(figure,{key,initial:SurfaceShare.decode(cfg.share.initial),button:true,
                        post:payload=>parent.postMessage({type:'jsxgraph-share',id:cfg.id,key,payload},'*')});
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
            // UMD bundles must install browser globals even on pages using RequireJS.
            const define = window.define;
            if (define?.amd) window.define = undefined;
            try {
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
                        script.onerror = () => {
                            URL.revokeObjectURL(script.src);
                            reject(Error('Cannot run ' + scripts[i]));
                        };
                    });
                    document.head.append(script);
                    return loaded;
                });
                const results = await Promise.allSettled(loads);
                const failed = results.find(result => result.status === 'rejected');
                if (failed) throw failed.reason;
            } finally {
                if (define?.amd) window.define = define;
            }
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
                host.figure = lesson(node, cfg.scene, lessonAttrs(cfg));
                host.dataset.mounted = '';
                const description = host.dataset.description && document.getElementById(host.dataset.description);
                if (description) describe(host, host.figure, description.id);
                mounted.add(host);
                if (cfg.share && window.SurfaceShare && typeof host.figure.shareState === 'function')
                    host.share = attach(host.figure, {
                        key: cfg.share.key,
                        initial: window.SurfaceShare.decode(readEntry(cfg.share.key)),
                        button: true,
                    });
            } catch (error) {
                alert(host, cfg, text(cfg, 'displayError') + error.message, error);
            }
        }
    }

    // Reveal scales the slide as a whole. Measure in slide coordinates, before
    // its transform, and preserve the board's proportions and hit targets.
    function fitSlide(host) {
        const slides = host.closest?.('.reveal .slides');
        if (!slides) return;
        const parent = host.parentElement;
        const resize = new ResizeObserver(() => {
            if (!host.offsetHeight || !slides.clientHeight) return;
            const available = slides.clientHeight - host.offsetTop - 12;
            if (available <= 0) return;
            if (host.tagName === 'IFRAME') {
                // Let the embedded board reflow at the narrower width. Keep
                // its own scrollbars available for unusually long lessons.
                host.style.width = Math.min(parent.clientWidth, available * 1.45) + 'px';
                host.style.maxHeight = available + 'px';
                host.style.marginInline = 'auto';
                return;
            }
            host.style.width = parent.clientWidth + 'px';
            host.style.zoom = Math.min(1, available / host.offsetHeight);
        });
        resize.observe(host);
        resize.observe(slides);
        window.addEventListener('pagehide', event => {
            if (!event.persisted) resize.disconnect();
        });
    }

    function initialize() {
        const frames = [...document.querySelectorAll('iframe[data-linked]')];
        const hosts = [...document.querySelectorAll('div.jsxgraph-scene[data-linked]')];
        for (const host of [...frames, ...hosts]) fitSlide(host);
        const budget = pageBudget(frames, hosts);
        const shared = new Map();
        for (const frame of frames) {
            const key = read(frame).share?.key;
            if (key) shared.set(frame, { key, entry: readEntry(key) });
        }
        function syncFrame(frame, share) {
            if (frame.dataset.loaded === undefined) return;
            const { key, entry } = share;
            if (entry && entry !== share.sent) {
                frame.contentWindow?.postMessage({ type: 'jsxgraph-share-restore', key, entry }, '*');
                share.sent = entry;
            }
            frame.contentWindow?.postMessage({ type: 'jsxgraph-share-url', key, url: location.href }, '*');
        }
        function onHashChange() {
            // A heading replaces the whole fragment. Keep entries for lazy frames as well.
            for (const share of shared.values()) {
                const entry = readEntry(share.key);
                if (entry) share.entry = entry;
                else if (share.entry) writeEntry(share.key, share.entry);
            }
            shared.forEach((share, frame) => syncFrame(frame, share));
        }
        if (shared.size) window.addEventListener('hashchange', onHashChange);
        function onMessage(event) {
            const type = event.data?.type;
            if (type !== 'jsxgraph-linked-size' && type !== 'jsxgraph-share' && type !== 'jsxgraph-gl-released') return;
            const frame = event.source && frames.find((f) => event.source === f.contentWindow);
            if (!frame) return;
            if (type === 'jsxgraph-gl-released') return budget?.released(frame, event.data.id);
            const share = shared.get(frame);
            if (type === 'jsxgraph-share') {
                // Only the frame's own key and a plain base64url payload.
                const { key, payload } = event.data;
                if (!share || key !== share.key || typeof payload !== 'string' || !PAYLOAD.test(payload)) return;
                if (writeEntry(key, payload)) {
                    share.entry = share.sent = payload;
                    shared.forEach((item, host) => syncFrame(host, item));
                }
                return;
            }
            const height = event.data.height;
            if (!(Number.isFinite(height) && height > 0 && height < 10000)) return;
            frame.height = Math.ceil(height) + 2;
            if (frame.dataset.loaded === undefined) {
                frame.dataset.loaded = '';
                budget?.update();
            }
            if (share) syncFrame(frame, share);
        }
        window.addEventListener('message', onMessage);
        window.addEventListener('pagehide', (event) => {
            if (event.persisted) return;
            budget?.disconnect();
            window.removeEventListener('message', onMessage);
            window.removeEventListener('hashchange', onHashChange);
        });
        // Start every transfer at load, so lazy scenes need no network later.
        const modules = new Set([...frames, ...hosts].map((el) => read(el).module ?? 'surface'));
        for (const module of modules)
            for (const name of ['jsxgraph.css', 'explorer.css', 'jsxgraphcore.js', bundle({ module })])
                blob(name).catch(() => {});
        for (const el of frames) {
            // Explicit ids are addressed by assessment hosts: load those at once.
            const start = () => frame(el, shared.get(el), budget);
            if (read(el).mode === 'lazy') whenVisible(el, start);
            else start();
        }
        if (hosts.length) {
            const inlineModules = new Set(hosts.map((el) => read(el).module ?? 'surface'));
            const ready = inlineRuntime(inlineModules).then(() => {
                if (inlineModules.has('surface')) budget?.setInline(window.JXG?.GL3D?.GLBudget);
            });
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

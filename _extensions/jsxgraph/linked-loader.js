// Resolve from Quarto's dependency directory, including on nested lesson pages.
(() => {
    const base = new URL('.', document.currentScript.src);
    // Opaque sandbox origins have separate caches. Fetch each local file once
    // here, then let each isolated document instantiate the same bytes.
    const cache = new Map();
    function resource(name) {
        if (!cache.has(name))
            cache.set(
                name,
                (async () => {
                    const response = await fetch(new URL(name, base));
                    if (!response.ok) throw Error('Cannot load ' + name);
                    const blob = await response.blob();
                    return new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result);
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(blob);
                    });
                })(),
            );
        return cache.get(name);
    }
    function initialize() {
        const frames = [...document.querySelectorAll('iframe[data-linked]')];
        window.addEventListener('message', (event) => {
            if (event.data?.type !== 'jsxgraph-linked-size') return;
            const frame = frames.find((f) => event.source === f.contentWindow);
            const height = event.data.height;
            if (frame && Number.isFinite(height) && height > 0 && height < 10000)
                frame.height = Math.ceil(height) + 2;
        });
        frames.forEach(async (frame) => {
            const cfg = JSON.parse(frame.dataset.linked);
            const module = cfg.module ?? (cfg.flat ? 'time' : 'surface');
            // One bundle per module, built by `make surface` in ../jsxgraph.
            const js = ['jsxgraphcore.js', module === 'time' ? 'jsxgraph-time.js' : 'jsxgraph-surface.js'];
            const files = ['jsxgraph.css', 'explorer.css', ...js];
            let sources;
            try {
                sources = await Promise.all(files.map(resource));
            } catch (error) {
                const message = document.createElement('p');
                message.setAttribute('role', 'alert');
                message.textContent = cfg.scene === 'horizontal'
                    ? 'Figuren kunne ikke lastes inn. Last siden på nytt.'
                    : 'The figure could not load its local files. Reload the page to try again.';
                frame.hidden = true;
                frame.before(message);
                console.error(error);
                return;
            }
            const url = (name) => sources[files.indexOf(name)];
            frame.srcdoc = `<!doctype html><html lang="${cfg.scene === 'horizontal' ? 'nb' : 'en'}">
                <meta charset="utf-8">
                <link rel="stylesheet" href="${url('jsxgraph.css')}">
                <link rel="stylesheet" href="${url('explorer.css')}">
                <style>body{margin:4px;display:flow-root}</style>
                <div id="lesson"></div>
                ${js.map((file) => '<script src="' + url(file) + '"></script>').join('')}
                <script src="data:text/javascript;base64,${frame.dataset.bridge}"></script>
                <script>
                const cfg=${JSON.stringify({ ...cfg, module }).replaceAll('<', '\\u003c')};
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
                            lesson.textContent = 'Cannot display this figure. ' + error.message;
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
        });
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    else initialize();
})();

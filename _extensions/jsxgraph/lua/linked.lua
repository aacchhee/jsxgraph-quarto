-- A scene is an empty JSXGraph CodeBlock, so existing assessment filters see it.
local descriptions = {
    explorer = "On [−2, 2]², f(x,y) = 7xy/exp(x²+y²). At (0.5, 0.25) the height is about 0.640 and the gradient is about (0.640, 2.241). Project the gradient onto a unit vector to find the slope.",
    road = "The road y = 2 − x on the bowl lifts to z = 2(x − 1)² + 2. At (1, 1) the level circle is tangent to the road. The minimum distance is √2 km.",
    slope = "For z = sin(xy) at (2, −1), the profile along u is sin((2 + t cos θ)(−1 + t sin θ)). Its slope at t = 0 is cos(−2)(−cos θ + 2 sin θ).",
    saddle = "Through the saddle at the origin the profile is t² cos(2θ). It bends up at 0°, is flat at 45° and bends down at 90°.",
    plane = "On the hemisphere the diagonal has height √(9 − 2a²). At a = 2 the parameter slope is −4 and the unit slope is −2√2.",
    level = "Intersect z = x² + y² with z = c. The radius is √c for c > 0 and the intersection is the origin for c = 0.",
    horizontal = "Velg et punkt på flaten z = (x² − 1)² + y² der tangentplanet er vannrett. Begge koordinatene må ligge mellom −1,5 og 1,5.",
    clock = "For a ≤ t < 4 the signals are t and t − a. Both are zero outside this interval. The left endpoint belongs to the rising segment and the right endpoint to the zero segment.",
    circuit = "The voltage trace and phase plot share t between 0 and 2π. V = 5 − 5 exp(−t)(sin t + cos t) and I = 10 exp(−t) sin t. Both start at zero."
}
local function escape(text)
    return text:gsub('&','&amp;'):gsub('"','&quot;'):gsub('<','&lt;'):gsub('>','&gt;')
end

return function(dir, opt, id, bridge, scenes)
    local name = opt.scene
    local description = assert(descriptions[name], "Unknown JSXGraph scene: " .. name)
    if name == 'explorer' and (opt.expression or opt.x) then
        description = "Study the level curves of f(x,y) = " .. (opt.expression or "7xy/exp(x²+y²)") ..
            ". At (" .. (opt.x or "0.5") .. ", " .. (opt.y or "0.25") .. ") find the slope in a unit direction using the gradient."
    end
    if not bridge then return pandoc.Para({pandoc.Str(opt.fallback or description)}) end
    assert(id:match("^[%w_.:%-]+$"), "Use a simple JSXGraph assessment_id")
    local attrs = {}
    for _,key in ipairs({'x','y','a','t','c','angle','expression','overlays'}) do
        if opt[key] then attrs[key] = opt[key] end
    end
    local flat = name == 'clock' or name == 'circuit'
    local module = flat and 'time' or 'surface'
    -- Bundles built by `make surface` in ../jsxgraph, staged by scripts/sync-surface.py.
    local files = {'linked/jsxgraphcore.js','linked/jsxgraph.css','linked/explorer.css'}
    if scenes.time then table.insert(files, 'linked/jsxgraph-time.js') end
    if scenes.surface then table.insert(files, 'linked/jsxgraph-surface.js') end
    local resources = {}
    for _,file in ipairs(files) do
        table.insert(resources, pandoc.path.join({dir,'resources',file}))
    end
    quarto.doc.add_html_dependency({
        name='jsxgraph-linked', version='1', scripts={pandoc.path.join({dir,'linked-loader.js'})},
        resources=resources
    })
    local cfg = quarto.json.encode({id=id,scene=name,attrs=attrs,flat=flat,module=module})
    return pandoc.RawBlock('html',string.format(
        '<iframe id="%s" title="JSXGraph · %s" sandbox="allow-scripts" style="display:block;width:100%%;border:0" height="620" data-linked="%s" data-bridge="%s"></iframe><noscript>%s</noscript>',
        id,name,escape(cfg),quarto.base64.encode(bridge),escape(opt.fallback or description)))
end

-- A scene is an empty JSXGraph CodeBlock, so existing assessment filters see it.
-- Scene data (modules, attributes, languages, messages and descriptions) lives in
-- scenes.json, which scripts/sync-surface.py copies from ../jsxgraph/extensions/surface.
local here = pandoc.path.directory(debug.getinfo(1, 'S').source:sub(2))
local default_dir = pandoc.path.directory(here)

-- Every attribute a lesson may take. Only the keys listed in the scene's `attrs` are passed on.
-- Parameter names (a, s) set the initial value of a scene parameter.
local vocabulary = {'x', 'y', 'a', 's', 't', 'c', 'angle', 'expression', 'overlays', 'spec'}
local modes = {eager = true, lazy = true, inline = true}

-- A page can share a browser cache with another release. Version the entire
-- dependency directory, including the loader, once per set of files.
local digests = {}
local function digest(path)
    if not digests[path] then
        local file = assert(io.open(path, 'rb'))
        digests[path] = pandoc.utils.sha1(file:read('a'))
        file:close()
    end
    return digests[path]
end

local loaded = {}
local function data(dir)
    dir = dir or default_dir
    if loaded[dir] then return loaded[dir] end
    local path = pandoc.path.join({dir, 'resources', 'linked', 'scenes.json'})
    local file = io.open(path, 'r')
    if not file then error('Run scripts/sync-surface.py: scenes.json missing') end
    local text = file:read('a')
    file:close()
    loaded[dir] = quarto.json.decode(text)
    return loaded[dir]
end

local function entry(name, dir)
    local scenes = data(dir).scenes
    local scene = name and scenes[name]
    if type(scene) ~= 'table' then
        local names = {}
        for key in pairs(scenes) do table.insert(names, key) end
        table.sort(names)
        error('Unknown JSXGraph scene "' .. tostring(name) .. '". Valid scenes: ' .. table.concat(names, ', '))
    end
    return scene
end

local function escape(text)
    return (text:gsub('&','&amp;'):gsub('"','&quot;'):gsub('<','&lt;'):gsub('>','&gt;'))
end

local function contains(list, value)
    for _, item in ipairs(list or {}) do
        if item == value then return true end
    end
    return false
end

-- Object type names for the description of an author's `spec` (CRIT-3).
local spec_names = {
    en = {graph = 'graph', parametric = 'parametric surface', spherical = 'spherical graph',
        cylindrical = 'cylindrical graph', plane = 'plane', levels = 'level curves', curve = 'space curve',
        line = 'line', intersection = 'intersection curve', point = 'point', vector = 'vector',
        normal = 'normal vector', gradient = 'gradient vector', frame = 'Frenet frame'},
    nb = {graph = 'graf', parametric = 'parametrisert flate', spherical = 'graf i kulekoordinater',
        cylindrical = 'graf i sylinderkoordinater', plane = 'plan', levels = 'nivåkurver', curve = 'romkurve',
        line = 'linje', intersection = 'skjæringskurve', point = 'punkt', vector = 'vektor',
        normal = 'normalvektor', gradient = 'gradientvektor', frame = 'Frenet-ramme'}
}
-- A block with `spec` draws the author's scene, not the preset's: the preset's description would
-- describe another figure. This one lists the object types; authors should give fallback="…".
local function describe_spec(opt, lang)
    local ok, spec = pcall(quarto.json.decode, opt.spec)
    local objects = ok and type(spec) == 'table' and type(spec.objects) == 'table' and spec.objects or {}
    local names = spec_names[lang] or spec_names.en
    local seen, list = {}, {}
    for _, o in ipairs(objects) do
        local name = type(o) == 'table' and names[o.type]
        if name and not seen[name] then
            seen[name] = true
            table.insert(list, name)
        end
    end
    local kinds = #list > 0 and (' (' .. table.concat(list, ', ') .. ')') or ''
    local n = #objects
    if lang == 'nb' then
        return 'En interaktiv 3D-figur med ' .. n .. (n == 1 and ' objekt' or ' objekter') .. kinds .. '.'
    end
    return 'An interactive 3D figure with ' .. n .. (n == 1 and ' object' or ' objects') .. kinds .. '.'
end

-- The text fallback: `fallback`, else (a block with `spec`) a description of the spec, else the
-- localised template when the author supplied a placeholder, else the localised description.
local function describe(scene, opt, lang)
    if opt.fallback then return opt.fallback end
    if opt.spec and contains(scene.attrs, 'spec') then
        quarto.log.warning('JSXGraph scene ' .. tostring(opt.scene) ..
            ' with spec: add fallback="…" to describe the figure for readers without JavaScript, print and screen readers')
        return describe_spec(opt, lang)
    end
    local translated = lang and (scene.i18n or {})[lang]
    local text = lang ~= scene.lang and type(translated) == 'table' and translated or scene
    local template = text.descriptionTemplate
    if template then
        local templated = false
        for key in template:gmatch('{(%w+)}') do
            if opt[key] and contains(scene.attrs, key) then templated = true end
        end
        if templated then
            local defaults = scene.defaults or {}
            return (template:gsub('{(%w+)}', function(key)
                local value = opt[key] or (text.defaults or {})[key] or defaults[key] or ''
                if lang == 'nb' and (key == 'x' or key == 'y') then
                    return (tostring(value):gsub('%.', ','))
                end
                return value
            end))
        end
    end
    return text.description or scene.description
end

local function mode(opt)
    if opt.assessment_id or opt.iframe_id then
        -- CTM and the bridge address an explicit id as an <iframe>: always a frame, loaded at once.
        if opt.frame and opt.frame ~= 'eager' then
            quarto.log.warning('JSXGraph scene ' .. opt.scene .. ': frame="' .. opt.frame ..
                '" ignored, a scene with assessment_id or iframe_id is always an eager frame')
        end
        return 'eager'
    end
    local value = opt.frame or opt['scene-frame'] or 'lazy'
    if not modes[value] then
        quarto.log.warning('JSXGraph scene ' .. opt.scene .. ': frame must be eager, lazy or inline, not "' ..
            value .. '". Using lazy.')
        return 'lazy'
    end
    return value
end

local function module(name)
    return entry(name).module
end

-- The scene's language: the block's `lang` attribute when scenes.json has messages for it, else
-- nb when the document is Norwegian (Bokmål), else the scene's own `lang`.
local function language(dir, scene, opt)
    local messages = data(dir).messages or {}
    local primary = function(value)
        return value and pandoc.utils.stringify(value):lower():match('^(%a+)') or nil
    end
    local block = primary(opt.lang)
    if block and messages[block] then return block end
    if primary(quarto.metadata.get('lang')) == 'nb' and messages.nb then return 'nb' end
    return scene.lang or 'en'
end

-- Shareable links (FEATURES §4.4). Opt in with share="true" on the block or
-- `jsxgraph: {scene-share: true}` in the document (share="false" opts a block out). Never for
-- assessed blocks: a URL must not pre-answer. The key is the block identifier, else the scene name
-- with -2, -3, … for repeats in document order. Keys match /^[a-z0-9][a-z0-9-]{0,31}$/.
local taken = {}
local function slug(text)
    local key = tostring(text or ''):lower():gsub('[^a-z0-9-]', '-'):gsub('^[^a-z0-9]+', ''):sub(1, 32)
    return key:match('^[a-z0-9][a-z0-9-]*$') and key or nil
end
local function shareKey(opt)
    local base = slug(opt.block_identifier) or slug(opt.scene) or 'scene'
    local key, n = base, 1
    while taken[key] do
        n = n + 1
        local suffix = '-' .. n
        key = base:sub(1, 32 - #suffix) .. suffix
    end
    taken[key] = true
    return key
end

-- The id of a scene without assessment_id or iframe_id: its block identifier (#id), else nil (the
-- generated id). jsxgraph.lua gives it to the element and to the assessment bridge alike, so a host
-- that addresses a frame by its id reaches that frame (SEC-3). An identifier that another block's
-- assessment_id or iframe_id (`reserved`) or an earlier scene already uses would give two elements
-- one id: the filter warns and keeps the generated id.
local named = {}
local function identifier(opt, reserved)
    local name = opt.block_identifier
    if not name or opt.assessment_id or opt.iframe_id then return nil end
    local problem
    if not name:match('^[%w_.:%-]+$') then
        problem = 'is not a simple id'
    elseif (reserved or {})[name] then
        problem = "is another block's assessment_id or iframe_id"
    elseif named[name] then
        problem = 'is used by an earlier scene'
    end
    if problem then
        quarto.log.warning('JSXGraph scene ' .. tostring(opt.scene) .. ': the block identifier #' .. name ..
            ' ' .. problem .. '. The figure keeps a generated id.')
        return nil
    end
    named[name] = true
    return name
end

local function sharing(opt, scene)
    if opt.assessment_id or opt.iframe_id or scene.module ~= 'surface' then return false end
    local value = opt.share
    if value == nil then value = opt['scene-share'] end
    return value == 'true'
end

local function render(dir, opt, id, bridge, scenes)
    local name = opt.scene
    local scene = entry(name, dir)
    local lang = language(dir, scene, opt)
    if not bridge then return pandoc.Para({pandoc.Str(describe(scene, opt, lang))}) end
    assert(id:match("^[%w_.:%-]+$"), "Use a simple JSXGraph assessment_id")
    local attrs = {}
    for _, key in ipairs(vocabulary) do
        if opt[key] then
            if contains(scene.attrs, key) then
                attrs[key] = opt[key]
            else
                quarto.log.warning('JSXGraph scene ' .. name .. ' ignores the attribute ' .. key)
            end
        end
    end
    local messages = {}
    for key, value in pairs((data(dir).messages or {})[lang] or {}) do messages[key] = value end
    for key, value in pairs(scene.messages or {}) do messages[key] = value end
    local how = mode(opt)
    -- Bundles built by `make surface` in ../jsxgraph, staged by scripts/sync-surface.py.
    -- Inline scenes reuse these resources through the loader (blob: URLs), so there is one copy.
    local files = {'linked/jsxgraphcore.js', 'linked/jsxgraph.css', 'linked/explorer.css', 'linked/scenes.json'}
    local resources = {}
    for _, file in ipairs(files) do
        table.insert(resources, pandoc.path.join({dir, 'resources', file}))
    end
    local loader = pandoc.path.join({dir, 'linked-loader.js'})
    local hashes = {digest(loader)}
    for _, path in ipairs(resources) do table.insert(hashes, digest(path)) end
    -- A website shares one dependency directory across pages. Hash the whole
    -- release in a fixed order, but copy only the modules used on this page.
    local modules = {}
    for _, preset in pairs(data(dir).scenes) do modules[preset.module] = true end
    for _, name in ipairs({'time', 'surface'}) do
        local path = pandoc.path.join({dir, 'resources', 'linked', 'jsxgraph-' .. name .. '.js'})
        if modules[name] then table.insert(hashes, digest(path)) end
        if scenes and scenes[name] then table.insert(resources, path) end
    end
    local version = pandoc.utils.sha1(table.concat(hashes))
    quarto.doc.add_html_dependency({
        name='jsxgraph-linked', version=version, scripts={loader},
        resources=resources
    })
    -- Every block takes a key (so repeats count in document order); only shared blocks use it.
    local key = shareKey(opt)
    local share = nil
    if sharing(opt, scene) then share = {key=key} end
    -- The loader adds share.initial (the payload of sx.<key> in the page hash) before mounting.
    local cfg = escape(quarto.json.encode({id=id, scene=name, attrs=attrs, module=scene.module,
        lang=lang, messages=messages, mode=how, share=share}))
    local text = describe(scene, opt, lang)
    local fallback = escape(text)
    -- The element id is cfg.id, the bridge's id: the assessment id, else the block identifier
    -- (identifier(), so the page can link to the figure), else the generated id.
    -- The description also follows the figure in a hidden paragraph (A11Y-10): the view (inline,
    -- set by the loader) or the frame is described by it, and print shows it for a figure that was
    -- never mounted (CRIT-2, the loader's print style).
    local desc_id = id .. '-desc'
    local description = string.format('<p class="jsxgraph-description" id="%s" lang="%s" hidden>%s</p>',
        desc_id, escape(lang), fallback)
    if how == 'inline' then
        return pandoc.RawBlock('html', string.format(
            '<div class="jsxgraph-scene" id="%s" data-linked="%s" lang="%s" data-description="%s"></div><noscript>%s</noscript>%s',
            id, cfg, escape(lang), desc_id, fallback, description))
    end
    -- The frame's title: what the figure is, in its language, then the scene name.
    local summary = text:match('^(.-[%.%?!])%s') or text
    if #summary > 120 then summary = summary:sub(1, 117):gsub('[\128-\191]+$', ''):gsub('[\192-\255]$', '') .. '…' end
    local title = (lang == 'nb' and 'Interaktiv figur' or 'Interactive figure') .. ': ' .. summary .. ' · ' .. name
    return pandoc.RawBlock('html', string.format(
        '<iframe id="%s" title="%s" aria-describedby="%s" sandbox="allow-scripts" style="display:block;width:100%%;border:0" height="620" data-linked="%s" data-bridge="%s"></iframe><noscript>%s</noscript>%s',
        id, escape(title), desc_id, cfg, quarto.base64.encode(bridge), fallback, description))
end

return {render = render, module = module, identifier = identifier}

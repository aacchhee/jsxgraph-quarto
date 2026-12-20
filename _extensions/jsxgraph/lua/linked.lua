-- A scene is an empty JSXGraph CodeBlock, so existing assessment filters see it.
-- Scene data (modules, attributes, languages, messages and descriptions) lives in
-- scenes.json, which scripts/sync-surface.py copies from ../jsxgraph/extensions/surface.
local here = pandoc.path.directory(debug.getinfo(1, 'S').source:sub(2))
local default_dir = pandoc.path.directory(here)

-- Every attribute a lesson may take. Only the keys listed in the scene's `attrs` are passed on.
-- Parameter names (a, s) set the initial value of a scene parameter.
local vocabulary = {'x', 'y', 'a', 's', 't', 'c', 'angle', 'expression', 'overlays', 'spec'}
local modes = {eager = true, lazy = true, inline = true}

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

-- The text fallback: `fallback`, else the scene's description in `lang` (scenes.json i18n), else
-- descriptionTemplate when one of its placeholders is given as an attribute, else the description.
local function describe(scene, opt, lang)
    if opt.fallback then return opt.fallback end
    local translated = lang and (scene.i18n or {})[lang]
    if lang ~= scene.lang and type(translated) == 'table' and translated.description then
        return translated.description
    end
    local template = scene.descriptionTemplate
    if template then
        local templated = false
        for key in template:gmatch('{(%w+)}') do
            if opt[key] and contains(scene.attrs, key) then templated = true end
        end
        if templated then
            local defaults = scene.defaults or {}
            return (template:gsub('{(%w+)}', function(key)
                return opt[key] or defaults[key] or ''
            end))
        end
    end
    return scene.description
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
    if scenes and scenes.time then table.insert(files, 'linked/jsxgraph-time.js') end
    if scenes and scenes.surface then table.insert(files, 'linked/jsxgraph-surface.js') end
    local resources = {}
    for _, file in ipairs(files) do
        table.insert(resources, pandoc.path.join({dir, 'resources', file}))
    end
    quarto.doc.add_html_dependency({
        name='jsxgraph-linked', version='1', scripts={pandoc.path.join({dir, 'linked-loader.js'})},
        resources=resources
    })
    -- Every block takes a key (so repeats count in document order); only shared blocks use it.
    local key = shareKey(opt)
    local share = nil
    if sharing(opt, scene) then share = {key=key} end
    -- The loader adds share.initial (the payload of sx.<key> in the page hash) before mounting.
    local cfg = escape(quarto.json.encode({id=id, scene=name, attrs=attrs, module=scene.module,
        lang=lang, messages=messages, mode=how, share=share}))
    local fallback = escape(describe(scene, opt, lang))
    -- A block identifier (#id) becomes the element id, so the page can link to the figure.
    -- Assessed blocks keep their assessment id; cfg.id stays the bridge's id either way.
    local element_id = id
    if not (opt.assessment_id or opt.iframe_id) and opt.block_identifier and
        opt.block_identifier:match('^[%w_.:%-]+$') then
        element_id = opt.block_identifier
    end
    if how == 'inline' then
        return pandoc.RawBlock('html', string.format(
            '<div class="jsxgraph-scene" id="%s" data-linked="%s" lang="%s"></div><noscript>%s</noscript>',
            element_id, cfg, escape(lang), fallback))
    end
    return pandoc.RawBlock('html', string.format(
        '<iframe id="%s" title="JSXGraph · %s" sandbox="allow-scripts" style="display:block;width:100%%;border:0" height="620" data-linked="%s" data-bridge="%s"></iframe><noscript>%s</noscript>',
        element_id, name, cfg, quarto.base64.encode(bridge), fallback))
end

return {render = render, module = module}

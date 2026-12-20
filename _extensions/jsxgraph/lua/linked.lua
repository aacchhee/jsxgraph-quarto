-- A scene is an empty JSXGraph CodeBlock, so existing assessment filters see it.
-- Scene data (modules, attributes, languages, messages and descriptions) lives in
-- scenes.json, which scripts/sync-surface.py copies from ../jsxgraph/extensions/surface.
local here = pandoc.path.directory(debug.getinfo(1, 'S').source:sub(2))
local default_dir = pandoc.path.directory(here)

-- Every attribute a lesson may take. Only the keys listed in the scene's `attrs` are passed on.
local vocabulary = {'x', 'y', 'a', 't', 'c', 'angle', 'expression', 'overlays', 'spec'}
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

-- descriptionTemplate is used when one of its placeholders is given as an attribute.
local function describe(scene, opt)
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

local function render(dir, opt, id, bridge, scenes)
    local name = opt.scene
    local scene = entry(name, dir)
    if not bridge then return pandoc.Para({pandoc.Str(opt.fallback or describe(scene, opt))}) end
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
    local lang = scene.lang or 'en'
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
    local cfg = escape(quarto.json.encode({id=id, scene=name, attrs=attrs, module=scene.module,
        lang=lang, messages=messages, mode=how}))
    local fallback = escape(opt.fallback or describe(scene, opt))
    if how == 'inline' then
        return pandoc.RawBlock('html', string.format(
            '<div class="jsxgraph-scene" id="%s" data-linked="%s" lang="%s"></div><noscript>%s</noscript>',
            id, cfg, escape(lang), fallback))
    end
    return pandoc.RawBlock('html', string.format(
        '<iframe id="%s" title="JSXGraph · %s" sandbox="allow-scripts" style="display:block;width:100%%;border:0" height="620" data-linked="%s" data-bridge="%s"></iframe><noscript>%s</noscript>',
        id, name, cfg, quarto.base64.encode(bridge), fallback))
end

return {render = render, module = module}

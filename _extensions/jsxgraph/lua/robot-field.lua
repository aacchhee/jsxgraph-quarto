-- Optional robot boards. Normal boards and linked scenes keep their own runtime.
-- SPDX-License-Identifier: MIT
return function(options, extension_dir, readBinary, searchDirs, output)
    local function source(name)
        assert(type(name) == "string" and name ~= "", "Expected a local robot data file")
        local dirs = pandoc.path.is_absolute(name) and {""} or searchDirs()
        for _, dir in ipairs(dirs) do
            local file = dir == "" and name or pandoc.path.join({dir,name})
            local data = readBinary(file)
            if data then
                assert(#data <= 65536, "Robot data exceeds 64 KiB: " .. name)
                return data
            end
        end
        assert(false, "Cannot find robot data: " .. name)
    end
    local function literal(data)
        -- Only base64 enters script source, even for untrusted field text.
        return "JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('" ..
            quarto.base64.encode(data) .. "'), c => c.charCodeAt(0))))"
    end
    local js = assert(readBinary(pandoc.path.join({extension_dir,"robot-field.js"})))
    if options.robot_field ~= "true" then
        local data = source(options.robot_field)
        local doc = quarto.json.decode(data)
        assert(doc.format == "robot-field" and doc.version == 1 and doc.units == "mm",
            "Expected a version 1 robot-field document in millimetres")
        js = js .. "\nJXG.RobotField.course = " .. literal(data) .. ";"
    end
    if options.robot then
        local name = options.robot
        local yaml = source(options.robot_profiles)
        local dict = pandoc.read("---\n" .. yaml .. "\n---\n", "markdown-smart").meta
        assert(dict[name], "Unknown robot in " .. options.robot_profiles .. ": " .. name)
        local entry = {}
        for key, value in pairs(dict[name]) do
            if key == "sensors" or key == "colorOrder" then
                entry[key] = {}
                for i, v in ipairs(value) do
                    local s = pandoc.utils.stringify(v)
                    entry[key][i] = key == "sensors" and s or tonumber(s)
                end
            elseif key == "ports" then
                entry[key] = pandoc.utils.stringify(value)
            else
                entry[key] = assert(tonumber(pandoc.utils.stringify(value)), "Expected a number for " .. key)
            end
        end
        local selection = literal(quarto.json.encode({[name]=entry}))
        js = js .. "\nJXG.RobotField.courseRobot = JXG.RobotField.preset(" ..
            selection .. ", " .. literal(quarto.json.encode(name)) .. ");"
    end
    options.src_jxg_post = "data:text/javascript;base64," .. quarto.base64.encode(js) ..
        " " .. (options.src_jxg_post or "")
    -- A prepared package may supply a reviewed build for robot boards alone.
    local core = pandoc.path.join({extension_dir, "resources", "robot", "jsxgraphcore.js"})
    local bytes = readBinary(core)
    if bytes then
        if output == "svg" then options.src_jxg = core end
        return "data:text/javascript;base64," .. quarto.base64.encode(bytes)
    end
end

-- Only the local assessment demonstration installs this checker.
function Pandoc(doc)
    if quarto.doc.is_format('html') then
        quarto.doc.add_html_dependency({name="local-answer", version="1", scripts={quarto.utils.resolve_path('parent.js')}})
    end
end

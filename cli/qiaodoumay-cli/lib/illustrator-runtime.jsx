// Atelier Illustrator runtime. Compiled into the desktop app exe.
// The config placeholder below is replaced with a JSON literal: { action, code, documentName, workspace, previewPath }.
// Illustrator documents have no stable id, so they are targeted by name.
(function () {
    var atelier = __ATELIER_CONFIG__;
    function encode(value) {
        if (value === null || typeof value === 'undefined') return 'null';
        if (typeof value === 'string') return '"' + value.replace(/[\\"\u0000-\u001f\u007f-\uffff]/g, function (c) {
            if (c === '"' || c === '\\') return '\\' + c;
            return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
        }) + '"';
        if (typeof value === 'number') return isFinite(value) ? String(value) : 'null';
        if (typeof value === 'boolean') return String(value);
        if (typeof value === 'function') return 'null';
        var values = [], i, key;
        if (value instanceof Array) { for (i = 0; i < value.length; i++) values.push(encode(value[i])); return '[' + values.join(',') + ']'; }
        for (key in value) if (value.hasOwnProperty(key)) values.push(encode(key) + ':' + encode(value[key]));
        return '{' + values.join(',') + '}';
    }
    function state() {
        var documents = [], i, count = 0;
        function layers(parent, depth) {
            var items = [], j, layer;
            if (depth > 10) return items;
            for (j = 0; j < parent.layers.length && count < 300; j++) {
                layer = parent.layers[j]; count++;
                var item = { name: layer.name, visible: layer.visible, locked: layer.locked, items: layer.pageItems.length };
                if (layer.layers.length) item.layers = layers(layer, depth + 1);
                items.push(item);
            }
            return items;
        }
        for (i = 0; i < app.documents.length; i++) {
            var doc = app.documents[i];
            documents.push({ name: doc.name, width: doc.width, height: doc.height, saved: doc.saved, artboards: doc.artboards.length });
        }
        var result = { version: app.version, documents: documents, activeDocumentName: app.documents.length ? app.activeDocument.name : null };
        if (app.documents.length) {
            var active = app.activeDocument, boards = [], k;
            for (k = 0; k < active.artboards.length; k++) boards.push({ index: k, name: active.artboards[k].name, rect: active.artboards[k].artboardRect });
            result.artboards = boards;
            result.activeArtboardIndex = active.artboards.getActiveArtboardIndex();
            result.layers = layers(active, 0);
            result.layersTruncated = count >= 300;
        }
        return result;
    }
    // Retarget by name instead of failing when the user merely switched tabs in Illustrator.
    function target(name) {
        for (var i = 0; i < app.documents.length; i++) if (app.documents[i].name === name) { app.documents[i].activate(); return; }
        throw new Error('目标文档已关闭或活动文档已经变化，请先重新读取 Illustrator 文档');
    }
    function exportPreview(doc, file, scale) {
        var options = new ExportOptionsPNG24();
        options.artBoardClipping = true;
        options.antiAliasing = true;
        options.transparency = false;
        options.horizontalScale = scale;
        options.verticalScale = scale;
        doc.exportFile(file, ExportType.PNG24, options);
        // Some versions append an artboard suffix; move the result back to the requested path.
        if (!file.exists) {
            var base = file.name.replace(/\.png$/i, ''), found = file.parent.getFiles(base + '*.png');
            if (found.length) found[0].rename(file.name);
        }
        if (!file.exists) throw new Error('Illustrator 未写出预览文件');
    }
    function preview() {
        if (!app.documents.length) throw new Error('Illustrator 中没有打开的文档');
        var doc = app.activeDocument;
        var rect = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
        var longest = Math.max(rect[2] - rect[0], rect[1] - rect[3]);
        // Points export 1:1 to pixels at 100%; aim for a 1600px long edge without exceeding Illustrator's scale limit.
        var scale = Math.max(1, Math.min(700, 160000 / Math.max(longest, 1)));
        var file = new File(atelier.previewPath);
        exportPreview(doc, file, scale);
        while (file.length > 900000 && scale * longest / 100 > 400) {
            scale = scale * 0.7;
            file.remove();
            exportPreview(doc, file, scale);
        }
        return { previewPath: atelier.previewPath, documentName: doc.name, artboardIndex: doc.artboards.getActiveArtboardIndex() };
    }
    // Compiling inside try turns a syntax error in model code into a receipt instead of a bare COM failure.
    function run(atelier) { return new Function('atelier', atelier.code)(atelier); }
    var value = null, result;
    var interaction = app.userInteractionLevel;
    var host = $.global, hostAlert = host.alert, hostConfirm = host.confirm, hostPrompt = host.prompt;
    try {
        // Any modal left open blocks COM until a human clicks it; route them to the console instead.
        host.alert = function (message) { $.writeln(String(message)); };
        host.confirm = function () { return true; };
        host.prompt = function (message, fallback) { return fallback; };
        app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
        if (atelier.documentName) target(atelier.documentName);
        if (atelier.action === 'execute') value = run(atelier);
        else if (atelier.action === 'preview') value = preview();
        result = { ok: true, state: state(), value: value };
    } catch (error) { result = { ok: false, error: String(error), line: error.line }; }
    finally {
        host.alert = hostAlert; host.confirm = hostConfirm; host.prompt = hostPrompt;
        app.userInteractionLevel = interaction;
    }
    return encode(result);
})();

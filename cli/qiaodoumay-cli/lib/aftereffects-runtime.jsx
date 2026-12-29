// Atelier After Effects runtime. Compiled into the desktop app exe and handed to the running AE with `AfterFX.exe -r`.
// The config placeholder below is replaced with a JSON literal: { action, code, target, workspace, previewPath, resultPath }.
// AE does not return values to the launcher, so the receipt is written to resultPath
// (requires Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network).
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
    function compositions() {
        var comps = [], i, item;
        for (i = 1; i <= app.project.numItems; i++) {
            item = app.project.item(i);
            if (item instanceof CompItem) comps.push(item);
        }
        return comps;
    }
    function state() {
        var comps = compositions(), documents = [], i;
        for (i = 0; i < comps.length && i < 200; i++) {
            documents.push({ name: comps[i].name, width: comps[i].width, height: comps[i].height, saved: Boolean(app.project.file), duration: comps[i].duration, frameRate: comps[i].frameRate, layers: comps[i].numLayers });
        }
        var active = app.project.activeItem;
        var result = { version: app.version, project: app.project.file ? app.project.file.fsName : null, documents: documents, activeDocumentName: active instanceof CompItem ? active.name : null, items: app.project.numItems };
        if (active instanceof CompItem) {
            var layers = [], j, layer;
            for (j = 1; j <= active.numLayers && j <= 200; j++) {
                layer = active.layer(j);
                layers.push({ index: j, name: layer.name, enabled: layer.enabled, type: layer.matchName, inPoint: layer.inPoint, outPoint: layer.outPoint });
            }
            result.layers = layers;
            result.time = active.time;
        }
        return result;
    }
    function target(name) {
        var comps = compositions();
        for (var i = 0; i < comps.length; i++) if (comps[i].name === name) { comps[i].openInViewer(); return comps[i]; }
        throw new Error('目标合成不存在或已改名，请先重新读取 After Effects 工程');
    }
    function preview(comp) {
        comp = comp || app.project.activeItem;
        if (!(comp instanceof CompItem)) throw new Error('After Effects 中没有打开的合成，请先指定 composition_name');
        comp.saveFrameToPng(comp.time, new File(atelier.previewPath));
        return { previewPath: atelier.previewPath, composition: comp.name, time: comp.time };
    }
    function run(atelier) { return new Function('atelier', atelier.code)(atelier); }
    var value = null, result, comp = null;
    app.beginSuppressDialogs();
    app.beginUndoGroup('Atelier');
    try {
        if (atelier.target) comp = target(atelier.target);
        if (atelier.action === 'execute') value = run(atelier);
        else if (atelier.action === 'preview') value = preview(comp);
        result = { ok: true, state: state(), value: value };
    } catch (error) { result = { ok: false, error: String(error), line: error.line }; }
    finally {
        app.endUndoGroup();
        app.endSuppressDialogs(false);
    }
    var file = new File(atelier.resultPath);
    file.encoding = 'UTF-8';
    if (file.open('w')) {
        try { file.write(encode(result)); } finally { file.close(); }
    }
})();

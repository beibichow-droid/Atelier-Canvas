// Atelier InDesign runtime. Compiled into the desktop app exe and sent through DoScript as JavaScript.
// The config placeholder below is replaced with a JSON literal: { action, code, documentName, workspace, previewPath }.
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
        var documents = [], i;
        for (i = 0; i < app.documents.length; i++) {
            var doc = app.documents[i];
            documents.push({ name: doc.name, width: doc.documentPreferences.pageWidth, height: doc.documentPreferences.pageHeight, saved: doc.saved, pages: doc.pages.length });
        }
        var result = { version: app.version, documents: documents, activeDocumentName: app.documents.length ? app.activeDocument.name : null };
        if (app.documents.length) {
            var active = app.activeDocument, layers = [], stories = [], j;
            for (j = 0; j < active.layers.length; j++) layers.push({ name: active.layers[j].name, visible: active.layers[j].visible, locked: active.layers[j].locked });
            for (j = 0; j < active.stories.length && j < 50; j++) stories.push(active.stories[j].contents.slice(0, 400));
            result.layers = layers;
            result.stories = stories;
            result.paragraphStyles = active.paragraphStyles.length;
            result.activePage = app.layoutWindows.length ? app.activeWindow.activePage.name : null;
        }
        return result;
    }
    function target(name) {
        for (var i = 0; i < app.documents.length; i++) if (app.documents[i].name === name) {
            var doc = app.documents[i];
            if (doc.layoutWindows.length) doc.layoutWindows[0].bringToFront();
            app.activeDocument = doc;
            return;
        }
        throw new Error('目标文档已关闭或活动文档已经变化，请先重新读取 InDesign 文档');
    }
    function preview() {
        if (!app.documents.length) throw new Error('InDesign 中没有打开的文档');
        var doc = app.activeDocument;
        var page = app.layoutWindows.length ? app.activeWindow.activePage : doc.pages[0];
        var prefs = app.pngExportPreferences;
        prefs.pngExportRange = PNGExportRangeEnum.EXPORT_RANGE;
        prefs.pageString = page.name;
        prefs.exportResolution = 96;
        prefs.antiAlias = true;
        prefs.transparentBackground = false;
        var file = new File(atelier.previewPath);
        doc.exportFile(ExportFormat.PNG_FORMAT, file, false);
        if (!file.exists) throw new Error('InDesign 未写出预览文件');
        return { previewPath: atelier.previewPath, documentName: doc.name, page: page.name };
    }
    function run(atelier) { return new Function('atelier', atelier.code)(atelier); }
    var value = null, result;
    var interaction = app.scriptPreferences.userInteractionLevel;
    try {
        app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
        if (atelier.documentName) target(atelier.documentName);
        if (atelier.action === 'execute') value = run(atelier);
        else if (atelier.action === 'preview') value = preview();
        result = { ok: true, state: state(), value: value };
    } catch (error) { result = { ok: false, error: String(error), line: error.line }; }
    finally { app.scriptPreferences.userInteractionLevel = interaction; }
    return encode(result);
})();

// 由 export_ps.py 生成 run.jsx 时在前面注入：var JOB = {...};
// 每张图：把目标图层（含图层效果、剪贴蒙版）复制到一个透明新文档 → 合并（栅格化描边/发光/投影）
// → 按画板范围裁切并裁掉透明边 → 存 PNG。原文档不做改动。
#target photoshop
app.displayDialogs = DialogModes.NO;

function sTID(s) { return app.stringIDToTypeID(s); }

function layerById(doc, id) {
    try {
        app.activeDocument = doc;
        var ref = new ActionReference();
        ref.putIdentifier(sTID("layer"), id);
        var desc = new ActionDescriptor();
        desc.putReference(sTID("null"), ref);
        desc.putBoolean(sTID("makeVisible"), false);
        executeAction(sTID("select"), desc, DialogModes.NO);
        return doc.activeLayer;
    } catch (e) {
        return null;
    }
}

function safeDocFsName(doc) {
    try {
        return doc.fullName ? doc.fullName.fsName : null;
    } catch (e) {
        // 未保存的新文档访问 fullName 会直接抛异常，必须捕获跳过
        return null;
    }
}

function escapeJsonStr(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n");
}

function psdExportMain() {
    var oldUnits = app.preferences.rulerUnits;
    app.preferences.rulerUnits = Units.PIXELS;
    var total = (JOB.images && JOB.images.length) ? JOB.images.length : 0;
    log("0/" + total + " 开始导出: " + JOB.psd);

    if (total === 0) {
        writeText(JOB.result, '{"images":[]}');
        app.preferences.rulerUnits = oldUnits;
        return "OK";
    }

    var outFolder = new Folder(JOB.outDir);
    if (!outFolder.exists) outFolder.create();

    var psdFile = new File(JOB.psd);
    if (!psdFile.exists) {
        throw new Error("找不到原 PSD 文件: " + JOB.psd);
    }

    var doc = null, openedHere = true;
    for (var d = 0; d < app.documents.length; d++) {
        var fsName = safeDocFsName(app.documents[d]);
        if (fsName && fsName.toLowerCase() == psdFile.fsName.toLowerCase()) {
            doc = app.documents[d];
            openedHere = false;
            break;
        }
    }
    if (!doc) doc = app.open(psdFile);

    var results = [];
    try {
        for (var i = 0; i < total; i++) {
            var img = JOB.images[i];
            var r = null;
            try {
                r = exportOne(doc, img);
            } catch (e) {
                log("  失败 " + img.file + ": " + e + " line " + e.line);
            }
            results.push('{"file":"' + escapeJsonStr(img.file) + '","bounds":' + (r ? "[" + r.join(",") + "]" : "null") + "}");
            log((i + 1) + "/" + total + " " + img.file + (r ? "" : " (空图或失败，已跳过)"));
        }
    } finally {
        try {
            if (openedHere && doc) doc.close(SaveOptions.DONOTSAVECHANGES);
        } catch (e) {}
        app.preferences.rulerUnits = oldUnits;
    }
    writeText(JOB.result, '{"images":[' + results.join(",") + "]}");
    return "OK";
}

function inList(list, id) {
    if (!list) return false;
    for (var i = 0; i < list.length; i++) if (list[i] == id) return true;
    return false;
}

// 隐藏图层组/文档里所有文字图层（递归）
function hideTypeLayers(container) {
    var n = 0;
    for (var i = 0; i < container.layers.length; i++) {
        var l = container.layers[i];
        try {
            if (l.typename == "LayerSet") {
                n += hideTypeLayers(l);
            } else if (l.kind == LayerKind.TEXT && l.visible) {
                l.visible = false;
                n++;
            }
        } catch (e) {}
    }
    return n;
}

// 进入（临时文档里那份复制的）内嵌智能对象，隐藏里面的文字后保存回去。
// 复制到临时文档的智能对象是独立副本，不会改动原 PSD。
function hideSmartObjectText(tmp, layer) {
    try {
        app.activeDocument = tmp;
        tmp.activeLayer = layer;
        executeAction(sTID("placedLayerEditContents"), new ActionDescriptor(), DialogModes.NO);
        var so = app.activeDocument;
        if (so == tmp) return 0;
        var n = hideTypeLayers(so);
        so.close(n > 0 ? SaveOptions.SAVECHANGES : SaveOptions.DONOTSAVECHANGES);
        app.activeDocument = tmp;
        return n;
    } catch (e) {
        log("  智能对象文字隐藏失败: " + e);
        try { app.activeDocument = tmp; } catch (e2) {}
        return 0;
    }
}

// 分段条高亮段：只要剪贴层在底板形状内的部分，不要底板自身的填充。
// 做法：载入底板透明度为选区 → 隐藏底板、取消剪贴 → 合并剪贴层 → 删除选区外像素。
function applyBaseMask(tmp, base, clips) {
    try {
        app.activeDocument = tmp;
        tmp.activeLayer = base;
        var d = new ActionDescriptor();
        var r = new ActionReference();
        r.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
        d.putReference(app.charIDToTypeID("null"), r);
        var r2 = new ActionReference();
        r2.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Trsp"));
        d.putReference(app.charIDToTypeID("T   "), r2);
        executeAction(app.charIDToTypeID("setd"), d, DialogModes.NO);
        for (var i = 0; i < clips.length; i++) {
            try { if (clips[i].grouped) clips[i].grouped = false; } catch (e) {}
        }
        base.remove();
        tmp.mergeVisibleLayers();
        tmp.selection.invert();
        try { tmp.selection.clear(); } catch (e) {}
        tmp.selection.deselect();
    } catch (e) {
        log("  分段遮罩失败: " + e);
        try { tmp.selection.deselect(); } catch (e2) {}
    }
}

function exportOne(doc, img) {
    if (!img.layers || img.layers.length === 0) return null;
    // 需要隐藏的子图层（例如做成 TMP 的文字）：先在原文档临时隐藏，复制后恢复
    var hidden = [];
    var hide = img.hide || [];
    for (var h = 0; h < hide.length; h++) {
        var hl = layerById(doc, hide[h]);
        if (hl && hl.visible) { hl.visible = false; hidden.push(hl); }
    }

    var tmp = app.documents.add(doc.width, doc.height, doc.resolution, "psd_ui_tmp",
        NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
    var bounds = null;
    var maskBase = null, maskClips = [];
    try {
        var copies = 0;
        // img.layers 按 PS 中从下到上的顺序；每个复制到最上面，叠放顺序与原图一致
        for (var i = 0; i < img.layers.length; i++) {
            var src = layerById(doc, img.layers[i]);
            if (!src) continue;
            var clipped = src.typename == "ArtLayer" && src.grouped;
            var dup = src.duplicate(tmp, ElementPlacement.PLACEATBEGINNING);
            app.activeDocument = tmp;
            if (!dup.visible) dup.visible = true;
            if (clipped && dup.typename == "ArtLayer" && !dup.grouped) dup.grouped = true;
            if (inList(img.fillZero, img.layers[i])) {
                maskBase = dup;
            } else if (maskBase) {
                maskClips.push(dup);
            }
            if (inList(img.soHide, img.layers[i]) && dup.typename == "ArtLayer") {
                hideSmartObjectText(tmp, dup);
            }
            copies++;
        }
        if (maskBase) applyBaseMask(tmp, maskBase, maskClips);
        app.activeDocument = tmp;
        if (copies > 0) bounds = mergeTrimSave(tmp, JOB.outDir + "/" + img.file + ".png", img.clip || null);
    } finally {
        try {
            app.activeDocument = tmp;
            tmp.close(SaveOptions.DONOTSAVECHANGES);
        } catch (e) {}
        try {
            app.activeDocument = doc;
            for (var k = 0; k < hidden.length; k++) hidden[k].visible = true;
        } catch (e) {}
    }
    return bounds;
}

function mergeTrimSave(tmp, path, clipBox) {
    if (tmp.bitsPerChannel != BitsPerChannelType.EIGHT) tmp.bitsPerChannel = BitsPerChannelType.EIGHT;
    try {
        tmp.mergeVisibleLayers(); // 新文档自带一个空图层，可见图层 >= 2，效果会被栅格化
    } catch (e) {
        // 已经只剩一个图层（如分段遮罩已提前合并）时 PS 不允许再合并，忽略
    }
    var b = tmp.activeLayer.bounds;
    var x0 = Math.max(0, Math.floor(b[0].as("px")));
    var y0 = Math.max(0, Math.floor(b[1].as("px")));
    var x1 = Math.min(tmp.width.as("px"), Math.ceil(b[2].as("px")));
    var y1 = Math.min(tmp.height.as("px"), Math.ceil(b[3].as("px")));
    // 多画板裁切：防止图层效果/遮罩溢出到相邻画板
    if (clipBox && clipBox.length === 4) {
        x0 = Math.max(x0, Math.floor(clipBox[0]));
        y0 = Math.max(y0, Math.floor(clipBox[1]));
        x1 = Math.min(x1, Math.ceil(clipBox[2]));
        y1 = Math.min(y1, Math.ceil(clipBox[3]));
    }
    if (x1 - x0 < 1 || y1 - y0 < 1) return null;
    tmp.crop([UnitValue(x0, "px"), UnitValue(y0, "px"), UnitValue(x1, "px"), UnitValue(y1, "px")]);
    // 画板裁切后若边缘存在透明留白，再做一次透明边紧裁以得到准确像素包围盒
    var tb = tmp.activeLayer.bounds;
    var tx0 = Math.max(0, Math.floor(tb[0].as("px")));
    var ty0 = Math.max(0, Math.floor(tb[1].as("px")));
    var tx1 = Math.min(tmp.width.as("px"), Math.ceil(tb[2].as("px")));
    var ty1 = Math.min(tmp.height.as("px"), Math.ceil(tb[3].as("px")));
    if (tx1 - tx0 < 1 || ty1 - ty0 < 1) return null;
    if (tx0 > 0 || ty0 > 0 || tx1 < tmp.width.as("px") || ty1 < tmp.height.as("px")) {
        tmp.crop([UnitValue(tx0, "px"), UnitValue(ty0, "px"), UnitValue(tx1, "px"), UnitValue(ty1, "px")]);
        x0 = x0 + tx0;
        y0 = y0 + ty0;
        x1 = x0 + (tx1 - tx0);
        y1 = y0 + (ty1 - ty0);
    }
    var opt = new PNGSaveOptions();
    opt.compression = 3;
    tmp.saveAs(new File(path), opt, true, Extension.LOWERCASE);
    return [x0, y0, x1, y1];
}

function log(msg) {
    try {
        var f = new File(JOB.log);
        f.encoding = "UTF-8";
        f.open("a");
        f.writeln(msg);
        f.close();
    } catch (e) {}
}

function writeText(path, text) {
    var f = new File(path);
    f.encoding = "UTF-8";
    f.open("w");
    f.write(text);
    f.close();
}

var _psdUiStatus = "OK";
try {
    _psdUiStatus = psdExportMain();
} catch (e) {
    var errMsg = String(e) + " (line " + e.line + ")";
    log("致命错误: " + errMsg);
    try {
        writeText(JOB.result, '{"error":"' + escapeJsonStr(errMsg) + '"}');
    } catch (e2) {}
    _psdUiStatus = "ERR:" + errMsg;
}
_psdUiStatus;

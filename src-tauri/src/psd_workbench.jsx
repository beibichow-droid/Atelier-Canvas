// This script only opens private workbench copies. Photoshop assigns the layer IDs stored in SQLite.
(function (p) {
    var doc, previous = app.documents.length ? app.activeDocument : null;
    var dialogs = app.displayDialogs, units = app.preferences.rulerUnits;
    function encode(v) {
        if (v === null || v === undefined) return 'null';
        if (typeof v === 'string') return '"' + v.replace(/[\\"\u0000-\u001f\u2028\u2029]/g, function (c) {
            return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
        }) + '"';
        if (typeof v !== 'object') return String(v);
        var out = [], i;
        if (v instanceof Array) { for (i = 0; i < v.length; i++) out.push(encode(v[i])); return '[' + out.join(',') + ']'; }
        for (i in v) if (v.hasOwnProperty(i)) out.push(encode(i) + ':' + encode(v[i]));
        return '{' + out.join(',') + '}';
    }
    function box(layer) {
        var b = layer.bounds;
        return [b[0].as('px'), b[1].as('px'), b[2].as('px'), b[3].as('px')];
    }
    function tree() {
        // One Photoshop descriptor per layer supplies all fields, including folder boundaries.
        var key = stringIDToTypeID, ref = new ActionReference();
        ref.putProperty(key('property'), key('numberOfLayers'));
        ref.putEnumerated(key('document'), key('ordinal'), key('targetEnum'));
        var count = executeActionGet(ref).getInteger(key('numberOfLayers')), first = 1;
        try { if (doc.backgroundLayer) first = 0; } catch (_) {}
        var roots = [], stack = [roots], groups = [];
        for (var i = count; i >= first; i--) {
            ref = new ActionReference(); ref.putIndex(key('layer'), i);
            var d = executeActionGet(ref), section = d.getEnumerationValue(key('layerSection'));
            if (section === key('layerSectionEnd')) {
                var children = stack.pop().reverse(), groupNode = groups.pop(), extent = null;
                for (var j = 0; j < children.length; j++) {
                    var r = children[j].bbox;
                    if (r[2] <= r[0] || r[3] <= r[1]) continue;
                    extent = extent ? [Math.min(extent[0],r[0]), Math.min(extent[1],r[1]),
                        Math.max(extent[2],r[2]), Math.max(extent[3],r[3])] : r;
                }
                // Descriptor group bounds can clip off-canvas artboard children. Masks and group effects need Photoshop's exact bounds.
                groupNode.bbox = groupNode.exactBounds ? box(layer(groupNode.src)) : (extent || [0,0,0,0]);
                delete groupNode.exactBounds;
                if (groupNode.bbox[2] <= groupNode.bbox[0] || groupNode.bbox[3] <= groupNode.bbox[1]) groupNode.editable = false;
                continue;
            }
            var group = section === key('layerSectionStart'), kind = d.getInteger(key('layerKind'));
            var b = d.getObjectValue(key('bounds'));
            var bounds = [b.getUnitDoubleValue(key('left')), b.getUnitDoubleValue(key('top')),
                b.getUnitDoubleValue(key('right')), b.getUnitDoubleValue(key('bottom'))];
            var n = { src: d.getInteger(key('layerID')), name: d.getString(key('name')), visible: d.getBoolean(key('visible')),
                bbox: bounds, type: group ? 'group' : (kind === 3 ? 'text' : 'image'),
                editable: (group || kind === 1 || kind === 3 || kind === 5) && !(d.hasKey(key('background')) && d.getBoolean(key('background')))
                    && !(d.hasKey(key('artboardEnabled')) && d.getBoolean(key('artboardEnabled'))) && (group || (bounds[2] > bounds[0] && bounds[3] > bounds[1])) };
            if (kind === 3) n.text = { content: d.getObjectValue(key('textKey')).getString(key('textKey')) };
            stack[stack.length-1].push(n);
            if (group) {
                n.exactBounds = d.hasKey(key('layerEffects')) || d.getBoolean(key('hasUserMask')) || d.getBoolean(key('hasVectorMask'));
                n.children = []; stack.push(n.children); groups.push(n);
            }
        }
        return roots.reverse();
    }
    function layer(id) {
        var ref = new ActionReference(), d = new ActionDescriptor();
        ref.putIdentifier(charIDToTypeID('Lyr '), id);
        d.putReference(charIDToTypeID('null'), ref);
        d.putBoolean(charIDToTypeID('MkVs'), false);
        executeAction(charIDToTypeID('slct'), d, DialogModes.NO);
        return doc.activeLayer;
    }
    function preview(path, sourceDoc) {
        var copy = sourceDoc.duplicate('Atelier preview', true);
        try {
            if (copy.mode !== DocumentMode.RGB) copy.changeMode(ChangeMode.RGB);
            copy.bitsPerChannel = BitsPerChannelType.EIGHT;
            var w = copy.width.as('px'), h = copy.height.as('px'), scale = Math.min(1, 1440 / Math.max(w, h));
            if (scale < 1) copy.resizeImage(UnitValue(Math.max(1, Math.round(w * scale)), 'px'), UnitValue(Math.max(1, Math.round(h * scale)), 'px'));
            var png = new PNGSaveOptions(); png.compression = 4;
            copy.saveAs(new File(path), png, true, Extension.LOWERCASE);
        } finally { copy.close(SaveOptions.DONOTSAVECHANGES); app.activeDocument = sourceDoc; }
    }
    function descriptor(id) {
        var ref = new ActionReference(); ref.putIdentifier(charIDToTypeID('Lyr '),id);
        return executeActionGet(ref);
    }
    function setEye(id, visible) {
        var subject = layer(id), parent = subject.parent, hiddenParents = [];
        while (parent.typename === 'LayerSet') {
            if (!descriptor(parent.id).getBoolean(stringIDToTypeID('visible'))) hiddenParents.push(parent);
            parent = parent.parent;
        }
        subject.visible = visible;
        for (var h = 0; h < hiddenParents.length; h++) hiddenParents[h].visible = false;
    }
    function isClipped(l) {
        if (l.typename === 'ArtLayer') return l.grouped;
        var d = descriptor(l.id), key = stringIDToTypeID('group');
        return d.hasKey(key) && d.getBoolean(key);
    }
    function clip(l, enabled) {
        if (isClipped(l) === enabled) return;
        doc.activeLayer = l;
        executeAction(charIDToTypeID(enabled ? 'GrpL' : 'Ungr'), undefined, DialogModes.NO);
    }
    function circleClipBounds(target) {
        var siblings = target.parent.layers, below = false, key = stringIDToTypeID;
        for (var i = 0; i < siblings.length; i++) {
            if (siblings[i].id === target.id) { below = true; continue; }
            if (!below || isClipped(siblings[i])) continue;
            var base = descriptor(siblings[i].id), origin = key('keyOriginType');
            if (!base.hasKey(origin) || base.getType(origin) !== DescValueType.LISTTYPE) return null;
            var paths = base.getList(origin);
            if (paths.count !== 1 || paths.getType(0) !== DescValueType.OBJECTTYPE) return null;
            var shape = paths.getObjectValue(0);
            if (!shape.hasKey(origin) || shape.getInteger(origin) !== 5) return null;
            var b = base.getObjectValue(key('boundsNoEffects'));
            var rect = [b.getUnitDoubleValue(key('left')),b.getUnitDoubleValue(key('top')),
                b.getUnitDoubleValue(key('right')),b.getUnitDoubleValue(key('bottom'))];
            return Math.abs((rect[2]-rect[0])-(rect[3]-rect[1])) < 1 ? rect : null;
        }
        return null;
    }
    function place(path, target, folder, bounds, style) {
        var d = new ActionDescriptor();
        d.putPath(charIDToTypeID('null'), new File(path));
        doc.activeLayer = target;
        executeAction(charIDToTypeID('Plc '), d, DialogModes.NO);
        var art = doc.activeLayer;
        if (art.parent.id !== folder.id) art.move(folder, ElementPlacement.INSIDE);
        var b = box(art), w = bounds[2]-bounds[0], h = bounds[3]-bounds[1];
        if (b[2] <= b[0] || b[3] <= b[1] || w <= 0 || h <= 0) throw Error('图层或替换图没有可见像素');
        // Extend the image one pixel under the live circle's antialiased edge.
        var scale = 100 * (style.cover ? Math.max((w+2)/(b[2]-b[0]), (h+2)/(b[3]-b[1])) :
            Math.min(w/(b[2]-b[0]), h/(b[3]-b[1])));
        art.resize(scale, scale, AnchorPosition.MIDDLECENTER);
        b = box(art);
        art.translate(UnitValue((bounds[0]+bounds[2]-b[0]-b[2])/2, 'px'), UnitValue((bounds[1]+bounds[3]-b[1]-b[3])/2, 'px'));
        if (style.effects) {
            var ref = new ActionReference(), set = new ActionDescriptor();
            var fx = stringIDToTypeID('layerEffects');
            ref.putProperty(charIDToTypeID('Prpr'), fx); ref.putIdentifier(charIDToTypeID('Lyr '), art.id);
            set.putReference(charIDToTypeID('null'),ref); set.putObject(charIDToTypeID('T   '),fx,style.effects);
            executeAction(charIDToTypeID('setd'),set,DialogModes.NO);
        }
        if (style.clipped) art.grouped = true;
        art.opacity = style.opacity;
        if (style.blend !== BlendMode.PASSTHROUGH) art.blendMode = style.blend;
        return art;
    }
    var keepOpen = false;
    try {
        app.displayDialogs = DialogModes.NO; app.preferences.rulerUnits = Units.PIXELS;
        var source = new File(p.input);
        if (p.action === 'reveal') {
            var dirPrefix = source.parent.fsName.toLowerCase();
            for (var r = app.documents.length - 1; r >= 0; r--) {
                var openPath = '';
                try { openPath = app.documents[r].fullName.fsName.toLowerCase(); } catch (_) {}
                if (openPath.indexOf(dirPrefix) === 0 && app.documents[r].name.indexOf('view-') === 0) {
                    app.documents[r].close(SaveOptions.DONOTSAVECHANGES);
                }
            }
            doc = app.open(source);
            if (p.eyes) for (var re = 0; re < p.eyes.length; re++) setEye(p.eyes[re].id, p.eyes[re].visible);
            if (p.targetLayerId) {
                try { layer(p.targetLayerId); } catch (_) {
                    if (p.fallbackLayerId) try { layer(p.fallbackLayerId); } catch (_) {}
                }
            }
            app.activeDocument = doc;
            try { app.bringToFront(); } catch (_) {}
            keepOpen = true;
            return encode({ opened: true });
        }
        for (var f = 0; f < app.documents.length; f++) {
            var openedPath = '';
            try { openedPath = app.documents[f].fullName.fsName; } catch (_) {}
            if (openedPath.toLowerCase() === source.fsName.toLowerCase()) throw Error('此工坊工作副本正在 Photoshop 中打开，请关闭该副本后重试');
        }
        doc = app.open(source);
        var value = {};
        if (p.action === 'import') {
            value = { canvas: [doc.width.as('px'), doc.height.as('px')], nodes: tree(), intrinsicVisibility: true };
        } else if (p.action === 'reference') {
            // Cropping a Photoshop artboard document leaves its artboard extents intact.
            // Use the PSD slicing tool's full-size transparent document, then trim the merged pixels.
            var target = layer(p.layerId), isolated;
            try {
                isolated = app.documents.add(doc.width, doc.height,
                    doc.resolution, 'Atelier layer reference', NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
                app.activeDocument = doc;
                var copyLayer = target.duplicate(isolated, ElementPlacement.PLACEATBEGINNING);
                app.activeDocument = isolated; isolated.activeLayer = copyLayer;
                if (isClipped(copyLayer)) executeAction(charIDToTypeID('Ungr'), undefined, DialogModes.NO);
                copyLayer.allLocked = false; copyLayer.visible = true;
                isolated.mergeVisibleLayers();
                var position = box(isolated.activeLayer);
                if (position[2] <= position[0] || position[3] <= position[1]) throw Error('目标图层没有可见像素');
                isolated.crop([UnitValue(position[0],'px'), UnitValue(position[1],'px'), UnitValue(position[2],'px'), UnitValue(position[3],'px')]);
                preview(p.preview, isolated);
            } finally { if (isolated) isolated.close(SaveOptions.DONOTSAVECHANGES); app.activeDocument = doc; }
            return encode(value);
        } else if (p.action !== 'visibility') {
            var target = layer(p.layerId), originalBox = p.bounds, folder;
            var flat = !p.folderId && target.typename === 'ArtLayer' && target.grouped;
            var previousArt, flatVisible, circle;
            if (flat) {
                // A folder cannot replace a clipped art layer in Photoshop's clipping stack.
                // Keep alternatives adjacent to the original, above the same live base.
                folder = target.parent;
                circle = circleClipBounds(target);
                previousArt = p.previousSelectedId ? layer(p.previousSelectedId) : target;
                flatVisible = descriptor(previousArt.id).getBoolean(stringIDToTypeID('visible'));
            } else if (p.folderId) folder = layer(p.folderId);
            else {
                var visible = descriptor(target.id).getBoolean(stringIDToTypeID('visible')), clipped = isClipped(target), wasLocked = target.allLocked, above = [], siblings = target.parent.layers;
                for (var k = 0; k < siblings.length; k++) {
                    if (siblings[k].id === target.id) break;
                    if (isClipped(siblings[k])) above.push(siblings[k].id); else above = [];
                }
                target.allLocked = false;
                // Photoshop's Group Layers command can wrap an existing LayerSet in place.
                var make = new ActionDescriptor(), groupClass = new ActionReference(), from = new ActionReference();
                groupClass.putClass(stringIDToTypeID('layerSection'));
                make.putReference(charIDToTypeID('null'), groupClass);
                from.putEnumerated(charIDToTypeID('Lyr '), charIDToTypeID('Ordn'), charIDToTypeID('Trgt'));
                make.putReference(charIDToTypeID('From'), from);
                executeAction(charIDToTypeID('Mk  '), make, DialogModes.NO);
                folder = doc.activeLayer;
                target = layer(p.layerId);
                folder.name = target.name + ' · 方案';
                clip(target, false); target.allLocked = wasLocked; folder.visible = visible;
                clip(folder, clipped);
                for (var a = above.length-1; a >= 0; a--) {
                    clip(layer(above[a]), true);
                }
            }
            var chosen, style;
            if (p.action === 'image' || p.action === 'batchImages') {
                var original = descriptor(target.id), fx = stringIDToTypeID('layerEffects');
                style = { effects:original.hasKey(fx) ? original.getObjectValue(fx) : null, opacity:target.opacity,
                    blend:target.blendMode, clipped:flat, cover:!!circle };
                if (circle) originalBox = circle;
            }
            if (p.action === 'select') chosen = layer(p.selectedId);
            else if (p.action === 'batchImages') {
                var variants = [];
                for (var j = 0; j < p.assets.length; j++) {
                    if (chosen) chosen.visible = false;
                    chosen = place(p.assets[j].asset, target, folder, originalBox, style);
                    chosen.name = p.assets[j].label;
                    if (chosen.id === target.id || chosen.parent.id !== folder.id) throw Error('新方案未放入目标组');
                    variants.push({ id: chosen.id, label: chosen.name });
                }
            }
            else {
                if (p.action === 'text') {
                    if (target.kind !== LayerKind.TEXT) throw Error('请选择文字图层');
                    chosen = target.duplicate(); chosen.allLocked = false; chosen.textItem.contents = p.text.replace(/\r?\n/g, '\r');
                } else chosen = place(p.asset, target, folder, originalBox, style);
                chosen.name = p.label;
            }
            // Only commit a switch if both the original and the selected version exist as separate folder entries.
            if (target.id !== p.layerId || target.parent.id !== folder.id || chosen.parent.id !== folder.id ||
                (p.action !== 'select' && chosen.id === target.id)) throw Error('无法确认原始图层与方案的对应关系，本次修改已取消');
            if (flat) {
                if (previousArt.id !== chosen.id) previousArt.visible = false;
                chosen.visible = flatVisible;
            } else for (var i = 0; i < folder.layers.length; i++) folder.layers[i].visible = folder.layers[i].id === chosen.id;
            value = { folderId: flat ? null : folder.id, selectedId: chosen.id, selectedName: chosen.name };
            if (variants) value.variants = variants;
        }
        if (p.eyes) for (var e = 0; e < p.eyes.length; e++) {
            var eye = p.eyes[e];
            var eyeId = eye.id;
            if (flat && eyeId === (p.previousSelectedId || p.layerId)) eyeId = value.selectedId;
            else if (eyeId === p.layerId && value.folderId) eyeId = value.folderId;
            setEye(eyeId, eye.visible);
        }
        if (p.output) {
            var options = new PhotoshopSaveOptions(); options.layers = true; options.embedColorProfile = true;
            doc.saveAs(new File(p.output), options, true, Extension.LOWERCASE);
        }
        if (p.preview) preview(p.preview, doc);
        return encode(value);
    } finally {
        try { if (doc && !keepOpen) doc.close(SaveOptions.DONOTSAVECHANGES); }
        finally {
            if (!keepOpen && previous) app.activeDocument = previous;
            app.displayDialogs = dialogs; app.preferences.rulerUnits = units;
        }
    }
})(__PSD_JOB__)

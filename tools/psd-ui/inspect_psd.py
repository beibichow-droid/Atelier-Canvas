"""阶段 1：读 PSD 结构（不渲染图层），输出 structure.json + preview.png + 各画板预览图。
大 PSD 也只需几秒：只解析图层记录，预览图直接取 PSD 内嵌的合成图。"""
import logging
import math
import os
import warnings

from psd_tools import PSDImage
from psd_tools.constants import Resource

from common import argb01_to_hex, color_from_desc, desc_get, num, rgba_hex, save_json

warnings.filterwarnings("ignore")
logging.getLogger("psd_tools").setLevel(logging.ERROR)

JUSTIFY = {0: "left", 1: "right", 2: "center"}


def doc_dpi(psd):
    try:
        h = psd.image_resources.get_data(Resource.RESOLUTION_INFO).horizontal
        return h / 65536.0 if h > 10000 else float(h)
    except Exception:
        return 72.0


def _raw(v):
    v = getattr(v, "value", v)
    if isinstance(v, bytes):
        v = v.decode("latin1", "ignore")
    return str(v).strip("'\x00 ")


def fx_list(layer):
    if not layer.has_effects() or not layer.effects.enabled:
        return []
    out = []
    for e in layer.effects:
        if not getattr(e, "enabled", True):
            continue
        d = {"type": type(e).__name__}
        for attr in ("size", "opacity", "distance", "angle"):
            v = num(getattr(e, attr, None))
            if v is not None:
                d[attr] = round(v, 2)
        bm = getattr(e, "blend_mode", None)
        if bm is not None:
            d["blend"] = _raw(bm)
        color = getattr(e, "color", None)
        if color is not None:
            hexc = color_from_desc(color)
            if hexc:
                d["color"] = hexc
        if d["type"] == "Stroke":
            d["position"] = _raw(getattr(e, "position", ""))
            d["fill"] = _raw(getattr(e, "fill_type", ""))
        out.append(d)
    return out


def solid_color_info(layer):
    """提取纯色填充图层（solidcolorfill）或矢量形状纯色填充的 RGBA 颜色。"""
    if layer.kind not in ("solidcolorfill", "shape"):
        return None
    tb = getattr(layer, "tagged_blocks", None)
    if not tb:
        return None
    for key in (b"SoCo", b"vscg"):
        try:
            blk = tb.get_data(key)
        except Exception:
            blk = None
        if blk is None:
            continue
        clr = desc_get(blk, "Clr ")
        rgb = color_from_desc(clr)
        if rgb:
            op = (layer.opacity / 255.0) * (getattr(layer, "fill_opacity", 255) / 255.0)
            return rgba_hex(rgb, op)
    return None


def shape_info(layer):
    """读取矢量形状几何信息（矩形/圆角矩形/椭圆 + 圆角半径），辅助九宫格判定。"""
    if layer.kind != "shape":
        return None
    orig = getattr(layer, "origination", None)
    if not orig:
        return None
    for o in orig:
        kind = type(o).__name__
        if kind == "Invalidated":
            continue
        info = {"type": kind}
        radii = getattr(o, "radii", None)
        if radii:
            vals = {}
            for k in ("topLeft", "topRight", "bottomLeft", "bottomRight"):
                v = num(desc_get(radii, k))
                if v is not None:
                    vals[k] = round(v, 1)
            if vals:
                info["radii"] = vals
        return info
    return None


def text_info(layer, dpi):
    try:
        ed, rd = layer.engine_dict, layer.resource_dict
        runs = ed["StyleRun"]["RunArray"]
        # 跳过纯空白首段，优先取有内容的样式段
        style = runs[0]["StyleSheet"]["StyleSheetData"]
        fonts = rd["FontSet"]
        font = _raw(fonts[int(style.get("Font", 0))]["Name"])
        tr = layer.transform
        scale_y = math.hypot(tr[2], tr[3]) if tr else 1.0
        size = float(num(style.get("FontSize", 24)) or 24) * scale_y * dpi / 72.0
        values = [num(v) for v in style.get("FillColor", {}).get("Values", [1, 1, 1, 1])]
        para = ed["ParagraphRun"]["RunArray"][0]["ParagraphSheet"]["Properties"]
        shape = ed["Rendered"]["Shapes"]["Children"][0].get("ShapeType", 0)
        # 仅统计实际包含非空白文本的 run 的颜色，避免尾随换行符误判为多颜色
        run_lens = ed["StyleRun"].get("RunLengthArray") or []
        raw_text = layer.text or ""
        colors = set()
        pos = 0
        rich = []
        for idx, r in enumerate(runs):
            rlen = int(run_lens[idx]) if idx < len(run_lens) else len(raw_text) - pos
            seg = raw_text[pos:pos + rlen]
            pos += rlen
            fc = r["StyleSheet"]["StyleSheetData"].get("FillColor")
            if seg.strip():
                colors.add(str(fc))
            vals = [num(v) for v in (fc or {}).get("Values", [1, 1, 1, 1])]
            seg = seg.replace(chr(13), chr(10)).replace("<", "<noparse><</noparse>")
            if rich and rich[-1][0] == vals:
                rich[-1][1] += seg
            else:
                rich.append([vals, seg])
        if not colors:
            colors = {str(r["StyleSheet"]["StyleSheetData"].get("FillColor")) for r in runs}
        return {
            "content": raw_text.replace("\r", "\n").strip("\n"),
            "font": font,
            "size": round(size, 1),
            "color": argb01_to_hex(values),
            "align": JUSTIFY.get(int(para.get("Justification", 0)), "left"),
            "box": int(shape) == 1,
            "multiColor": len(colors) > 1,
            # 多颜色文字转 TMP 富文本（<color=#RRGGBBAA>），可本地化文字不进切图
            "richText": "".join(
                "<color={}>{}</color>".format(argb01_to_hex(v), t) for v, t in rich
            ).strip(chr(10)) if len(colors) > 1 else "",
        }
    except Exception as ex:  # 文字引擎数据缺失时退化为图片
        return {"content": getattr(layer, "text", ""), "error": str(ex)}


def smart_object_texts(layer, max_bytes=40 * 1024 * 1024):
    """解析内嵌智能对象里的文字图层（按钮“兑换”等字常被做进智能对象里），映射到外层文档坐标。
    规范：可本地化文字不做进切图——导出时会进入智能对象隐藏这些文字，并在 Unity 里生成 TMP 文字。"""
    try:
        so = layer.smart_object
    except Exception:
        return None, False
    if so is None:
        return None, False
    embedded = str(getattr(so, "kind", "")).lower() == "data"
    data = getattr(so, "data", None) if embedded else None
    if not data or len(data) > max_bytes:
        return None, embedded
    try:
        import io
        inner = PSDImage.open(io.BytesIO(data))
    except Exception:
        return None, embedded
    try:
        box = [float(v) for v in (getattr(so, "transform_box", None) or [])]
    except Exception:
        box = []
    if len(box) < 8 or inner.width <= 0 or inner.height <= 0:
        x0, y0, x1, y1 = layer.bbox
        box = [x0, y0, x1, y0, x1, y1, x0, y1]
    ox, oy = box[0], box[1]
    sx = (box[2] - box[0]) / float(inner.width) if inner.width else 1.0
    sy = (box[5] - box[1]) / float(inner.height) if inner.height else 1.0
    if abs(box[3] - box[1]) > 1 or abs(box[6] - box[0]) > 1:
        return None, embedded  # 有旋转/斜切的智能对象不做文字映射，避免位置错乱
    inner_dpi = doc_dpi(inner)
    texts = []
    for il in inner.descendants():
        if il.kind != "type" or not il.is_visible():
            continue
        content = (il.text or "").strip()
        if not content:
            continue
        info = text_info(il, inner_dpi)
        if "error" in info:
            continue
        bx0, by0, bx1, by1 = il.bbox
        info["size"] = round(float(info.get("size", 24)) * sy, 1)
        texts.append({
            "id": il.layer_id,
            "name": il.name,
            "bbox": [
                int(round(ox + bx0 * sx)),
                int(round(oy + by0 * sy)),
                int(round(ox + bx1 * sx)),
                int(round(oy + by1 * sy)),
            ],
            "text": info,
            "fx": fx_list(il),
        })
    return texts or None, embedded


def walk(group, dpi):
    nodes, clip_ids = [], set()
    for layer in group:
        if layer.layer_id in clip_ids:
            continue
        fill_op = getattr(layer, "fill_opacity", 255)
        n = {
            "id": layer.layer_id,
            "name": layer.name,
            "kind": layer.kind,
            "visible": bool(layer.visible),
            "bbox": [int(v) for v in layer.bbox],
            "opacity": round(layer.opacity / 255.0, 3),
            "blend": str(layer.blend_mode).split(".")[-1],
        }
        if fill_op is not None and fill_op < 255:
            n["fillOpacity"] = round(fill_op / 255.0, 3)
        if layer.has_mask() or layer.has_vector_mask():
            n["hasMask"] = True
        clips = [c.layer_id for c in getattr(layer, "clip_layers", []) or [] if c.visible]
        if layer.clipping and nodes:
            if layer.visible:
                nodes[-1].setdefault("clips", []).append(layer.layer_id)
                nodes[-1].setdefault("clipInfo", []).append(clip_meta(layer))
            continue
        all_clips = [c.layer_id for c in getattr(layer, "clip_layers", []) or []]
        clip_ids.update(all_clips)
        if clips:
            n["clips"] = clips
            # 剪贴进来的图层类型：矢量装饰 vs 位图内容（技能图标/头像等动态内容常以剪贴蒙版放进底框）
            n["clipInfo"] = [clip_meta(c) for c in getattr(layer, "clip_layers", []) or [] if c.visible]
        fx = fx_list(layer)
        if fx:
            n["fx"] = fx
        sc = solid_color_info(layer)
        if sc:
            n["solidColor"] = sc
        sh = shape_info(layer)
        if sh:
            n["shape"] = sh
        if layer.kind == "type":
            n["text"] = text_info(layer, dpi)
        if layer.kind == "smartobject":
            so_texts, embedded = smart_object_texts(layer)
            n["soEmbedded"] = bool(embedded)
            if so_texts:
                n["soTexts"] = so_texts
        if layer.is_group():
            n["children"] = walk(layer, dpi)
        nodes.append(n)
    return nodes


def clip_meta(layer):
    meta = {
        "id": layer.layer_id,
        "name": layer.name,
        "kind": layer.kind,
        "bbox": [int(v) for v in layer.bbox],
    }
    try:
        if layer.has_effects() and layer.effects.enabled:
            meta["fx"] = [type(e).__name__ for e in layer.effects if getattr(e, "enabled", True)]
    except Exception:
        pass
    return meta


def collect_artboards(tree):
    """提取顶层画板列表。"""
    out = []
    for n in tree:
        if n.get("kind") == "artboard":
            x0, y0, x1, y1 = n["bbox"]
            if x1 > x0 and y1 > y0:
                out.append({
                    "id": n["id"],
                    "name": n["name"],
                    "bbox": list(n["bbox"]),
                    "canvas": [x1 - x0, y1 - y0],
                    "visible": n.get("visible", True),
                    "preview": "artboard_{}.png".format(n["id"]),
                })
    return out


def inspect(psd_path, workdir, preview_edge=1280):
    psd = PSDImage.open(psd_path)
    dpi = doc_dpi(psd)
    tree = walk(psd, dpi)
    artboards = collect_artboards(tree)
    structure = {
        "psd": os.path.abspath(psd_path),
        "canvas": [psd.width, psd.height],
        "dpi": dpi,
        "artboards": artboards,
        "tree": tree,
    }
    os.makedirs(workdir, exist_ok=True)
    save_json(os.path.join(workdir, "structure.json"), structure)
    image = psd.topil() or psd.composite()
    image.save(os.path.join(workdir, "preview_full.png"))

    # 为每个画板裁切清晰的单画板预览图（供前端切画板预览 & LLM 视觉精准看图）
    for ab in artboards:
        x0, y0, x1, y1 = ab["bbox"]
        cx0 = max(0, min(image.width, x0))
        cy0 = max(0, min(image.height, y0))
        cx1 = max(cx0, min(image.width, x1))
        cy1 = max(cy0, min(image.height, y1))
        if cx1 > cx0 and cy1 > cy0:
            crop = image.crop((cx0, cy0, cx1, cy1))
            crop.save(os.path.join(workdir, ab["preview"]))

    thumb = image.copy()
    thumb.thumbnail((preview_edge, preview_edge))
    thumb.save(os.path.join(workdir, "preview.png"))
    return structure

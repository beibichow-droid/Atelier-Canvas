"""阶段 1b：structure.json (+ overrides.json + rules.json) → plan.json + plan.md。
支持多画板（Artboard）拆解、智能控件识别、自动九宫格候选、纯色免切图、Unity 锚点推断与规范体检。"""
import math
import os
import re

from common import (
    BUTTON_RE,
    CLOSE_RE,
    EXCLUDE_NINE_SLICE_RE,
    MODAL_MASK_RE,
    NINE_SLICE_NAME_RE,
    PROGRESS_RE,
    NAME_GLOSSARY,
    NAME_MAX_LEN,
    ROLE_PREFIX,
    STRETCH_ROLES,
    TYPE_PREFIXES,
    _ascii_words,
    naming_module,
    normalize_file_stem,
    anchor_spec,
    bbox_size,
    clip_bbox,
    compute_ui_scale,
    is_generic_name,
    load_json,
    load_rules,
    safe_file_stem,
    safe_node_name,
    save_json,
    split_tags,
)

TEXT_FX_OK = {"Stroke", "DropShadow"}
# 智能对象内文字：除颜色叠加/描边/投影外还有渐变、发光、斜面等效果的视为艺术字，保留在图里
SO_TEXT_FX_OK = {"Stroke", "DropShadow", "ColorOverlay"}
CONTAINER_KINDS = {"group", "artboard"}
RASTER_KINDS = {"pixel", "smartobject"}
VECTOR_KINDS = {"shape", "solidcolorfill", "gradientfill"}


def box_area(b):
    w, h = bbox_size(b)
    return w * h


def inter_area(a, b):
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    return max(0, x1 - x0) * max(0, y1 - y0)


def is_frame_like(n):
    """矢量底框/描边框：可以作为“框 + 内容”拆分里的框。"""
    if n.get("kind") in VECTOR_KINDS:
        return True
    return any(f.get("type") == "Stroke" for f in n.get("fx", []) or [])


class PlanBuilder:
    def __init__(self, overrides, rules, canvas):
        # overrides: {"<layerId>": "merge" | {"tags": "...", "name": "...", "file": "...", "nineSlice": ..., "anchor": ..., "role": ..., "exportMode": ..., "button": ...}}
        self.overrides = overrides or {}
        self.rules = rules or {}
        self.canvas = canvas or [750, 1334]
        self.stems = set()
        self.auto_stems = set()
        self.untranslated = []
        naming = self.rules.get("naming") or {}
        self.glossary = dict(NAME_GLOSSARY, **(naming.get("glossary") or {}))
        self.module = naming_module(self.rules, self.rules.get("_psd", ""))
        self.common_words = set(naming.get("common") or ["reddot"])
        self.warnings = []
        self.issues = []
        dyn = self.rules.get("dynamicContent") or {}
        # 规范：动态内容（技能图标/头像/立绘）不烘焙进底框，只留占位节点由程序运行时赋图
        self.dyn_clip_art = bool(dyn.get("clipArt", True))
        self.dyn_card_art = bool(dyn.get("cardArt", True))
        self.dyn_max_card = int(dyn.get("maxCardSize", 256))
        # 规范：可本地化文字不做进切图（含藏在智能对象里的按钮文字）
        self.textless = bool(self.rules.get("textlessUi", True))
        # 规范：列表里重复的卡片只保留第 1 个模板
        self.list_repeat = bool(self.rules.get("listRepeatTemplate", True))

    # ---------- 标签与覆盖解析 ----------
    def override_of(self, n):
        ov = self.overrides.get(str(n["id"]))
        if isinstance(ov, str):
            return {"tags": ov}
        return ov if isinstance(ov, dict) else {}

    def tags_of(self, n):
        base, tags = split_tags(n.get("name", ""))
        ov = self.override_of(n)
        if ov:
            for t in (ov.get("tags") or "").split("@"):
                if t.strip():
                    k, _, v = t.partition("=")
                    k = k.strip().lower()
                    if k == "button":
                        k = "btn"
                    elif k in ("nineslice", "9slice", "sliced"):
                        k = "9s"
                    tags[k] = v.strip()
            mode = (ov.get("exportMode") or "").strip().lower()
            if mode in ("merge", "group", "img", "skip", "solid", "text", "slot"):
                tags[mode] = ""
            if ov.get("hideText") is False:
                tags["keeptext"] = ""
            elif ov.get("hideText") is True:
                tags["hidetext"] = ""
            if ov.get("slotKind"):
                tags["slotkind"] = str(ov["slotKind"])
            if ov.get("mirror") is False or str(ov.get("mirror") or "").lower() in ("off", "none"):
                tags["nomirror"] = ""
            if ov.get("button") is True:
                tags["btn"] = ""
            elif ov.get("button") is False:
                tags.pop("btn", None)
                tags["nobtn"] = ""
            if ov.get("nineSlice") is False:
                tags["no9s"] = ""
                tags.pop("9s", None)
            elif ov.get("nineSlice") == "auto":
                tags["9s"] = ""
                tags.pop("no9s", None)
            elif isinstance(ov.get("nineSlice"), list) and len(ov["nineSlice"]) >= 4:
                tags["9s"] = ",".join(str(int(round(float(x)))) for x in ov["nineSlice"][:4])
                tags.pop("no9s", None)
            if ov.get("anchor"):
                tags["anchor"] = str(ov["anchor"])
            if ov.get("role"):
                tags["role"] = str(ov["role"])
            if ov.get("name"):
                base = str(ov["name"])
        return base, tags, ov

    def unique_stem(self, base, layer_id, preferred_file=None, role=None, artboard_ctx=None):
        """按命名规范生成文件名：btn_<属性>、<模块>_<属性>_<名称>、common_<属性>_<名称>，同类重名 _01/_02。"""
        prefix = ROLE_PREFIX.get(role or "", "img")
        if preferred_file:
            stem = normalize_file_stem(preferred_file)
        else:
            words = "" if is_generic_name(base) else _ascii_words(base, self.glossary)
            stem = self.compose_stem(prefix, words, role)
            if not words:
                self.untranslated.append((layer_id, base, stem, artboard_ctx))
        stem = (stem or "{}_{}".format(self.module, prefix))[:NAME_MAX_LEN].strip("_")
        cand, i = stem, 1
        if not preferred_file and not re.search(r"_\d{2}$", stem):
            if self.numbered(stem):
                cand = "{}_01".format(stem)
            elif stem in self.stems:
                cand = "{}_02".format(stem)
        while cand in self.stems:
            i += 1
            m = re.match(r"^(.*)_(\d{2})$", cand)
            cand = "{}_{:02d}".format(m.group(1) if m else stem, int(m.group(2)) + 1 if m else i)
        self.stems.add(cand)
        return cand

    def numbered(self, stem):
        """未翻译的中文名按类型编号：首张就带 _01，方便与后续 _02 对齐。"""
        return stem in self.auto_stems

    def compose_stem(self, prefix, words, role):
        parts = [w for w in (words or "").split("_") if w]
        is_btn = role in ("Button", "ButtonBg", "CloseBtn")
        if is_btn:
            parts = [w for w in parts if w not in ("btn", "button")]
            if role == "CloseBtn" and "close" not in parts:
                parts.insert(0, "close")
            return "_".join(["btn"] + parts) if parts else self.auto_stem("btn")
        if not parts:
            return self.auto_stem("{}_{}".format(self.module, prefix))
        head = self.module
        if parts[0] in (self.module, "common"):
            head, parts = parts[0], parts[1:]
        if parts and parts[0] in TYPE_PREFIXES:
            attr, parts = parts[0], parts[1:]
        else:
            attr = prefix
        if (set(parts) | {attr}) & self.common_words:
            head = "common"
        return "_".join([head, attr] + parts)

    def auto_stem(self, stem):
        self.auto_stems.add(stem)
        return stem

    @staticmethod
    def has_text(n):
        if n["kind"] == "type" and n.get("visible", True):
            return True
        return any(PlanBuilder.has_text(c) for c in n.get("children", []))

    @staticmethod
    def all_generic(n):
        return all(
            is_generic_name(c["name"]) and "@" not in c["name"] and PlanBuilder.all_generic(c)
            for c in n.get("children", [])
        )

    def is_plain(self, n):
        """无意义命名、无标签的普通图层（可被安全归类为背景或合成图）。"""
        base, tags, ov = self.tags_of(n)
        if tags or ov:
            return False
        if n["kind"] == "artboard":
            return False
        if n["kind"] in ("group", "type"):
            return (
                n["kind"] == "group"
                and not self.has_text(n)
                and self.all_generic(n)
                and (is_generic_name(n["name"]) or bool(BUTTON_RE.search(base)))
            )
        return is_generic_name(n["name"])

    @staticmethod
    def layer_ids(n):
        return [n["id"]] + list(n.get("clips", []))

    @staticmethod
    def node_bbox(n, clip_box=None):
        b = n.get("bbox") or [0, 0, 0, 0]
        return clip_bbox(b, clip_box) if clip_box else [int(v) for v in b]

    def union_bbox(self, nodes, clip_box=None):
        boxes = []
        for x in nodes:
            b = self.node_bbox(x, clip_box)
            if b[2] > b[0] and b[3] > b[1]:
                boxes.append(b)
        if not boxes:
            return [0, 0, 0, 0]
        return [
            min(b[0] for b in boxes),
            min(b[1] for b in boxes),
            max(b[2] for b in boxes),
            max(b[3] for b in boxes),
        ]

    @staticmethod
    def overlaps(a, b, pad=0):
        return a[0] - pad < b[2] and b[0] - pad < a[2] and a[1] - pad < b[3] and b[1] - pad < a[3]

    @staticmethod
    def is_progress_pair(a, b, a_box, b_box):
        """识别重叠的横向/纵向进度条底板 + 填充条（要求均为矢量形状，避免误判底条+左侧小图标）。"""
        if a.get("kind") != "shape" or b.get("kind") != "shape":
            return False
        aw, ah = bbox_size(a_box)
        bw, bh = bbox_size(b_box)
        if min(aw, ah, bw, bh) < 4:
            return False
        # 横向进度条：同高、左对齐、宽度不同、高度较窄
        if ah <= 44 and bh <= 44 and abs(ah - bh) <= 6 and abs(a_box[1] - b_box[1]) <= 6:
            if abs(a_box[0] - b_box[0]) <= 8 and max(aw, bw) >= max(ah, bh) * 2.5:
                if min(aw, bw) <= max(aw, bw) * 0.94:
                    return True
        # 纵向进度条
        if aw <= 44 and bw <= 44 and abs(aw - bw) <= 6 and abs(a_box[0] - b_box[0]) <= 6:
            if abs(a_box[3] - b_box[3]) <= 8 and max(ah, bh) >= max(aw, bw) * 2.5:
                if min(ah, bh) <= max(ah, bh) * 0.94:
                    return True
        return False

    def should_cluster(self, a, b, clip_box, group_name=""):
        """判断两个普通图层是否应该合并为同一张切片。"""
        ab = self.node_bbox(a, clip_box)
        bb = self.node_bbox(b, clip_box)
        if not self.overlaps(ab, bb, 0):
            return False
        # 进度条底与填充条必须拆开
        if self.is_progress_pair(a, b, ab, bb):
            return False
        aw, ah = bbox_size(ab)
        bw, bh = bbox_size(bb)
        area_a, area_b = aw * ah, bw * bh
        big_area, small_area = max(area_a, area_b), max(1, min(area_a, area_b))
        big_dim = max(aw, ah, bw, bh)
        # 避免超大底框/标签条吞并上方较小的独立控件（如分页底条吞并分页按钮、大背景吞并小图标）
        if big_dim >= 160 and big_area >= 12000 and (big_area / small_area) >= 2.8:
            return False
        ia = inter_area(ab, bb)
        contained = ia >= 0.9 * small_area
        # 局部压边（如技能圆框底部压着的等级胶囊条、卡片角上的徽章）：两个都是独立控件，各自切图
        if not contained and ia < 0.55 * small_area and min(aw, ah, bw, bh) >= 12:
            return False
        # 框 + 框内小元素（导航菱形底 + 图标、卡片框 + 星星/职业徽章）：框可复用，内容单独切
        if contained and small_area / max(1, big_area) <= 0.30:
            big_node = a if area_a >= area_b else b
            if is_frame_like(big_node):
                return False
        # 在明确叫“进度条/Slider”的组里，保持滑块/轨道/加减框分离，但允许按钮框和内部居中符号合成一个按钮图标
        if PROGRESS_RE.search(group_name or ""):
            if max(aw, bw) >= 100 or max(ah, bh) >= 100:
                return False
        return True

    def separate(self, a, b, clip_box):
        """两个图层必须分开切（局部压边的独立控件 / 框 + 框内小元素）。用于阻止经由第三个图层的传递合并。"""
        ab = self.node_bbox(a, clip_box)
        bb = self.node_bbox(b, clip_box)
        if not self.overlaps(ab, bb, 0):
            return False
        aw, ah = bbox_size(ab)
        bw, bh = bbox_size(bb)
        area_a, area_b = aw * ah, bw * bh
        small_area, big_area = max(1, min(area_a, area_b)), max(area_a, area_b)
        ia = inter_area(ab, bb)
        contained = ia >= 0.9 * small_area
        if not contained and ia < 0.55 * small_area and min(aw, ah, bw, bh) >= 12:
            return True
        if contained and small_area / max(1, big_area) <= 0.30:
            return is_frame_like(a if area_a >= area_b else b)
        return False

    def clusters(self, nodes, clip_box=None, group_name=""):
        """按智能空间关联分簇，返回簇列表（保持原顺序）。
        与簇内任一图层“必须分开”的不并入该簇（如：发光底图同时压着技能圆框和等级条时，圆框与等级条仍各自独立）。"""
        groups = []
        for n in nodes:
            hit = [
                g for g in groups
                if any(self.should_cluster(n, m, clip_box, group_name) for m in g)
                and not any(self.separate(n, m, clip_box) for m in g)
            ]
            merged = [n]
            for g in hit:
                if any(self.separate(x, y, clip_box) for x in g for y in merged):
                    continue
                merged = g + merged
                groups.remove(g)
            groups.append(merged)
        return groups

    def pair_labels(self, children):
        """图标 + 下方/上方的文字标签 → 组成一个子组（如底部导航每个按钮）。"""
        imgs = [c for c in children if c["type"] == "image" and c.get("visible", True)]
        texts = [c for c in children if c["type"] == "text" and c.get("visible", True)]
        if len(imgs) < 2 or len(texts) < 2:
            return children

        def center(b):
            return ((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0)

        def contains(b, p):
            return b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3]

        icons = [i for i in imgs if sum(contains(i["bbox"], center(t["bbox"])) for t in texts) < 2]
        owner = {}
        for t in texts:
            hits = [i for i in icons if self.overlaps(i["bbox"], t["bbox"], 12)]
            if hits:
                tc = center(t["bbox"])
                best = min(
                    hits,
                    key=lambda i: (center(i["bbox"])[0] - tc[0]) ** 2 + (center(i["bbox"])[1] - tc[1]) ** 2,
                )
                if id(best) not in owner:
                    owner[id(best)] = [t]
        if len(owner) < 2:
            return children
        used = {id(t) for ts in owner.values() for t in ts}
        out = []
        for c in children:
            if id(c) in used:
                continue
            ts = owner.get(id(c))
            if ts:
                label = ts[0]["name"]
                out.append({
                    "type": "group",
                    "name": label,
                    "src": c.get("src"),
                    "visible": True,
                    "opacity": 1.0,
                    "button": False,
                    "artboard": c.get("artboard"),
                    "children": [dict(c, name=label + "_Icon")] + ts,
                })
            else:
                out.append(c)
        return out

    # ---------- 九宫格 / 纯色 / 角色 / 锚点 ----------
    def parse_nine_slice_tag(self, tags, ov):
        if "no9s" in tags or ov.get("nineSlice") is False:
            return None, "off"
        v = tags.get("9s")
        if v is None:
            return None, None
        src = ov.get("source") or ("manual" if ov else "tag")
        if v == "" or v.lower() == "auto":
            return "auto", src
        parts = [int(round(float(p))) for p in v.replace(" ", "").split(",") if p]
        if len(parts) == 1:
            parts *= 4
        if len(parts) >= 4:
            return parts[:4], src
        return "auto", src

    def infer_role(self, name, src_nodes, tags, bbox, artboard_ctx, is_btn=False, export_mode="image"):
        if tags.get("role"):
            return tags["role"]
        w, h = bbox_size(bbox)
        ab_w, ab_h = artboard_ctx["canvas"]
        full_cover = w >= ab_w * 0.90 and h >= ab_h * 0.90
        if export_mode == "solid":
            return "ModalMask" if (full_cover or MODAL_MASK_RE.search(name or "")) else "SolidColor"
        if CLOSE_RE.search(name or "") and max(w, h) <= 120:
            return "CloseBtn"
        if is_btn:
            return "Button"
        if full_cover:
            return "ModalMask" if MODAL_MASK_RE.search(name or "") else "Bg"
        if PROGRESS_RE.search(name or ""):
            return "ProgressBar"
        # 细长圆角矩形判定为进度条/装饰条
        if len(src_nodes) == 1 and src_nodes[0].get("shape", {}).get("type") in ("RoundedRectangle", "Rectangle"):
            if h <= 36 and w >= h * 3.0 and w >= 80:
                return "Bar"
        if NINE_SLICE_NAME_RE.search(name or "") and not EXCLUDE_NINE_SLICE_RE.search(name or ""):
            if w >= 280 and h >= 280:
                return "Panel"
            if w >= 80 and h >= 36:
                return "Frame"
        if len(src_nodes) == 1 and src_nodes[0].get("kind") == "smartobject":
            return "Icon" if max(w, h) <= 180 else "Artwork"
        if max(w, h) <= 130 and 0.65 <= (w / max(1.0, h)) <= 1.55:
            return "Icon"
        return "Image"

    def infer_nine_slice(self, name, src_nodes, tags, ov, bbox, artboard_ctx, role, export_mode):
        explicit, explicit_src = self.parse_nine_slice_tag(tags, ov)
        if explicit_src == "off":
            # AI 建议关掉九宫格、但角色是底板/按钮底图/选中框这类可拉伸控件时，按规范交给导出时的像素检测决定；
            # 人工（manual / 图层名 @no9s）关闭的保持关闭
            if ov.get("source") == "ai" and role in STRETCH_ROLES and role != "Button" and "no9s" not in split_tags(name)[1]:
                return "auto", "spec", None
            return None, "off", None
        if explicit is not None:
            return explicit, explicit_src, None

        if export_mode == "solid" or not self.rules.get("autoNineSlice", True):
            return None, None, None

        w, h = bbox_size(bbox)
        ab_w, ab_h = artboard_ctx["canvas"]
        ns_cfg = self.rules.get("nineSlice") or {}
        min_size = int(ns_cfg.get("minSize", 44))
        if max(w, h) < min_size or min(w, h) < 12:
            return None, None, None
        # 全屏背景图不自动开九宫格
        if w >= ab_w * 0.92 and h >= ab_h * 0.92:
            return None, None, None

        # 单一矢量形状判断
        shape = src_nodes[0].get("shape") if len(src_nodes) == 1 else None
        if shape and shape.get("type") == "Ellipse":
            return None, None, None

        # 提取矢量圆角提示（方便用户在检查器里参考边距）
        hint = None
        if shape and shape.get("radii"):
            r = shape["radii"]
            tl = int(math.ceil(r.get("topLeft", 0)))
            tr = int(math.ceil(r.get("topRight", 0)))
            bl = int(math.ceil(r.get("bottomLeft", 0)))
            br = int(math.ceil(r.get("bottomRight", 0)))
            pad = 4
            lh = min(max(tl, bl) + pad, max(1, w // 2 - 2))
            rh = min(max(tr, br) + pad, max(1, w // 2 - 2))
            th = min(max(tl, tr) + pad, max(1, h // 2 - 2))
            bh = min(max(bl, br) + pad, max(1, h // 2 - 2))
            if h < min_size:
                th = bh = 0
            if w < min_size:
                lh = rh = 0
            if any(x > 0 for x in (lh, th, rh, bh)):
                hint = [lh, th, rh, bh]

        excluded = bool(EXCLUDE_NINE_SLICE_RE.search(name or "")) and role not in ("Button", "ButtonBg", "Panel", "Dialog", "Frame", "ProgressBg", "ProgressFill", "Bar")
        if excluded:
            return None, None, hint

        positive = (
            role in ("Button", "ButtonBg", "Panel", "Dialog", "Frame", "ProgressBg", "ProgressFill", "Tab", "Input", "Banner", "Bar")
            or (shape and shape.get("type") in ("RoundedRectangle", "Rectangle") and (w >= 64 or h >= 64))
            or (NINE_SLICE_NAME_RE.search(name or "") and (w >= 64 or h >= 64))
        )
        if positive:
            return "auto", "auto", hint
        return None, None, hint

    def infer_anchor(self, bbox, artboard_ctx, parent_bbox=None, depth=0, explicit_anchor=None, role=None):
        if explicit_anchor:
            return anchor_spec(explicit_anchor)
        ab_x0, ab_y0, ab_x1, ab_y1 = artboard_ctx["bbox"]
        ab_w, ab_h = max(1, ab_x1 - ab_x0), max(1, ab_y1 - ab_y0)
        w, h = bbox_size(bbox)
        lx, ly = bbox[0] - ab_x0, bbox[1] - ab_y0

        # 全屏底图 / 遮罩 → 全屏拉伸
        if role in ("Bg", "ModalMask") and w >= ab_w * 0.90 and h >= ab_h * 0.90:
            return anchor_spec("stretch")
        if parent_bbox:
            pw, ph = bbox_size(parent_bbox)
            if pw > 0 and ph > 0 and w >= pw * 0.94 and h >= ph * 0.94 and depth >= 1:
                return anchor_spec("stretch")

        # 顶层区块（直接位于画板内）根据屏幕区域推导响应式锚点
        if depth <= 1 and w > 0 and h > 0:
            cx = lx + w * 0.5
            cy = ly + h * 0.5
            if w >= ab_w * 0.85:
                if cy < ab_h * 0.22 or ly <= ab_h * 0.06:
                    return anchor_spec("top-stretch")
                if cy > ab_h * 0.78 or (ly + h) >= ab_h * 0.94:
                    return anchor_spec("bottom-stretch")
                return anchor_spec("center")

            v = "top" if cy < ab_h * 0.22 else ("bottom" if cy > ab_h * 0.78 else "middle")
            hz = "left" if cx < ab_w * 0.28 else ("right" if cx > ab_w * 0.72 else "center")
            if v == "middle" and hz == "center":
                return anchor_spec("center")
            return anchor_spec(f"{v}-{hz}")

        return anchor_spec("center")

    def atlas_group_for(self, bbox, artboard_ctx, export_mode, nine_slice):
        if export_mode == "solid":
            return "solid"
        scale = artboard_ctx["scale"] if self.rules.get("exportScaleMode", "reference") == "reference" else 1.0
        w, h = bbox_size(bbox)
        sw, sh = int(round(w * scale)), int(round(h * scale))
        big_limit = int(self.rules.get("bigTextureSize", 1024))
        atlas_limit = int(self.rules.get("maxAtlasSize", 512))
        # 开启九宫格的面板切完会大幅缩小，仍归入 atlas
        if nine_slice:
            return "atlas"
        if max(sw, sh) > big_limit:
            return "big"
        if max(sw, sh) > atlas_limit:
            return "large"
        return "atlas"

    def image(self, name, src_nodes, tags, ov, artboard_ctx, visible=True, opacity=1.0, is_btn=False, role_hint=None):
        clip_box = artboard_ctx["bbox"]
        raw_bbox = self.union_bbox(src_nodes, None)
        bbox = self.union_bbox(src_nodes, clip_box)
        clipped = (
            raw_bbox[2] > raw_bbox[0]
            and (
                (clip_box[0] - raw_bbox[0]) > 20
                or (clip_box[1] - raw_bbox[1]) > 20
                or (raw_bbox[2] - clip_box[2]) > 20
                or (raw_bbox[3] - clip_box[3]) > 20
            )
        )

        # 纯色优化：solidcolorfill 或显式 @solid
        solid_color = None
        if len(src_nodes) == 1:
            s0 = src_nodes[0]
            can_auto_solid = (
                self.rules.get("solidColorOpt", True)
                and s0.get("kind") == "solidcolorfill"
                and s0.get("solidColor")
                and not s0.get("clips")
                and not s0.get("fx")
                and "img" not in tags
                and "merge" not in tags
            )
            if "solid" in tags or can_auto_solid:
                solid_color = ov.get("solidColor") or s0.get("solidColor")

        export_mode = "solid" if solid_color else "image"
        role = role_hint or self.infer_role(name, src_nodes, tags, bbox, artboard_ctx, is_btn=is_btn, export_mode=export_mode)
        nine_slice, ns_src, ns_hint = self.infer_nine_slice(name, src_nodes, tags, ov, bbox, artboard_ctx, role, export_mode)

        ids = []
        extra = []
        so_hide = []
        fill_zero = []
        if export_mode != "solid":
            for s in src_nodes:
                lids = self.layer_ids(s)
                art = self.clip_art_of(s)
                if art:
                    # 剪贴进底框的位图（技能图标/头像）是运行时动态内容：底框单独切，内容留占位
                    lids = [i for i in lids if i not in {c["id"] for c in art}]
                    for c in art:
                        extra.append(self.slot_node(
                            "{}_Icon".format(name), clip_bbox(c["bbox"], s.get("bbox")), artboard_ctx,
                            kind="icon", src=c["id"], reason="剪贴蒙版内的位图内容（运行时赋图）",
                        ))
                seg = self.bar_segments_of(s, art) if len(src_nodes) == 1 else None
                if seg:
                    # 分段底条（左侧高亮段 + 底槽）：底槽与高亮段分开切，各自九宫拉伸
                    seg_ids = {c["id"] for c in seg}
                    lids = [i for i in lids if i not in seg_ids]
                    seg_node = self.image(
                        "{}_Segment".format(name), [dict(s, clips=[c["id"] for c in seg], clipInfo=seg, name=s["name"] + " seg", _noSeg=True)],
                        {}, {"file": "bar_seg_{}".format(s["id"])}, artboard_ctx, True, 1.0, role_hint="BarSegment",
                    )
                    seg_node["fillZero"] = [s["id"]]
                    seg_node["bbox"] = clip_bbox(self.union_bbox([{"bbox": c["bbox"]} for c in seg]), s.get("bbox"))
                    seg_node["src"] = seg[0]["id"]
                    extra.append(seg_node)
                ids += lids
                so_hide += self.so_text_hosts(s, tags)
        if so_hide:
            for host in so_hide:
                fill_texts = [t for t in host.get("soTexts") or []]
                for t in fill_texts:
                    extra.append(self.so_text_node(t, host, artboard_ctx))

        preferred_file = ov.get("file") if ov else None
        file_stem = "" if export_mode == "solid" else self.unique_stem(
            src_nodes[0]["name"] if len(src_nodes) == 1 and not (ov and ov.get("name")) else name,
            src_nodes[0]["id"],
            preferred_file=preferred_file,
            role=role,
            artboard_ctx=artboard_ctx,
        )

        ab_x0, ab_y0 = artboard_ctx["bbox"][0], artboard_ctx["bbox"][1]
        w, h = bbox_size(bbox)
        scale = artboard_ctx["scale"]
        node = {
            "type": "image",
            "name": name,
            "layers": ids,
            "file": file_stem,
            "bbox": bbox,
            "localRect": [bbox[0] - ab_x0, bbox[1] - ab_y0, w, h],
            "gameSize": [max(1, int(round(w * scale))), max(1, int(round(h * scale)))],
            "visible": visible,
            "opacity": 1.0,  # 图层自身透明度已烘焙进 PNG（或 solidColor alpha），Unity 不重复乘
            "nineSlice": nine_slice,
            "role": role,
            "artboard": artboard_ctx["id"],
            "clip": list(clip_box),
            "exportMode": export_mode,
            "atlasGroup": self.atlas_group_for(bbox, artboard_ctx, export_mode, nine_slice),
        }
        if ns_src:
            node["nineSliceSource"] = ns_src
        if ns_hint:
            node["nineSliceHint"] = ns_hint
        if solid_color:
            node["solidColor"] = solid_color
        if clipped:
            node["clipped"] = True
        if ov.get("reason"):
            node["aiReason"] = ov["reason"]
        if ov.get("source"):
            node["overrideSource"] = ov["source"]
        if ov.get("sizeGroup"):
            # 规范：同一套按钮/页签图标切成同一尺寸，方便开发对齐（导出时居中补透明到组内最大尺寸）
            node["sizeGroup"] = str(ov["sizeGroup"])
        if tags.get("anchor"):
            node["anchor"] = anchor_spec(tags["anchor"])
        if so_hide:
            node["soHide"] = [h["id"] for h in so_hide]
        if "nomirror" in tags:
            node["mirrorHint"] = "off"
        if extra:
            node["_extra"] = extra
        return node

    # ---------- 动态内容占位 / 分段条 / 智能对象文字 ----------
    def clip_art_of(self, n):
        """底框（矢量形状）上剪贴的位图内容，且覆盖底框大部分面积 → 判定为动态内容。"""
        if not self.dyn_clip_art or n.get("kind") not in VECTOR_KINDS:
            return []
        base = n.get("bbox") or [0, 0, 0, 0]
        ba = max(1, box_area(base))
        out = []
        for c in n.get("clipInfo") or []:
            if c.get("kind") not in RASTER_KINDS:
                continue
            cov = self.overrides.get(str(c["id"]))
            if isinstance(cov, dict) and str(cov.get("exportMode") or "").lower() in ("img", "merge"):
                continue  # 人工/AI 指定“改回导出图片”
            if inter_area(c["bbox"], base) >= 0.55 * ba:
                out.append(c)
        return out

    def bar_segments_of(self, n, art):
        """横向长条底板上剪贴的局部色块（矢量/位图装饰，宽度明显小于底板）→ 分段条。"""
        if n.get("_noSeg") or n.get("kind") not in VECTOR_KINDS or n.get("fx"):
            return None
        sh = (n.get("shape") or {}).get("type")
        if sh not in ("RoundedRectangle", "Rectangle"):
            return None
        w, h = bbox_size(n.get("bbox"))
        if not (h <= 72 and w >= h * 3):
            return None
        art_ids = {c["id"] for c in art or []}
        segs = [c for c in n.get("clipInfo") or [] if c["id"] not in art_ids]
        if not segs:
            return None
        sw = bbox_size(self.union_bbox([{"bbox": c["bbox"]} for c in segs]))[0]
        if sw >= w * 0.8:
            return None
        return segs

    def so_text_hosts(self, n, tags):
        """需要“进入智能对象隐藏文字”的智能对象（可本地化文字转 TMP）。"""
        hosts = []

        def visit(x):
            if x.get("kind") == "smartobject":
                texts = x.get("soTexts") or []
                if texts and x.get("soEmbedded"):
                    plain = all(not ({f.get("type") for f in t.get("fx") or []} - SO_TEXT_FX_OK) for t in texts)
                    if ("hidetext" in tags) or (self.textless and plain and "keeptext" not in tags):
                        hosts.append(x)
            for c in x.get("children", []) or []:
                visit(c)

        if "keeptext" not in tags:
            visit(n)
        return hosts

    def so_text_node(self, t, host, artboard_ctx):
        clip_box = artboard_ctx["bbox"]
        b = clip_bbox(t["bbox"], clip_box)
        txt = dict(t.get("text") or {})
        for f in t.get("fx") or []:
            if f.get("type") == "ColorOverlay" and f.get("color"):
                op = float(f.get("opacity", 100.0))
                a = int(round((op if op <= 1.0 else op / 100.0) * 255))
                txt["color"] = f["color"][:7].upper() + "{:02X}".format(a)
            elif f.get("type") == "Stroke":
                txt["outline"] = {"color": f.get("color", "#000000"), "size": f.get("size", 1)}
        ab_x0, ab_y0 = clip_box[0], clip_box[1]
        w, h = bbox_size(b)
        scale = artboard_ctx["scale"]
        return {
            "type": "text",
            "name": safe_node_name(txt.get("content", "")[:16], "Text_{}".format(host["id"])),
            "src": host["id"],
            "visible": True,
            "opacity": 1.0,
            "artboard": artboard_ctx["id"],
            "bbox": b,
            "localRect": [b[0] - ab_x0, b[1] - ab_y0, w, h],
            "gameSize": [max(1, int(round(w * scale))), max(1, int(round(h * scale)))],
            "text": txt,
            "role": "Text",
            "fromSmartObject": True,
        }

    def slot_node(self, name, bbox, artboard_ctx, kind="icon", src=None, reason=""):
        ab_x0, ab_y0 = artboard_ctx["bbox"][0], artboard_ctx["bbox"][1]
        b = clip_bbox(bbox, artboard_ctx["bbox"])
        w, h = bbox_size(b)
        scale = artboard_ctx["scale"]
        role = {"icon": "IconSlot", "avatar": "AvatarSlot", "portrait": "PortraitSlot"}.get(kind, "ContentSlot")
        node = {
            "type": "image",
            "name": safe_node_name(name, "Slot_{}".format(src)),
            "src": src,
            "layers": [],
            "file": "",
            "bbox": b,
            "localRect": [b[0] - ab_x0, b[1] - ab_y0, w, h],
            "gameSize": [max(1, int(round(w * scale))), max(1, int(round(h * scale)))],
            "visible": True,
            "opacity": 1.0,
            "nineSlice": None,
            "role": role,
            "artboard": artboard_ctx["id"],
            "exportMode": "slot",
            "slot": True,
            "slotKind": kind,
            "atlasGroup": "slot",
        }
        if reason:
            node["slotReason"] = reason
        self.issues.append({
            "severity": "info",
            "code": "DYNAMIC_SLOT",
            "src": src,
            "artboard": artboard_ctx["id"],
            "name": node["name"],
            "message": "'{}' 判定为动态内容占位（{}），不导出贴图，Unity 生成空 Image 由程序赋图".format(node["name"], reason or kind),
            "quickFix": {"action": "img", "label": "改回导出图片"},
        })
        return node

    def wrap_extra(self, node, common=None):
        """把 image() 产生的附加节点（占位 / 分段 / 文字）与主图打包成一个组。"""
        extra = node.pop("_extra", None)
        if not extra:
            return node
        base = dict(node)
        base["name"] = node["name"] + ("_Bg" if not node["name"].endswith("_Bg") else "")
        grp = dict(common or {})
        grp.update(
            type="group",
            name=node["name"],
            src=node.get("src"),
            visible=node.get("visible", True),
            opacity=1.0,
            artboard=node.get("artboard"),
            button=bool(node.get("button")),
            role="Button" if node.get("button") else (node.get("role") if node.get("role") in ("Bar", "ProgressBar") else "Group"),
            children=[base] + [self.wrap_extra(e) if e.get("type") == "image" else e for e in extra],
        )
        if node.get("anchor"):
            grp["anchor"] = node["anchor"]
            base.pop("anchor", None)
        base["button"] = False
        return grp

    def card_content_slot(self, run, clip_box):
        """卡片框内的大块位图（头像/立绘/道具图）判定为动态内容：返回该位图节点或 None。"""
        if not self.dyn_card_art:
            return None
        frames = [x for x in run if x.get("kind") in VECTOR_KINDS and x.get("visible", True)]
        best = None
        for f in frames:
            fb = self.node_bbox(f, clip_box)
            fw, fh = bbox_size(fb)
            if fw < 48 or fh < 48 or fw > self.dyn_max_card or fh > self.dyn_max_card:
                continue
            fa = max(1, fw * fh)
            for r in run:
                if r is f or r.get("kind") not in RASTER_KINDS or r.get("fx") or not r.get("visible", True):
                    continue
                rb = self.node_bbox(r, clip_box)
                ra = box_area(rb)
                if ra < 0.45 * fa or inter_area(rb, fb) < 0.9 * ra:
                    continue
                if not is_generic_name(r.get("name", "")):
                    continue
                if best is None or ra > best[1]:
                    best = (r, ra)
        return best[0] if best else None

    def find_list_repeats(self, kids, clip_box):
        """同尺寸、等间距排成一行/一列的卡片（≥3 个且 ≥64px）→ 列表重复项，只保留模板。返回要跳过的 id 集合。"""
        if not self.list_repeat:
            return set(), None
        cands = []
        texts = [t for t in kids if t.get("kind") == "type" and t.get("visible", True)]
        for k in kids:
            # 用原始范围比较尺寸（超出画板被裁掉的最后一张卡也要认出来）；矢量形状（分页签等固定控件）不算列表项
            if k.get("kind") not in ("smartobject", "group", "pixel"):
                continue
            b = [int(v) for v in (k.get("bbox") or [0, 0, 0, 0])]
            w, h = bbox_size(b)
            if w < 64 or h < 64:
                continue
            # 每一项上都压着自己的文字标签 → 是并列的固定按钮而非数据列表
            if sum(1 for t in texts if inter_area(t.get("bbox") or [0, 0, 0, 0], b) > 0) >= 1 and k.get("kind") != "group":
                continue
            cands.append((k, b, w, h))
        used, skip, template = set(), set(), None
        for i, (k, b, w, h) in enumerate(cands):
            if id(k) in used:
                continue
            same = [(k2, b2) for (k2, b2, w2, h2) in cands if abs(w2 - w) <= 3 and abs(h2 - h) <= 3]
            if len(same) < 3:
                continue
            for axis in (0, 1):
                line = [(k2, b2) for (k2, b2) in same if abs(b2[1 - axis] - b[1 - axis]) <= 4]
                if len(line) < 3:
                    continue
                line.sort(key=lambda kb: kb[1][axis])
                gaps = [line[j + 1][1][axis] - line[j][1][axis] for j in range(len(line) - 1)]
                med = sorted(gaps)[len(gaps) // 2]
                if med <= 0 or max(gaps) - min(gaps) > max(12, med * 0.15):
                    continue
                # 若有展开的组（模板拆层版）压在某个重复项上，就以它为模板，重复项全部跳过
                expanded = None
                for g in kids:
                    if g.get("kind") == "group" and g.get("visible", True) and all(g is not x for x, _ in line):
                        gb = [int(v) for v in (g.get("bbox") or [0, 0, 0, 0])]
                        if any(inter_area(gb, b2) >= 0.6 * box_area(b2) for _, b2 in line):
                            expanded = g
                            break
                if expanded is not None:
                    drop = [x for x, _ in line]
                    template = expanded
                else:
                    visible = [x for x, _ in line if x.get("visible", True)]
                    if not visible:
                        continue
                    template = visible[0]
                    drop = [x for x, _ in line if x is not template]
                for x in drop:
                    skip.add(x["id"])
                for x, _ in line:
                    used.add(id(x))
                break
        return skip, template

    # ---------- 递归构建 ----------
    def build(self, n, artboard_ctx, depth=0):
        base, tags, ov = self.tags_of(n)
        if "skip" in tags:
            return None

        is_artboard = n["kind"] == "artboard"
        if is_artboard:
            ab_bbox = [int(v) for v in n["bbox"]]
            ab_w, ab_h = bbox_size(ab_bbox)
            if ab_w <= 0 or ab_h <= 0:
                return None
            artboard_ctx = {
                "id": n["id"],
                "name": n["name"],
                "bbox": ab_bbox,
                "canvas": [ab_w, ab_h],
                "scale": compute_ui_scale(
                    [ab_w, ab_h],
                    self.rules.get("referenceResolution", [750, 1334]),
                    self.rules.get("matchMode", "width"),
                ),
            }

        clip_box = artboard_ctx["bbox"]
        clipped_bbox = self.node_bbox(n, clip_box)
        if n["kind"] not in CONTAINER_KINDS and (clipped_bbox[2] <= clipped_bbox[0] or clipped_bbox[3] <= clipped_bbox[1]):
            return None

        is_btn = ("nobtn" not in tags) and ("btn" in tags or bool(BUTTON_RE.search(base)))
        # 如果名字本身是纯标签（例如 "@Button"），尝试用子文字命名
        fallback_name = "{}_{}".format(n["kind"], n["id"])
        if not base and n["kind"] in CONTAINER_KINDS:
            txt_kid = next((c for c in n.get("children", []) if c["kind"] == "type" and c.get("visible", True) and (c.get("text") or {}).get("content")), None)
            if txt_kid:
                fallback_name = ("Btn_" if is_btn else "") + safe_node_name(txt_kid["text"]["content"][:16], fallback_name)
            elif is_btn:
                fallback_name = "Btn_{}".format(n["id"])
        name = safe_node_name(base, fallback_name)
        common = {
            "src": n["id"],
            "visible": n["visible"],
            "opacity": n.get("opacity", 1.0),
            "artboard": artboard_ctx["id"],
        }
        if ov.get("reason"):
            common["aiReason"] = ov["reason"]
        if ov.get("source"):
            common["overrideSource"] = ov["source"]
        if tags.get("anchor"):
            common["anchor"] = anchor_spec(tags["anchor"])

        # ---------- 容器：group / artboard ----------
        if n["kind"] in CONTAINER_KINDS:
            kids = [c for c in n.get("children", []) if "skip" not in self.tags_of(c)[1]]
            if not kids:
                return None
            if not is_artboard and "slot" not in tags:
                rep_skip, rep_tpl = self.find_list_repeats(kids, clip_box)
                if rep_skip:
                    kids = [c for c in kids if c["id"] not in rep_skip]
                    self.issues.append({
                        "severity": "info",
                        "code": "LIST_REPEAT",
                        "src": n["id"],
                        "artboard": artboard_ctx["id"],
                        "name": name,
                        "message": "'{}' 里有 {} 个重复列表项，只保留模板 '{}'（Unity 用列表组件按数据复制）".format(
                            name, len(rep_skip), rep_tpl.get("name") if rep_tpl else "-"),
                    })

            if "slot" in tags:
                node = self.slot_node(name, clipped_bbox, artboard_ctx, kind=tags.get("slotkind") or "content", src=n["id"], reason="手动/AI 标记为动态内容")
                node.update(visible=n["visible"])
                return node

            force_group = is_artboard or ("group" in tags)
            whole = dict(src=n["id"], button=is_btn)

            # 整组合并成一张图（显式 @merge/@img，或无文字且全默认名的纯装饰小/中组）
            if not force_group and (
                "merge" in tags
                or "img" in tags
                or (not self.has_text(n) and self.all_generic(n) and not PROGRESS_RE.search(name))
            ):
                node = self.image(name, [n], tags, ov, artboard_ctx, n["visible"], n.get("opacity", 1.0), is_btn=is_btn)
                node.update(whole)
                return self.wrap_extra(node, common)

            # 「底图 + 文字」组合（如按钮：外层 btn → 内层底框 + 文字）
            texts = [c for c in kids if c["kind"] == "type" and c["visible"] and "img" not in self.tags_of(c)[1]]
            others = [c for c in kids if c not in texts]
            visible_others = [c for c in others if c["visible"]]
            single_bg = len(self.clusters(visible_others, clip_box, name)) <= 1
            if not force_group and texts and single_bg and others and all(self.is_plain(c) for c in others):
                bg_tags = dict(tags)
                bg_role = "ButtonBg" if is_btn else None
                # 若底图组内主要是圆角/矩形底板，保留其形状信息用于自动九宫格判定
                bg_shape = None
                if len(visible_others) == 1 and visible_others[0].get("shape"):
                    bg_shape = visible_others[0]["shape"]
                elif len(visible_others) == 1 and visible_others[0]["kind"] == "group":
                    inner = visible_others[0].get("children", [])
                    if len(inner) == 1 and inner[0].get("shape"):
                        bg_shape = inner[0]["shape"]
                bg_src = dict(n, shape=bg_shape) if bg_shape and not n.get("shape") else n
                direct = len(visible_others) == 1 and visible_others[0]["kind"] not in CONTAINER_KINDS
                if direct:
                    # 底图只有一个图层时直接用它（才能识别它身上的剪贴内容 / 分段 / 智能对象文字）
                    bg_src = visible_others[0]
                bg = self.image(name + "_Bg", [bg_src], bg_tags, ov, artboard_ctx, True, 1.0, is_btn=False, role_hint=bg_role)
                if not direct:
                    bg["hide"] = [t["id"] for t in texts]
                bg["src"] = n["id"]
                bg_extra = bg.pop("_extra", None) or []
                children = [bg] + bg_extra + [c for c in (self.build(t, artboard_ctx, depth + 1) for t in texts) if c]
                out = dict(common, type="group", name=name, children=children, button=is_btn)
                out["role"] = tags.get("role") or ("Button" if is_btn else "Group")
                return out

            if n.get("fx") and not is_artboard:
                msg = "组 '{}' 有图层效果但被拆开导出，组效果会丢失；需要保留请加 @merge".format(n["name"])
                self.warnings.append(msg)
                self.issues.append({
                    "severity": "warn",
                    "code": "GROUP_FX_SPLIT",
                    "src": n["id"],
                    "artboard": artboard_ctx["id"],
                    "name": name,
                    "message": msg,
                    "quickFix": {"action": "merge", "label": "整组合图保留效果"},
                })

            children, run = [], []

            def flush():
                if not run:
                    return
                # 卡片框内的头像/立绘等大块位图 → 动态内容占位；按图层上下顺序拆成「框底 / 占位 / 框上装饰」
                content = self.card_content_slot(run, clip_box)
                if content is not None:
                    ci = next(i for i, x in enumerate(run) if x is content)
                    before, after = run[:ci], run[ci + 1:]
                    run.clear()
                    run.extend(before)
                    flush_plain()
                    children.append(self.slot_node(
                        "{}_Content".format(name), self.node_bbox(content, clip_box), artboard_ctx,
                        kind="avatar", src=content["id"], reason="卡片框内的大块位图（头像/立绘）",
                    ))
                    run.extend(after)
                flush_plain()

            def flush_plain():
                if not run:
                    return
                cls = self.clusters(list(run), clip_box, name)
                # 如果连续 2 个单图层簇构成进度条底+填充，自动标角色
                roles_by_idx = {}
                for i in range(len(cls)):
                    if len(cls[i]) != 1:
                        continue
                    bi = self.node_bbox(cls[i][0], clip_box)
                    for j in range(i + 1, len(cls)):
                        if len(cls[j]) != 1:
                            continue
                        bj = self.node_bbox(cls[j][0], clip_box)
                        if self.is_progress_pair(cls[i][0], cls[j][0], bi, bj):
                            wi, hi = bbox_size(bi)
                            wj, hj = bbox_size(bj)
                            if (wi * hi) >= (wj * hj):
                                roles_by_idx[i] = "ProgressBg"
                                roles_by_idx[j] = "ProgressFill"
                            else:
                                roles_by_idx[j] = "ProgressBg"
                                roles_by_idx[i] = "ProgressFill"

                for idx, cl in enumerate(cls):
                    rh = roles_by_idx.get(idx)
                    suffix = rh if rh else "Img{}".format(len(children))
                    img_name = "{}_{}".format(name, suffix)
                    img = self.image(img_name, cl, {}, {}, artboard_ctx, True, 1.0, role_hint=rh)
                    img["src"] = cl[0]["id"]
                    children.append(self.wrap_extra(img))
                run.clear()

            for k in kids:
                if self.is_plain(k) and k["visible"]:
                    # 确保在画板内有可见面积
                    kb = self.node_bbox(k, clip_box)
                    if kb[2] > kb[0] and kb[3] > kb[1]:
                        run.append(k)
                        continue
                flush()
                c = self.build(k, artboard_ctx, depth + 1)
                if c:
                    children.append(c)
            flush()
            if not children:
                return None
            if not is_artboard:
                children = self.pair_labels(children)
            out = dict(common, type="group", name=name, children=children, button=is_btn)
            if is_artboard:
                out["artboardRoot"] = True
                out["bbox"] = list(artboard_ctx["bbox"])
                out["role"] = "Artboard"
            else:
                out["role"] = tags.get("role") or ("Button" if is_btn else ("ProgressBar" if PROGRESS_RE.search(name) else "Group"))
            return out

        # ---------- 文字图层 ----------
        if n["kind"] == "type" and "img" not in tags:
            t = dict(n.get("text") or {})
            fx_types = {f["type"] for f in n.get("fx", [])}
            for f in n.get("fx", []):
                if (
                    f["type"] == "ColorOverlay"
                    and f.get("color")
                    and str(f.get("blend", "normal")).lower() in ("normal", "norm", "blendmode.normal", "")
                ):
                    op_val = float(f.get("opacity", 1.0))
                    a = int(round((op_val if op_val <= 1.0 else op_val / 100.0) * 255))
                    t["color"] = f["color"][:7].upper() + "{:02X}".format(a)
                    fx_types.discard("ColorOverlay")
            bad_fx = fx_types - TEXT_FX_OK
            if t.get("multiColor") and t.get("richText") and not bad_fx and "error" not in t:
                # 规范：可本地化文字不做进切图；多颜色用 TMP 富文本表达
                t["content"] = t.pop("richText")
                t["richText"] = True
                t["multiColor"] = False
            elif t.get("multiColor") and not bad_fx and "error" not in t and self.textless:
                # 拿不到分段颜色时也不烘焙成图：按主色出 TMP 文字，提醒在 Unity 里补富文本颜色
                t["multiColor"] = False
                t.pop("richText", None)
                self.issues.append({
                    "severity": "info",
                    "code": "TEXT_MULTICOLOR",
                    "src": n["id"],
                    "artboard": artboard_ctx["id"],
                    "name": name,
                    "message": "文字 '{}' 有多种颜色，已按主色转 TMP（可本地化文字不做进切图），需要时在 Unity 用 <color> 富文本补色".format(n["name"]),
                })
            if "error" in t or t.get("multiColor") or bad_fx:
                reason = t.get("error") or ("多颜色文字" if t.get("multiColor") else "效果 " + ",".join(sorted(bad_fx)))
                msg = "文字 '{}' 改为图片导出（{}）".format(n["name"], reason)
                self.warnings.append(msg)
                self.issues.append({
                    "severity": "info",
                    "code": "TEXT_BAKED",
                    "src": n["id"],
                    "artboard": artboard_ctx["id"],
                    "name": name,
                    "message": msg,
                })
            else:
                ab_x0, ab_y0 = artboard_ctx["bbox"][0], artboard_ctx["bbox"][1]
                w, h = bbox_size(clipped_bbox)
                scale = artboard_ctx["scale"]
                node = dict(
                    common,
                    type="text",
                    name=name,
                    bbox=clipped_bbox,
                    localRect=[clipped_bbox[0] - ab_x0, clipped_bbox[1] - ab_y0, w, h],
                    gameSize=[max(1, int(round(w * scale))), max(1, int(round(h * scale)))],
                    text=dict(t),
                    role=tags.get("role") or "Text",
                )
                for f in n.get("fx", []):
                    if f["type"] == "Stroke":
                        node["text"]["outline"] = {"color": f.get("color", "#000000"), "size": f.get("size", 1)}
                    elif f["type"] == "DropShadow":
                        self.warnings.append("文字 '{}' 的投影未转换（TMPOutline 只支持描边）".format(n["name"]))
                return node

        # ---------- 单图层图片 / 纯色 ----------
        if "slot" in tags:
            node = self.slot_node(name, clipped_bbox, artboard_ctx, kind=tags.get("slotkind") or "content", src=n["id"], reason="手动/AI 标记为动态内容")
            node.update(visible=n["visible"])
            return node
        node = self.image(name, [n], tags, ov, artboard_ctx, n["visible"], n.get("opacity", 1.0), is_btn=is_btn)
        node.update(src=n["id"], button=is_btn)
        return self.wrap_extra(node, common)


FILE_NAME_RE = re.compile(r"^[a-z][a-z0-9]*(_[a-z0-9]+)*$")


def check_file_names(nodes):
    """命名体检：只用小写字母/数字/下划线，类型前缀开头，长度 8–50。"""
    from common import NAME_MIN_LEN
    out = []

    def walk(ns):
        for nd in ns:
            f = nd.get("file") or ""
            if f and nd.get("type") == "image":
                problems = []
                if not FILE_NAME_RE.match(f):
                    problems.append("只能用小写字母、数字、下划线")
                if not (NAME_MIN_LEN <= len(f) <= NAME_MAX_LEN):
                    problems.append("长度 {} 不在 {}–{}".format(len(f), NAME_MIN_LEN, NAME_MAX_LEN))
                if problems:
                    out.append({
                        "severity": "info", "code": "NAME_STYLE", "src": nd.get("src"), "artboard": nd.get("artboard", 0),
                        "name": f, "message": "文件名 '{}'：{}".format(f, "；".join(problems)),
                    })
            walk(nd.get("children", []))

    walk(nodes)
    return out


def dedupe_names(nodes):
    seen = {}
    for nd in nodes:
        k = nd["name"]
        if k in seen:
            seen[k] += 1
            nd["name"] = "{}_{}".format(k, seen[k])
        else:
            seen[k] = 0
        dedupe_names(nd.get("children", []))


def compute_node_bbox(nd):
    if nd.get("children"):
        boxes = [compute_node_bbox(c) for c in nd["children"]]
        boxes = [b for b in boxes if b and b[2] > b[0] and b[3] > b[1]]
        if nd.get("artboardRoot") and nd.get("bbox"):
            return nd["bbox"]
        if boxes:
            return [
                min(b[0] for b in boxes),
                min(b[1] for b in boxes),
                max(b[2] for b in boxes),
                max(b[3] for b in boxes),
            ]
    return nd.get("bbox") or [0, 0, 0, 0]


def finalize_anchors_and_audit(nodes, artboards_by_id, builder, rules):
    """补齐所有节点的响应式 Unity 锚点，并执行游戏 UI 规范体检。"""
    min_touch = int(rules.get("minTouchSize", 44))
    min_font = int(rules.get("minFontSize", 18))
    max_atlas = int(rules.get("maxAtlasSize", 512))
    big_limit = int(rules.get("bigTextureSize", 1024))

    def empty_stats():
        return {
            "totalNodes": 0,
            "images": 0,
            "texts": 0,
            "buttons": 0,
            "groups": 0,
            "nineSlice": 0,
            "solidColor": 0,
            "slots": 0,
            "bigTextures": 0,
            "largeAtlasWarnings": 0,
            "estimatedAtlasPixels": 0,
            "estimatedSavedPixels": 0,
        }

    stats = empty_stats()
    by_ab = {}

    def ab_bucket(ab_id):
        if ab_id not in by_ab:
            by_ab[ab_id] = empty_stats()
        return by_ab[ab_id]

    def walk(list_nodes, ab_ctx, parent_bbox=None, depth=0):
        for nd in list_nodes:
            cur_ab = artboards_by_id.get(nd.get("artboard"), ab_ctx)
            b = compute_node_bbox(nd)
            ab_x0, ab_y0 = cur_ab["bbox"][0], cur_ab["bbox"][1]
            w, h = bbox_size(b)
            scale = cur_ab["scale"]
            if "localRect" not in nd and w > 0 and h > 0:
                nd["localRect"] = [b[0] - ab_x0, b[1] - ab_y0, w, h]
                nd["gameSize"] = [max(1, int(round(w * scale))), max(1, int(round(h * scale)))]
            if not nd.get("artboardRoot") and "anchor" not in nd:
                nd["anchor"] = builder.infer_anchor(
                    b, cur_ab, parent_bbox=parent_bbox, depth=depth, role=nd.get("role")
                )

            vis = nd.get("visible", True)
            buckets = (stats, ab_bucket(cur_ab["id"]))
            for st in buckets:
                st["totalNodes"] += 1
                if nd.get("button"):
                    st["buttons"] += 1
                if nd["type"] == "image":
                    if nd.get("exportMode") == "slot":
                        st["slots"] = st.get("slots", 0) + 1
                    elif nd.get("exportMode") == "solid":
                        st["solidColor"] += 1
                        if vis:
                            st["estimatedSavedPixels"] += int(round(w * scale)) * int(round(h * scale))
                    else:
                        st["images"] += 1
                        sw = max(1, int(round(w * scale)))
                        sh = max(1, int(round(h * scale)))
                        if nd.get("nineSlice"):
                            st["nineSlice"] += 1
                            # 粗略估算九宫格裁切后约 96x96（若原图更大则统计节省）
                            est_after = min(sw * sh, min(sw, 96) * min(sh, 96))
                            if vis:
                                st["estimatedAtlasPixels"] += est_after
                                st["estimatedSavedPixels"] += max(0, sw * sh - est_after)
                        elif nd.get("atlasGroup") == "big":
                            st["bigTextures"] += 1
                        else:
                            if vis:
                                st["estimatedAtlasPixels"] += sw * sh
                            if nd.get("atlasGroup") == "large":
                                st["largeAtlasWarnings"] += 1
                elif nd["type"] == "text":
                    st["texts"] += 1
                else:
                    st["groups"] += 1

            # --- 规则体检（只对可见节点告警）---
            if vis and not nd.get("artboardRoot"):
                sw, sh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
                if nd.get("button") and (sw < min_touch or sh < min_touch):
                    builder.issues.append({
                        "severity": "warn",
                        "code": "SMALL_HITBOX",
                        "src": nd.get("src"),
                        "artboard": cur_ab["id"],
                        "name": nd["name"],
                        "message": f"按钮 '{nd['name']}' 尺寸 {sw}×{sh} 小于最小点击区 {min_touch}px，建议在 Unity 扩大热区",
                    })
                if nd["type"] == "image" and nd.get("exportMode") not in ("solid", "slot"):
                    ab_w, ab_h = cur_ab["canvas"]
                    is_full_bg = w >= ab_w * 0.92 and h >= ab_h * 0.92
                    if not nd.get("nineSlice") and not is_full_bg and (sw >= 220 and sh >= 120):
                        builder.issues.append({
                            "severity": "warn",
                            "code": "OVERSIZED_NO_9S",
                            "src": nd.get("src"),
                            "artboard": cur_ab["id"],
                            "name": nd["name"],
                            "message": f"图片 '{nd['name']}' ({sw}×{sh}) 较大且未开九宫格，若为底框/面板建议开启九宫格省显存",
                            "quickFix": {"action": "9s", "label": "开启九宫格"},
                        })
                    if nd.get("atlasGroup") == "big":
                        builder.issues.append({
                            "severity": "info",
                            "code": "BIG_TEXTURE",
                            "src": nd.get("src"),
                            "artboard": cur_ab["id"],
                            "name": nd["name"],
                            "message": f"大图 '{nd['name']}' ({sw}×{sh} > {big_limit}px) 将自动归入 BigTextures，不进模块图集",
                        })
                    elif nd.get("atlasGroup") == "large" and not nd.get("nineSlice"):
                        builder.issues.append({
                            "severity": "warn",
                            "code": "LARGE_ATLAS_SPRITE",
                            "src": nd.get("src"),
                            "artboard": cur_ab["id"],
                            "name": nd["name"],
                            "message": f"切图 '{nd['name']}' ({sw}×{sh}) 超过图集单图建议上限 {max_atlas}px，可考虑九宫切图或放入 BigTextures",
                            "quickFix": {"action": "9s", "label": "尝试九宫格"},
                        })
                    if nd.get("clipped"):
                        builder.issues.append({
                            "severity": "info",
                            "code": "CLIPPED_OVERFLOW",
                            "src": nd.get("src"),
                            "artboard": cur_ab["id"],
                            "name": nd["name"],
                            "message": f"图层 '{nd['name']}' 原范围超出画板，已按画板边界自动裁切",
                        })
                elif nd["type"] == "text":
                    fs = round(float((nd.get("text") or {}).get("size") or 0) * scale, 1)
                    if 0 < fs < min_font:
                        builder.issues.append({
                            "severity": "info",
                            "code": "SMALL_FONT",
                            "src": nd.get("src"),
                            "artboard": cur_ab["id"],
                            "name": nd["name"],
                            "message": f"文字 '{nd['name']}' 换算字号 {fs}px 小于建议最小值 {min_font}px",
                        })

            if nd.get("children"):
                next_depth = 0 if nd.get("artboardRoot") else depth + 1
                walk(nd["children"], cur_ab, parent_bbox=b, depth=next_depth)

    default_ab = next(iter(artboards_by_id.values()))
    walk(nodes, default_ab, parent_bbox=default_ab["bbox"], depth=0)

    def enrich_atlas_est(st):
        # 1024x1024 图集按 78% 排版利用率估算
        sheet_cap = int(1024 * 1024 * 0.78)
        st["estimatedAtlasSheets"] = max(1, math.ceil(st["estimatedAtlasPixels"] / sheet_cap)) if st["estimatedAtlasPixels"] > 0 else 0
        # RGBA32 未压缩 / ASTC 6x6 粗估 MB
        st["estimatedVramMB"] = round(st["estimatedAtlasSheets"] * 4.0, 1)

    enrich_atlas_est(stats)
    for st in by_ab.values():
        enrich_atlas_est(st)

    return {"summary": stats, "byArtboard": by_ab, "issues": builder.issues}


def render_md(nodes, depth=0, lines=None):
    lines = [] if lines is None else lines
    for nd in reversed(nodes):  # 和 PS 图层面板一致：上面的图层先列
        flag = []
        if nd.get("artboardRoot"):
            flag.append("画板")
        if nd.get("button"):
            flag.append("Button")
        if not nd.get("visible", True):
            flag.append("隐藏")
        if nd.get("exportMode") == "solid":
            flag.append("纯色免切图({})".format(nd.get("solidColor", "")))
        elif nd.get("nineSlice"):
            ns = nd["nineSlice"]
            flag.append("9宫格" if ns == "auto" else "9宫格({})".format(",".join(map(str, ns))))
        if nd.get("role") and nd["role"] not in ("Group", "Image", "Text", "Artboard"):
            flag.append(nd["role"])
        desc = nd["type"]
        if nd["type"] == "image":
            if nd.get("exportMode") == "slot":
                desc = "slot 动态内容占位({})".format(nd.get("slotKind", ""))
            elif nd.get("exportMode") == "solid":
                desc = "solid {}".format(nd.get("solidColor", ""))
            else:
                desc += " {}.png ← 图层{}".format(nd["file"], nd["layers"])
        elif nd["type"] == "text":
            t = nd["text"]
            desc += ' "{}" {}px {}'.format(t["content"][:16].replace("\n", "↵"), t.get("size"), t.get("color"))
            if t.get("outline"):
                desc += " 描边{}".format(t["outline"]["size"])
        lines.append("{}- {} [{}] {}".format("  " * depth, nd["name"], desc, " ".join(flag)).rstrip())
        render_md(nd.get("children", []), depth + 1, lines)
    return lines


def read_game_rules(workdir):
    """游戏切图规范文档（给前端 LLM 提示词 / Agent 使用）：workdir/game_rules.md > QDM_PSD_UI_RULES > 内置。"""
    from common import TOOL_DIR
    for p in (
        os.path.join(workdir, "game_rules.md"),
        os.environ.get("QDM_PSD_UI_RULES") or "",
        os.path.join(TOOL_DIR, "game_ui_rules.md"),
    ):
        if p and os.path.isfile(p):
            try:
                with open(p, encoding="utf-8") as f:
                    return f.read()
            except OSError:
                continue
    return ""


def build_plan(workdir):
    structure = load_json(os.path.join(workdir, "structure.json"))
    rules = load_rules(workdir)
    ov_path = os.path.join(workdir, "overrides.json")
    overrides = load_json(ov_path) if os.path.exists(ov_path) else {}

    canvas = structure["canvas"]
    ref_res = rules.get("referenceResolution", [750, 1334])
    match_mode = rules.get("matchMode", "width")

    # 兼容旧版 structure.json（没有 artboards 字段时现场检测）
    raw_artboards = structure.get("artboards")
    if raw_artboards is None:
        raw_artboards = []
        for n in structure["tree"]:
            if n.get("kind") == "artboard":
                x0, y0, x1, y1 = n["bbox"]
                if x1 > x0 and y1 > y0:
                    raw_artboards.append({
                        "id": n["id"],
                        "name": n["name"],
                        "bbox": list(n["bbox"]),
                        "canvas": [x1 - x0, y1 - y0],
                        "visible": n.get("visible", True),
                        "preview": "artboard_{}.png".format(n["id"]),
                    })

    artboards = []
    artboards_by_id = {}
    for ab in raw_artboards:
        ab_item = dict(ab)
        ab_item["scale"] = compute_ui_scale(ab_item["canvas"], ref_res, match_mode)
        artboards.append(ab_item)
        artboards_by_id[ab_item["id"]] = ab_item

    root_ctx = {
        "id": 0,
        "name": os.path.splitext(os.path.basename(structure["psd"]))[0],
        "bbox": [0, 0, canvas[0], canvas[1]],
        "canvas": list(canvas),
        "scale": compute_ui_scale(canvas, ref_res, match_mode),
    }
    if not artboards_by_id:
        artboards_by_id[0] = root_ctx

    builder = PlanBuilder(overrides, dict(rules, _psd=structure.get("psd", "")), canvas)
    nodes = [c for c in (builder.build(n, root_ctx, depth=0) for n in structure["tree"]) if c]
    dedupe_names(nodes)
    audit = finalize_anchors_and_audit(nodes, artboards_by_id, builder, rules)
    for layer_id, base, stem, ab in builder.untranslated:
        builder.issues.append({
            "severity": "info",
            "code": "NAME_UNTRANSLATED",
            "src": layer_id,
            "artboard": (ab or {}).get("id", 0),
            "name": base,
            "message": "图层 '{}' 无法转成英文词，文件名暂用 '{}'；请用 psd_ui_override 的 file 写成 <模块>_<属性>_<名称>（如 email_icon_replay）".format(base, stem),
            "quickFix": {"action": "rename", "label": "填写规范文件名"},
        })
    for msg in check_file_names(nodes):
        builder.issues.append(msg)

    plan = {
        "version": 2,
        "psd": structure["psd"],
        "canvas": canvas,
        "artboards": artboards,
        "rules": {
            "referenceResolution": ref_res,
            "matchMode": match_mode,
            "exportScaleMode": rules.get("exportScaleMode", "reference"),
            "align4": bool(rules.get("align4", True)),
            "maxAtlasSize": int(rules.get("maxAtlasSize", 512)),
            "bigTextureSize": int(rules.get("bigTextureSize", 1024)),
            "minTouchSize": int(rules.get("minTouchSize", 44)),
            "minFontSize": int(rules.get("minFontSize", 18)),
            "autoNineSlice": bool(rules.get("autoNineSlice", True)),
            "solidColorOpt": bool(rules.get("solidColorOpt", True)),
            "nineSlice": rules.get("nineSlice", {}),
            "dynamicContent": rules.get("dynamicContent", {}),
            "textlessUi": bool(rules.get("textlessUi", True)),
            "listRepeatTemplate": bool(rules.get("listRepeatTemplate", True)),
        },
        "nodes": nodes,
        "warnings": builder.warnings,
        "unityAudit": audit,
        "gameRules": read_game_rules(workdir),
    }
    save_json(os.path.join(workdir, "plan.json"), plan)

    md = [
        "# 拆分方案 {}".format(os.path.basename(structure["psd"])),
        "画布 {}x{}，画板 {} 个，图片 {} 张，九宫格 {} 张，纯色免切图 {} 个".format(
            canvas[0],
            canvas[1],
            len(artboards),
            audit["summary"]["images"],
            audit["summary"]["nineSlice"],
            audit["summary"]["solidColor"],
        ),
        "",
    ]
    md += render_md(nodes)
    if builder.warnings:
        md += ["", "## 提醒"] + ["- " + w for w in builder.warnings]
    with open(os.path.join(workdir, "plan.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")
    return plan

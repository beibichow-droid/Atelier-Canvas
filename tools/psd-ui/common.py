"""PSD UI 流水线公用工具：图层名标签解析、Unity 游戏规则配置、锚点/命名/颜色转换。"""
import copy
import json
import os
import re
import sys

TOOL_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
WORK_ROOT = os.path.join(TOOL_DIR, "_work")

# 图层名标签：名字@tag@tag=value，例如 "确定按钮@btn"、"底框@9s=20,20,20,20"、"遮罩@solid"
KNOWN_TAGS = {
    "img", "merge", "skip", "btn", "button", "text", "group",
    "9s", "nineslice", "no9s", "solid", "role", "anchor", "big", "atlas",
}
TAG_ALIASES = {
    "button": "btn",
    "nineslice": "9s",
    "9slice": "9s",
    "sliced": "9s",
}

# PS 默认生成的无意义图层名（图层 12 / 矩形 2 拷贝 3 / Layer 5 copy ...）
GENERIC_RE = re.compile(
    r"^(图层|矩形|圆角矩形|椭圆|多边形|直线|形状|组|编组|矢量智能对象|颜色填充|"
    r"Layer|Rectangle|Rounded Rectangle|Ellipse|Polygon|Line|Shape|Group|Color Fill)"
    r"\s*\d*(\s*(拷贝|副本|copy)\s*\d*)*$",
    re.IGNORECASE,
)
INVALID_CHARS_RE = re.compile(r'[\\/:*?"<>|\s]+')
BUTTON_RE = re.compile(r"(^|[^a-z])(btn|button)([^a-z]|$)|按钮", re.IGNORECASE)
CLOSE_RE = re.compile(r"(close|guanbi|关闭|退出|返回|back|叉)", re.IGNORECASE)
MODAL_MASK_RE = re.compile(r"(blackshade|shade|scrim|dim|遮罩|黑底|暗底|蒙层|蒙版|半透黑)", re.IGNORECASE)
NINE_SLICE_NAME_RE = re.compile(
    r"(底框|底板|边框|弹框|弹窗|面板|背景框|气泡|按钮|进度条|血条|经验条|输入框|标签|条|框|"
    r"btn|button|panel|frame|dialog|popup|box|bar|input|banner|tab|card|title_?bg|bg_?box)",
    re.IGNORECASE,
)
EXCLUDE_NINE_SLICE_RE = re.compile(
    r"(icon|图标|头像|avatar|角色|立绘|hero|pet|技能|skill|特效|fx|glow|light|shadow|"
    r"close|关闭|arrow|箭头|star|星|大招|logo|徽章|badge|碎片|道具|item)",
    re.IGNORECASE,
)
PROGRESS_RE = re.compile(r"(进度条|血条|经验条|progress|slider|hpbar|bar|exp)", re.IGNORECASE)

DEFAULT_RULES = {
    "referenceResolution": [750, 1334],
    "matchMode": "width",          # width | height | fit
    "exportScaleMode": "reference",  # reference | raw
    "align4": True,                # 4px 倍数对齐（Unity ASTC/ETC2/DXT 压缩友好）
    "maxAtlasSize": 512,           # 进模块图集的单图最大边建议值
    "bigTextureSize": 1024,        # 超过该值强制放 BigTextures（不进图集）
    "minTouchSize": 44,            # 按钮最小点击热区（游戏参考分辨率像素）
    "minFontSize": 18,             # 最小可读字号
    "autoNineSlice": True,         # 自动标记九宫格候选
    "solidColorOpt": True,         # 纯色遮罩层自动转为零贴图纯色 Image
    "nineSlice": {
        "minSize": 44,
        "minSaving": 0.25,
        "tolerance": 4,
        "keepCenter": 4,
        "shrinkManual": True,
        "exportDetect": True,     # 导出时对未标记的底框/选中框/按钮底图再做一次像素级九宫格检测
    },
    # 规范：大图左右/上下对称的花纹只出一半，程序镜像拼接（Unity 需镜像组件或两张 Image 一张 scale=-1）
    "mirrorHalf": {"enabled": True, "minSize": 128, "tolerance": 8},
    # 规范：不透明大图背景用 JPG 减小包体（Unity 导入后仍会按平台重新压缩）
    "opaqueFormat": "jpg",        # jpg | png
    "opaqueMinSize": 512,
    "jpgQuality": 92,
    # 规范：同一套功能的图标统一尺寸输出（居中补透明）
    "iconSetUnify": {"enabled": True, "maxRatio": 1.35},
    # 规范：动态内容（技能图标/头像/立绘）不烘焙进底框，只留占位节点
    "dynamicContent": {"clipArt": True, "cardArt": True, "maxCardSize": 256},
    # 规范：可本地化文字不做进切图（含智能对象里的按钮文字，导出时自动隐藏并生成 TMP）
    "textlessUi": True,
    # 规范：列表里重复的卡片只保留第 1 个模板
    "listRepeatTemplate": True,
}

# 规范命名：无意义图层名按角色给前缀（icon_4029 而不是 img_4029）
ROLE_PREFIX = {
    "Icon": "icon", "Button": "btn", "ButtonBg": "btn", "CloseBtn": "btn_close",
    "Panel": "panel", "Dialog": "panel", "Frame": "frame", "SelectFrame": "frame",
    "Bg": "bg", "Background": "bg", "ModalMask": "mask",
    "Bar": "bar", "ProgressBar": "bar", "ProgressBg": "bar_bg", "ProgressFill": "bar_fill",
    "Tab": "tab", "Input": "input", "Banner": "banner", "Artwork": "art",
}
# ---------- 切图文件命名规范 ----------
# 文件名 = <模块>_<属性>_<名称>[_01]；按钮 = btn_<属性>；公共资源 = common_<属性>_<名称>
# 只用小写字母/数字/下划线；同类多张用 _01、_02 后缀；长度 8–50。
TYPE_PREFIXES = (
    "btn", "bg", "panel", "frame", "icon", "bar", "tab", "mask", "img", "art",
    "line", "title", "input", "banner", "slot", "reddot", "tips", "fx",
)
# 统一取词（禁止同义混用）：左边出现时一律替换成右边
WORD_ALIASES = {
    "button": "btn", "buttons": "btn", "background": "bg", "back_ground": "bg",
    "ok": "confirm", "sure": "confirm", "picture": "img", "image": "img", "pic": "img",
    "progress": "bar", "redpoint": "reddot", "general": "common", "public": "common", "red_dot": "reddot", "mail": "email",
}
# 常用中文图层名 → 英文词（最长匹配；可在 rules.json 的 naming.glossary 里补充/覆盖）
NAME_GLOSSARY = {
    "邮件": "email", "战报": "report", "返回": "back", "关闭": "close", "删除": "delete",
    "一键删除": "delete_all", "一键读取": "read_all", "一键领取": "claim_all", "领取": "claim",
    "读取": "read", "已读": "read", "未读": "unread", "确定": "confirm", "确认": "confirm",
    "取消": "cancel", "升级": "upgrade", "兑换": "exchange", "购买": "buy", "分享": "share",
    "设置": "setting", "帮助": "help", "详情": "details", "规则": "rule", "奖励": "reward",
    "红点": "reddot", "顶部": "top", "底部": "bottom", "标题": "title", "背景": "bg",
    "底框": "frame", "边框": "frame", "框": "frame", "底板": "panel", "面板": "panel", "弹窗": "panel",
    "按钮": "btn", "图标": "icon", "头像": "avatar", "进度条": "bar", "分割线": "line", "线": "line",
    "页签": "tab", "遮罩": "mask", "选中": "selected", "金币": "gold", "钻石": "diamond",
    "货币": "currency", "道具": "item", "星": "star", "列表": "list", "卡片": "card", "信封": "envelope",
    "小程序": "miniapp", "胶囊": "capsule", "对勾": "tick", "勾": "tick", "高亮": "light",
}
NAME_MIN_LEN, NAME_MAX_LEN = 8, 50


def ascii_words(text):
    """把名字转成小写下划线词串；含无法翻译的中文时返回空串。glossary 做最长匹配翻译。"""
    return _ascii_words(text, NAME_GLOSSARY)


def _ascii_words(text, glossary):
    base = split_tags(text or "")[0]
    base = re.sub(r"【[^】]*】|\[[^\]]*\]|\([^)]*\)|（[^）]*）", "", base)  # 去掉【手动改不透明度】这类备注
    base = re.sub(r"\s*(拷贝|副本|copy)\s*\d*", "", base, flags=re.IGNORECASE)
    keys = sorted(glossary, key=len, reverse=True)
    out, i = [], 0
    while i < len(base):
        ch = base[i]
        if re.match(r"[A-Za-z0-9]", ch):
            j = i
            while j < len(base) and re.match(r"[A-Za-z0-9]", base[j]):
                j += 1
            word = base[i:j]
            # camelCase → camel_case
            out.extend(w.lower() for w in re.findall(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+", word))
            i = j
            continue
        hit = next((k for k in keys if base.startswith(k, i)), None)
        if hit:
            out.extend(glossary[hit].split("_"))
            i += len(hit)
            continue
        if re.match(r"[一-鿿]", ch):
            return ""
        i += 1  # 空格、连字符、标点 → 分隔
    words = []
    joined = "_".join(w for w in out if w)
    for alias, rep in sorted(WORD_ALIASES.items(), key=lambda kv: -len(kv[0])):
        joined = re.sub(r"(^|_){}(?=_|$)".format(re.escape(alias)), r"\g<1>" + rep, joined)
    for w in joined.split("_"):
        if w and (not words or words[-1] != w):
            words.append(w)
    return "_".join(words)


def normalize_file_stem(text):
    """显式指定的文件名也要满足：小写、下划线分隔、无连字符/空格/中文。"""
    s = re.sub(r"[^A-Za-z0-9]+", "_", str(text or "")).strip("_").lower()
    return re.sub(r"_+", "_", s)


def naming_module(rules, psd_path=""):
    """模块名：rules.naming.module > PSD 文件名（可翻译时）> ui。"""
    naming = (rules or {}).get("naming") or {}
    mod = normalize_file_stem(naming.get("module") or "")
    if not mod and psd_path:
        gl = dict(NAME_GLOSSARY, **(naming.get("glossary") or {}))
        mod = _ascii_words(os.path.splitext(os.path.basename(psd_path))[0], gl)
    return mod or "ui"


# 可拉伸角色：允许导出时像素检测九宫格
STRETCH_ROLES = {
    "Button", "ButtonBg", "Panel", "Dialog", "Frame", "SelectFrame", "ProgressBg",
    "ProgressFill", "Tab", "Input", "Banner", "Bar",
}
NO_SLICE_ROLES = {"Icon", "Artwork", "Bg", "Background", "ModalMask", "CloseBtn", "Text"}

# Unity UGUI 锚点预设（y 向上：0=底，1=顶）
UNITY_ANCHORS = {
    "stretch":       {"preset": "stretch",       "minX": 0.0, "minY": 0.0, "maxX": 1.0, "maxY": 1.0, "pivotX": 0.5, "pivotY": 0.5},
    "top-stretch":   {"preset": "top-stretch",   "minX": 0.0, "minY": 1.0, "maxX": 1.0, "maxY": 1.0, "pivotX": 0.5, "pivotY": 1.0},
    "bottom-stretch":{"preset": "bottom-stretch","minX": 0.0, "minY": 0.0, "maxX": 1.0, "maxY": 0.0, "pivotX": 0.5, "pivotY": 0.0},
    "left-stretch":  {"preset": "left-stretch",  "minX": 0.0, "minY": 0.0, "maxX": 0.0, "maxY": 1.0, "pivotX": 0.0, "pivotY": 0.5},
    "right-stretch": {"preset": "right-stretch", "minX": 1.0, "minY": 0.0, "maxX": 1.0, "maxY": 1.0, "pivotX": 1.0, "pivotY": 0.5},
    "top-left":      {"preset": "top-left",      "minX": 0.0, "minY": 1.0, "maxX": 0.0, "maxY": 1.0, "pivotX": 0.5, "pivotY": 0.5},
    "top-center":    {"preset": "top-center",    "minX": 0.5, "minY": 1.0, "maxX": 0.5, "maxY": 1.0, "pivotX": 0.5, "pivotY": 0.5},
    "top-right":     {"preset": "top-right",     "minX": 1.0, "minY": 1.0, "maxX": 1.0, "maxY": 1.0, "pivotX": 0.5, "pivotY": 0.5},
    "middle-left":   {"preset": "middle-left",   "minX": 0.0, "minY": 0.5, "maxX": 0.0, "maxY": 0.5, "pivotX": 0.5, "pivotY": 0.5},
    "center":        {"preset": "center",        "minX": 0.5, "minY": 0.5, "maxX": 0.5, "maxY": 0.5, "pivotX": 0.5, "pivotY": 0.5},
    "middle-right":  {"preset": "middle-right",  "minX": 1.0, "minY": 0.5, "maxX": 1.0, "maxY": 0.5, "pivotX": 0.5, "pivotY": 0.5},
    "bottom-left":   {"preset": "bottom-left",   "minX": 0.0, "minY": 0.0, "maxX": 0.0, "maxY": 0.0, "pivotX": 0.5, "pivotY": 0.5},
    "bottom-center": {"preset": "bottom-center", "minX": 0.5, "minY": 0.0, "maxX": 0.5, "maxY": 0.0, "pivotX": 0.5, "pivotY": 0.5},
    "bottom-right":  {"preset": "bottom-right",  "minX": 1.0, "minY": 0.0, "maxX": 1.0, "maxY": 0.0, "pivotX": 0.5, "pivotY": 0.5},
}


def anchor_spec(preset):
    """按预设名返回 Unity Anchor 描述字典，未知预设回退 center。"""
    key = (preset or "center").strip().lower().replace("_", "-")
    return dict(UNITY_ANCHORS.get(key, UNITY_ANCHORS["center"]))


def deep_merge(base, extra):
    out = copy.deepcopy(base)
    if not isinstance(extra, dict):
        return out
    for k, v in extra.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        elif v is not None:
            out[k] = copy.deepcopy(v)
    return out


def load_rules(workdir=None):
    """合并默认规则 → config.json → workdir/rules.json。"""
    cfg_path = os.path.join(TOOL_DIR, "config.json")
    cfg = load_json(cfg_path) if os.path.exists(cfg_path) else {}
    rules = deep_merge(DEFAULT_RULES, cfg)
    if workdir:
        rp = os.path.join(workdir, "rules.json")
        if os.path.exists(rp):
            try:
                rules = deep_merge(rules, load_json(rp))
            except Exception:
                pass
    return rules


def compute_ui_scale(canvas, ref_res, match_mode="width"):
    """计算 PSD 画布到 Unity 参考分辨率的缩放比例（与项目 CanvasScaler 一致）。"""
    if not canvas or len(canvas) < 2 or canvas[0] <= 0 or canvas[1] <= 0:
        return 1.0
    if not ref_res or len(ref_res) < 2 or ref_res[0] <= 0 or ref_res[1] <= 0:
        return 1.0
    cw, ch = float(canvas[0]), float(canvas[1])
    rw, rh = float(ref_res[0]), float(ref_res[1])
    mode = (match_mode or "width").lower()
    if mode == "height":
        s = rh / ch
    elif mode == "fit":
        s = min(rw / cw, rh / ch)
    else:
        # 竖屏/横屏一致按宽匹配；如果 PSD 是横屏而参考是竖屏，按高度对应参考短边
        psd_portrait = ch >= cw
        ref_portrait = rh >= rw
        s = (rw / cw) if psd_portrait == ref_portrait else (rh / cw)
    return round(s, 4)


def clip_bbox(bbox, clip):
    """把 [x0, y0, x1, y1] 裁切到 clip 矩形内，返回裁切后 bbox；完全在外部返回 [0,0,0,0]。"""
    if not bbox or len(bbox) < 4:
        return [0, 0, 0, 0]
    if not clip or len(clip) < 4:
        return [int(v) for v in bbox[:4]]
    x0 = max(int(bbox[0]), int(clip[0]))
    y0 = max(int(bbox[1]), int(clip[1]))
    x1 = min(int(bbox[2]), int(clip[2]))
    y1 = min(int(bbox[3]), int(clip[3]))
    if x1 <= x0 or y1 <= y0:
        return [0, 0, 0, 0]
    return [x0, y0, x1, y1]


def bbox_size(bbox):
    if not bbox or len(bbox) < 4:
        return 0, 0
    return max(0, int(bbox[2]) - int(bbox[0])), max(0, int(bbox[3]) - int(bbox[1]))


def split_tags(name):
    """返回 (去掉标签的名字, {tag: value})。自动归一化常见别名（@Button→btn, @NineSlice→9s）。"""
    parts = (name or "").split("@")
    tags = {}
    for p in parts[1:]:
        p = p.strip()
        if not p:
            continue
        key, _, value = p.partition("=")
        k = key.strip().lower()
        k = TAG_ALIASES.get(k, k)
        tags[k] = value.strip()
    return parts[0].strip(), tags


def is_generic_name(name):
    base = split_tags(name)[0]
    return base == "" or bool(GENERIC_RE.match(base))


def safe_node_name(name, fallback):
    base = split_tags(name)[0]
    base = INVALID_CHARS_RE.sub("_", base).strip("_")
    return base or fallback


def safe_file_stem(name, fallback):
    """图片文件名只用 ASCII，避免小游戏平台/打包对中文路径的问题。"""
    stem = safe_node_name(name, "")
    stem = re.sub(r"[^A-Za-z0-9_\-]", "", stem)
    return stem or fallback


def num(value):
    """psd_tools 描述符里的数值可能是 UnitFloat / Integer / float。"""
    if value is None:
        return None
    for attr in ("value",):
        if hasattr(value, attr):
            try:
                return float(getattr(value, attr))
            except (TypeError, ValueError):
                pass
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def desc_get(desc, *keys):
    """按多个候选 key 读取描述符（兼容 bytes / str key）。"""
    if desc is None:
        return None
    for k in keys:
        for cand in (k, k.encode("latin1") if isinstance(k, str) else k):
            try:
                if cand in desc:
                    return desc[cand]
            except TypeError:
                continue
    return None


def color_from_desc(clr):
    """PS 颜色描述符 {Rd, Grn, Bl} (0-255) → '#RRGGBB'。"""
    if clr is None:
        return None
    r = num(desc_get(clr, "Rd  "))
    g = num(desc_get(clr, "Grn "))
    b = num(desc_get(clr, "Bl  "))
    if r is None or g is None or b is None:
        return None
    return "#{:02X}{:02X}{:02X}".format(*(max(0, min(255, int(round(c)))) for c in (r, g, b)))


def argb01_to_hex(values):
    """文字引擎里的 FillColor Values=[A,R,G,B] (0-1) → '#RRGGBBAA'。"""
    if not values or len(values) < 4:
        return "#FFFFFFFF"
    a, r, g, b = (max(0.0, min(1.0, float(v))) for v in values[:4])
    return "#{:02X}{:02X}{:02X}{:02X}".format(*(int(round(c * 255)) for c in (r, g, b, a)))


def rgba_hex(rgb_hex, alpha01=1.0):
    """'#RRGGBB' + alpha(0..1) → '#RRGGBBAA'。"""
    if not rgb_hex:
        return None
    a = max(0, min(255, int(round(float(alpha01) * 255))))
    return rgb_hex[:7].upper() + "{:02X}".format(a)


def load_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path, data):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)


def default_workdir(psd_path):
    stem = os.path.splitext(os.path.basename(psd_path))[0]
    return os.path.join(WORK_ROOT, safe_node_name(stem, "psd"))

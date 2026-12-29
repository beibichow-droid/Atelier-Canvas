"""阶段 2：按 plan.json 调用 Photoshop 导出 PNG（含图层效果与画板裁切），
执行九宫格/三宫格智能检测与中心压缩、目标分辨率缩放、4px 压缩对齐、去重，并生成 Unity manifest.json。"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import time

import numpy as np
from PIL import Image

from common import (
    NO_SLICE_ROLES,
    STRETCH_ROLES,
    TOOL_DIR,
    compute_ui_scale,
    load_json,
    load_rules,
    safe_node_name,
    save_json,
)


def iter_images(nodes, artboard_id=None):
    for n in nodes:
        if artboard_id is not None and n.get("artboardRoot") and n.get("artboard") != artboard_id:
            continue
        if n["type"] == "image" and n.get("exportMode") != "solid" and n.get("file"):
            if artboard_id is None or n.get("artboard") == artboard_id:
                yield n
        yield from iter_images(n.get("children", []), artboard_id)


def _js_ascii_path(path):
    """转为 ES3 纯 ASCII 字符串字面量（中文转 \\uXXXX），避免 ExtendScript 路径编码异常。"""
    raw = os.path.abspath(path).replace("\\", "/")
    out = []
    for ch in raw:
        if ch == '"':
            out.append('\\"')
        elif ch == "\\":
            out.append("\\\\")
        elif 32 <= ord(ch) <= 126:
            out.append(ch)
        else:
            b = ch.encode("utf-16-be")
            for i in range(0, len(b), 2):
                out.append("\\u{:04x}".format(int.from_bytes(b[i:i + 2], "big")))
    return "".join(out)


def run_photoshop(job, workdir, timeout):
    with open(os.path.join(TOOL_DIR, "export_layers.jsx"), encoding="utf-8") as sf:
        jsx_body = sf.read()
    run_jsx = os.path.join(workdir, "run.jsx")
    with open(run_jsx, "w", encoding="utf-8-sig") as f:
        f.write("var JOB = " + json.dumps(job, ensure_ascii=True, indent=1) + ";\n" + jsx_body)
    for p in (job["result"], job["log"]):
        if os.path.exists(p):
            os.remove(p)
    if not job["images"]:
        return {}
    # 避免 Photoshop 2026 经 DCOM `/Automation -Embedding` 无界面冷启动后卡死：
    # 未运行时先按注册表 LocalServer32 路径正常启动 GUI，再通过纯 ASCII $.evalFile 执行 run.jsx。
    loader = (
        '(function(){try{var f=new File("'
        + _js_ascii_path(run_jsx)
        + '");if(!f.exists)return "ERR:找不到脚本文件 "+f.fsName;'
        + 'var r=$.evalFile(f);return r==null?"":String(r);}'
        + 'catch(e){return "ERR:"+String(e)+" (line "+e.line+")";}})()'
    )
    ps_cmd = "\n".join([
        "$ErrorActionPreference = 'Stop'",
        "if (-not (Get-Process Photoshop -ErrorAction SilentlyContinue)) {",
        "  try {",
        "    $clsid = (Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\\Photoshop.Application\\CLSID').'(default)'",
        "    $raw = (Get-ItemProperty \"Registry::HKEY_CLASSES_ROOT\\CLSID\\$clsid\\LocalServer32\").'(default)'",
        "    $exe = if ($raw -match '^\"([^\"]+)\"') { $matches[1] } elseif ($raw -match '^(.+?\\.exe)') { $matches[1] } else { '' }",
        "    if ($exe -and (Test-Path $exe)) {",
        "      Start-Process -FilePath $exe",
        "      for ($i = 0; $i -lt 30; $i++) {",
        "        Start-Sleep -Milliseconds 500",
        "        $gp = Get-Process Photoshop -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1",
        "        if ($gp) { Start-Sleep -Seconds 2; break }",
        "      }",
        "    }",
        "  } catch {}",
        "}",
        "$ps = New-Object -ComObject Photoshop.Application",
        "if ($null -eq $ps) { throw '无法连接 Photoshop COM 接口' }",
        "$loader = '" + loader.replace("'", "''") + "'",
        "$reply = [string]$ps.DoJavaScript($loader)",
        "if ($reply -and $reply.StartsWith('ERR:')) { throw $reply.Substring(4).Trim() }",
    ])
    t = time.time()
    proc = subprocess.Popen(
        ["powershell", "-NoProfile", "-Command", ps_cmd],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    last = None
    print("PROGRESS export 0 {}".format(len(job["images"])), flush=True)
    while proc.poll() is None:
        if time.time() - t > timeout:
            proc.kill()
            raise RuntimeError("Photoshop 导出超时")
        try:
            with open(job["log"], encoding="utf-8-sig", errors="ignore") as lf:
                lines = [x for x in lf.read().splitlines() if re.match(r"^\d+/\d+ ", x)]
        except OSError:
            lines = []
        if lines and lines[-1] != last:
            last = lines[-1]
            cur, total = last.split(" ")[0].split("/")
            print("PROGRESS export {} {}".format(cur, total), flush=True)
        time.sleep(0.5)
    out, err = proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError("Photoshop 调用失败：" + (err or out))
    if not os.path.exists(job["result"]):
        raise RuntimeError("Photoshop 没有返回结果，查看 " + job["log"])
    result = load_json(job["result"])
    if "error" in result:
        raise RuntimeError("Photoshop 脚本出错：" + result["error"])
    print("Photoshop 导出 {} 张，耗时 {:.1f}s".format(len(result["images"]), time.time() - t))
    return {r["file"]: r["bounds"] for r in result["images"]}


def detect_nine_slice(arr, cfg):
    """寻找沿水平/垂直方向可拉伸且颜色/透明度一致的最长带，返回 ((left, right, top, bottom), cut_h, cut_v)。
    同时做带内极差检查，避免把平滑渐变误判成可拉伸纯色带。支持 9-slice、横向 3-slice、纵向 3-slice。"""
    tol = int(cfg.get("tolerance", 4))
    band_tol = max(tol * 2, 6)
    min_size = int(cfg.get("minSize", 44))
    min_saving = float(cfg.get("minSaving", 0.25))

    def axis(a):
        # a: shape (N, M, 4), 检查沿 axis 0 哪些连续切片基本相同
        n = a.shape[0]
        if n < min_size:
            return None
        ai = a.astype(np.int16)
        # 逐行与前一行最大通道差
        step_diff = np.abs(np.diff(ai, axis=0)).max(axis=tuple(range(1, ai.ndim)))
        # 用锚点行扫描最长“带内极差 <= band_tol”的连续区间，彻底杜绝平滑渐变漂移误判
        best_len, best_start = 0, 0
        i = 0
        while i < n - 1:
            if step_diff[i] > tol:
                i += 1
                continue
            ref_min = ai[i].copy()
            ref_max = ai[i].copy()
            j = i + 1
            while j < n:
                if step_diff[j - 1] > tol:
                    break
                cand_min = np.minimum(ref_min, ai[j])
                cand_max = np.maximum(ref_max, ai[j])
                if int((cand_max - cand_min).max()) > band_tol:
                    break
                ref_min = cand_min
                ref_max = cand_max
                j += 1
            seg_len = j - i  # 含首尾的相同行总数
            if seg_len > best_len:
                best_len, best_start = seg_len, i
            i = max(i + 1, j - 1)

        # 至少需要缩减一定比例且两端保留合理边距（不能整张图纯透明/空白边缘吃掉圆角）
        if best_len < max(6, int(n * min_saving)):
            return None
        left = best_start
        right = n - (best_start + best_len)
        # 若可拉伸带直抵一端边缘，保底留 2px 边避免 border=0 时边线锯齿
        if left == 0 and right == 0:
            left = right = max(2, min(8, n // 6))
        elif left == 0:
            left = min(2, max(0, best_len - 4))
        elif right == 0:
            right = min(2, max(0, best_len - 4))
        if left + right + 2 >= n:
            return None
        return int(left), int(right)

    h = axis(arr.transpose(1, 0, 2))
    v = axis(arr)
    if h is None and v is None:
        return None
    return (h or (0, 0)) + (v or (0, 0)), h is not None, v is not None


def _pick_keep(border_sum, total, base_keep, align4):
    """选择中心保留像素宽度（2~6px），当 align4=True 时优先凑出 4 的倍数，零多余透明留白！"""
    max_keep = max(2, total - border_sum)
    keep = min(max(2, base_keep), max_keep)
    if align4:
        for k in range(keep, min(max_keep, keep + 4) + 1):
            if (border_sum + k) % 4 == 0:
                return k
        for k in range(max(2, keep - 2), keep):
            if (border_sum + k) % 4 == 0:
                return k
    return keep


def pad_to_multiple_of_4(arr):
    """把非九宫格贴图右下补透明边到 4 的倍数（Unity ASTC/ETC2/DXT 友好），返回 (new_arr, pad_x, pad_y)。"""
    h, w = arr.shape[0], arr.shape[1]
    pad_x = (4 - (w % 4)) % 4
    pad_y = (4 - (h % 4)) % 4
    if pad_x == 0 and pad_y == 0:
        return arr, 0, 0
    out = np.zeros((h + pad_y, w + pad_x, 4), dtype=arr.dtype)
    out[:h, :w] = arr
    return out, pad_x, pad_y


def pad_sides(arr, l, t, r, b):
    """四边补透明像素。"""
    if not (l or t or r or b):
        return arr
    h, w = arr.shape[0], arr.shape[1]
    out = np.zeros((h + t + b, w + l + r, 4), dtype=arr.dtype)
    out[t:t + h, l:l + w] = arr
    return out


def mirror_axis(arr, cfg):
    """检测左右/上下对称（只比较不透明像素），返回 'h' | 'v' | None。优先左右对称。"""
    tol = int(cfg.get("tolerance", 8))
    min_size = int(cfg.get("minSize", 128))
    h, w = arr.shape[0], arr.shape[1]
    ai = arr.astype(np.int16)
    visible = arr[..., 3] > 8
    if not visible.any():
        return None

    def symmetric(flipped):
        both = visible | (flipped[..., 3] > 8)
        diff = np.abs(ai - flipped.astype(np.int16)).max(axis=2)
        return int(diff[both].max()) <= tol

    if w >= min_size and symmetric(arr[:, ::-1]):
        return "h"
    if h >= min_size and symmetric(arr[::-1]):
        return "v"
    return None


def process_sprite_image(path, node, rules, scale):
    """对单张导出的 PNG 执行：分辨率缩放 → 九宫格/三宫格裁切压缩 → 对称图只出一半 → 4px 对齐 → 不透明大图转 JPG。
    返回 dict: {border, origSize, finalSize, sliceMode, savedPct, pad:[padX, padY], padLTRB, mirror, path, fileName}。"""
    img = Image.open(path).convert("RGBA")
    if scale != 1.0 and rules.get("exportScaleMode", "reference") == "reference":
        nw = max(1, int(round(img.width * scale)))
        nh = max(1, int(round(img.height * scale)))
        if nw != img.width or nh != img.height:
            img = img.resize((nw, nh), Image.Resampling.LANCZOS)

    arr = np.asarray(img)
    src_arr = arr
    orig_h, orig_w = arr.shape[0], arr.shape[1]
    ns = node.get("nineSlice")
    ns_cfg = rules.get("nineSlice") or {}
    align4 = bool(rules.get("align4", True))
    base_keep = int(ns_cfg.get("keepCenter", 4))
    shrink_manual = bool(ns_cfg.get("shrinkManual", True))

    border = None
    slice_mode = "none"
    cut_h = cut_v = False
    role = node.get("role") or ""

    # 规范：底框/按钮底图/选中框必须九宫格。方案里没标记时，导出阶段按像素再判一次：
    # 可拉伸角色直接采用检测结果；其它普通图只在“中间完全透明”的空心框（四角选中框）时采用
    if (
        ns is None
        and ns_cfg.get("exportDetect", True)
        and node.get("nineSliceSource") != "off"
        and role not in NO_SLICE_ROLES
        and not node.get("button")
    ):
        found = detect_nine_slice(arr, ns_cfg)
        if found:
            (l, r, t, b), ch, cv = found
            hollow = ch and cv and int(arr[t:orig_h - b, l:orig_w - r, 3].max(initial=0)) == 0
            if role in STRETCH_ROLES or hollow:
                ns = "auto"

    if isinstance(ns, list) and len(ns) >= 4:
        # 显式四边距 [left, top, right, bottom]（PSD 像素 → 按 scale 同步缩放并钳制安全范围）
        l = max(0, int(round(ns[0] * scale)))
        t = max(0, int(round(ns[1] * scale)))
        r = max(0, int(round(ns[2] * scale)))
        b = max(0, int(round(ns[3] * scale)))
        if l + r >= orig_w - 2:
            if orig_w >= 6:
                ratio = (orig_w - 4) / max(1, l + r)
                l, r = int(l * ratio), int(r * ratio)
            else:
                l = r = 0
        if t + b >= orig_h - 2:
            if orig_h >= 6:
                ratio = (orig_h - 4) / max(1, t + b)
                t, b = int(t * ratio), int(b * ratio)
            else:
                t = b = 0
        cut_h = (l > 0 or r > 0) and (orig_w - l - r > base_keep + 2)
        cut_v = (t > 0 or b > 0) and (orig_h - t - b > base_keep + 2)
        if shrink_manual:
            if cut_h:
                keep_h = _pick_keep(l + r, orig_w, base_keep, align4)
                mid_x = l + (orig_w - l - r) // 2
                mid_start = max(l, min(orig_w - r - keep_h, mid_x - keep_h // 2))
                arr = np.concatenate([arr[:, :l], arr[:, mid_start:mid_start + keep_h], arr[:, orig_w - r:] if r > 0 else arr[:, orig_w:orig_w]], axis=1)
            if cut_v:
                keep_v = _pick_keep(t + b, orig_h, base_keep, align4)
                mid_y = t + (orig_h - t - b) // 2
                mid_start = max(t, min(orig_h - b - keep_v, mid_y - keep_v // 2))
                arr = np.concatenate([arr[:t, :], arr[mid_start:mid_start + keep_v, :], arr[orig_h - b:, :] if b > 0 else arr[orig_h:orig_h, :]], axis=0)
        if l or r or t or b:
            border = [l, b, r, t]  # Unity border 顺序：左 下 右 上
            slice_mode = "9-slice" if ((l or r) and (t or b)) else ("3-slice-h" if (l or r) else "3-slice-v")

    elif ns == "auto":
        found = detect_nine_slice(arr, ns_cfg)
        if found:
            (l, r, t, b), cut_h, cut_v = found
            if cut_h:
                keep_h = _pick_keep(l + r, orig_w, base_keep, align4)
                arr = np.concatenate(
                    [arr[:, :l + keep_h], arr[:, orig_w - r:] if r > 0 else arr[:, orig_w:orig_w]],
                    axis=1,
                )
            if cut_v:
                keep_v = _pick_keep(t + b, orig_h, base_keep, align4)
                arr = np.concatenate(
                    [arr[:t + keep_v, :], arr[orig_h - b:, :] if b > 0 else arr[orig_h:orig_h, :]],
                    axis=0,
                )
            border = [l, b, r, t]  # Unity border 顺序：左 下 右 上
            slice_mode = "9-slice" if (cut_h and cut_v) else ("3-slice-h" if cut_h else "3-slice-v")
        else:
            print("  9宫格未检测到可拉伸区域（保留普通切片）：", node["file"])

    # 规范：大图对称的花纹只出一半，程序镜像拼接。
    # 九宫格省得很少（< 40%）而图本身左右/上下对称时，改用半图，省得更多
    mirror = None
    mh_cfg = rules.get("mirrorHalf") or {}
    if (
        border is not None
        and ns == "auto"
        and arr.shape[0] * arr.shape[1] > 0.6 * orig_w * orig_h
        and mh_cfg.get("enabled", True)
        and mirror_axis(src_arr, mh_cfg)
    ):
        arr, border, slice_mode = src_arr, None, "none"
    if (
        border is None
        and mh_cfg.get("enabled", True)
        and node.get("mirrorHint") != "off"
        and role not in ("Icon", "Button", "ButtonBg", "CloseBtn", "Text")
        and not node.get("button")
    ):
        axis = mirror_axis(arr, mh_cfg)
        if axis == "h":
            arr = arr[:, : (orig_w + 1) // 2]
            mirror = {"axis": "h", "fullSize": [orig_w, orig_h], "overlap": orig_w % 2}
            slice_mode = "mirror-h"
        elif axis == "v":
            arr = arr[: (orig_h + 1) // 2]
            mirror = {"axis": "v", "fullSize": [orig_w, orig_h], "overlap": orig_h % 2}
            slice_mode = "mirror-v"

    # 规范：不透明大图背景用 JPG（不能补透明边，跳过 4px 对齐）
    opaque_jpg = (
        border is None
        and mirror is None
        and str(rules.get("opaqueFormat", "jpg")).lower() == "jpg"
        and max(arr.shape[0], arr.shape[1]) >= int(rules.get("opaqueMinSize", 512))
        and min(arr.shape[0], arr.shape[1]) >= int(rules.get("opaqueMinSize", 512)) // 2
        and int(arr[..., 3].min()) == 255
    )

    pad_l = pad_t = pad_r = pad_b = 0
    is_big = max(arr.shape[1], arr.shape[0]) > int(rules.get("bigTextureSize", 1024))
    # 镜像半图不补边：补了透明边，两半拼回原尺寸时会被拉伸错位
    if align4 and not is_big and not opaque_jpg and not mirror:
        # 九宫格/普通图：右侧/底部补透明到 4 倍数（左/上边距不变，右/下边距同步加上 pad，透明边不参与拉伸）
        pad_r = (4 - arr.shape[1] % 4) % 4
        pad_b = (4 - arr.shape[0] % 4) % 4
        arr = pad_sides(arr, pad_l, pad_t, pad_r, pad_b)
        if border and (pad_r or pad_b):
            border = [border[0], border[1] + pad_b, border[2] + pad_r, border[3]]
    pad_x, pad_y = pad_r, pad_b

    if opaque_jpg:
        os.remove(path)
        path = os.path.splitext(path)[0] + ".jpg"
        Image.fromarray(np.ascontiguousarray(arr[..., :3])).save(path, "JPEG", quality=int(rules.get("jpgQuality", 92)), subsampling=0)
    else:
        Image.fromarray(arr).save(path)
    final_h, final_w = arr.shape[0], arr.shape[1]
    saved_pct = round(max(0.0, 1.0 - (final_w * final_h) / max(1.0, orig_w * orig_h)) * 100.0, 1)
    return {
        "border": border,
        "origSize": [orig_w, orig_h],
        "finalSize": [final_w, final_h],
        "sliceMode": slice_mode,
        "savedPct": saved_pct,
        "pad": [pad_x, pad_y],
        "padLTRB": [pad_l, pad_t, pad_r, pad_b],
        "mirror": mirror,
        "path": path,
        "fileName": os.path.basename(path),
        "opaque": opaque_jpg,
    }


def unify_icon_sets(nodes, max_ratio=1.35):
    """规范：同一套功能的图标统一尺寸输出。
    在同一个父组里，直接是 Icon 图片、或只包了一张 Icon 图片的子组，算作同一套；尺寸相近（长边比 ≤ max_ratio）的归为一组。
    返回 [[file, file, ...], ...]。"""
    sets = []

    def single_icon(n):
        if n["type"] == "image":
            return n if n.get("role") == "Icon" and n.get("file") and not n.get("nineSlice") and n.get("exportMode") != "solid" else None
        imgs = []

        def collect(x):
            for c in x.get("children", []):
                if c["type"] == "image":
                    imgs.append(c)
                else:
                    collect(c)
        collect(n)
        return single_icon(imgs[0]) if len(imgs) == 1 else None

    def walk(list_nodes):
        for n in list_nodes:
            kids = n.get("children") or []
            icons = [i for i in (single_icon(c) for c in kids) if i]
            icons = [i for i in icons if i.get("visible", True)]
            groups = []
            for i in sorted(icons, key=lambda x: max(x.get("gameSize") or [0, 0])):
                gw, gh = i.get("gameSize") or [1, 1]
                size, aspect = max(gw, gh), gw / max(1, gh)
                # 同一套：长边相近且宽高比相近（避免把横向徽章、半张卡片补成方图标）
                if groups and size <= groups[-1][0] * max_ratio and abs(aspect - groups[-1][2]) <= 0.2:
                    groups[-1][1].append(i["file"])
                else:
                    groups.append([size, [i["file"]], aspect])
            sets.extend(g[1] for g in groups if len(set(g[1])) >= 2)
            walk(kids)

    walk(nodes)
    return sets


# 保留旧函数名兼容调用方
def apply_nine_slice(path, node, cfg):
    res = process_sprite_image(path, node, {"nineSlice": cfg, "align4": False, "exportScaleMode": "raw"}, 1.0)
    return res["border"]


def file_hash(path):
    with open(path, "rb") as f:
        return hashlib.sha1(np.asarray(Image.open(f).convert("RGBA")).tobytes()).hexdigest()


def to_manifest_node(n, bounds, sprites, origin=(0, 0), scale=1.0):
    ox, oy = origin
    out = {
        "type": n["type"],
        "name": n["name"],
        "visible": n.get("visible", True),
        "opacity": n.get("opacity", 1.0),
        "button": bool(n.get("button")),
        "psdLayer": n.get("src"),
        "role": n.get("role") or "",
        "anchor": n.get("anchor"),
    }
    if n["type"] == "image":
        if n.get("exportMode") == "slot":
            # 动态内容占位：不导出贴图，Unity 生成空 Image（运行时由程序赋图）
            x0, y0, x1, y1 = n["bbox"]
            out.update(
                rect=[
                    int(round((x0 - ox) * scale)),
                    int(round((y0 - oy) * scale)),
                    max(1, int(round((x1 - x0) * scale))),
                    max(1, int(round((y1 - y0) * scale))),
                ],
                sprite="",
                solidColor="",
                border=None,
                atlasGroup="slot",
                sliceMode="none",
                slot=True,
                slotKind=n.get("slotKind") or "content",
            )
            return out
        if n.get("exportMode") == "solid" and n.get("solidColor"):
            x0, y0, x1, y1 = n["bbox"]
            out.update(
                rect=[
                    int(round((x0 - ox) * scale)),
                    int(round((y0 - oy) * scale)),
                    max(1, int(round((x1 - x0) * scale))),
                    max(1, int(round((y1 - y0) * scale))),
                ],
                sprite="",
                solidColor=n["solidColor"],
                border=None,
                atlasGroup="solid",
                sliceMode="none",
            )
            return out
        b = bounds.get(n["file"])
        info = sprites.get(n["file"])
        if not b or not info:
            return None
        pl, pt, pr, pb = info.get("padLTRB") or [0, 0] + list(info.get("pad") or [0, 0])
        rx = int(round((b[0] - ox) * scale))
        ry = int(round((b[1] - oy) * scale))
        rw = max(1, int(round((b[2] - b[0]) * scale)))
        rh = max(1, int(round((b[3] - b[1]) * scale)))
        if (not info.get("border") and not info.get("mirror")) or info.get("sizeGroup"):
            # 透明补边（4px 对齐 / 图标统一尺寸）会改变贴图大小，节点矩形同步外扩，保证 Image.SetNativeSize 后位置不偏
            rx, ry, rw, rh = rx - pl, ry - pt, rw + pl + pr, rh + pt + pb
        out.update(
            rect=[rx, ry, rw, rh],
            sprite=info["file"],
            border=info["border"],
            atlasGroup=info.get("atlasGroup", "atlas"),
            origSize=info.get("origSize"),
            finalSize=info.get("finalSize"),
            sliceMode=info.get("sliceMode", "none"),
        )
        if info.get("mirror"):
            # 半图：Unity 里用两个 Image（右/下那张 localScale 取 -1）或镜像组件拼回 rect 大小
            out["mirror"] = info["mirror"]
        if info.get("iconSet"):
            out["iconSet"] = info["iconSet"]
        if info.get("sizeGroup"):
            out["sizeGroup"] = info["sizeGroup"]
    elif n["type"] == "text":
        x0, y0, x1, y1 = n["bbox"]
        t = dict(n["text"])
        if scale != 1.0:
            t["size"] = round(float(t.get("size", 24)) * scale, 1)
            if t.get("outline"):
                t["outline"] = dict(t["outline"], size=round(float(t["outline"].get("size", 1)) * scale, 2))
        out.update(
            rect=[
                int(round((x0 - ox) * scale)),
                int(round((y0 - oy) * scale)),
                max(1, int(round((x1 - x0) * scale))),
                max(1, int(round((y1 - y0) * scale))),
            ],
            text=t,
        )
    else:
        kids = [c for c in (to_manifest_node(k, bounds, sprites, origin=origin, scale=scale) for k in n.get("children", [])) if c]
        if not kids:
            return None
        out["children"] = kids
        rs = [k["rect"] for k in kids]
        x0, y0 = min(r[0] for r in rs), min(r[1] for r in rs)
        x1, y1 = max(r[0] + r[2] for r in rs), max(r[1] + r[3] for r in rs)
        out["rect"] = [x0, y0, max(1, x1 - x0), max(1, y1 - y0)]
    return out


def font_asset(font, font_map):
    for key, path in (font_map or {}).items():
        if key != "*" and key.lower() in (font or "").lower():
            return path
    return (font_map or {}).get("*", "")


def flatten(nodes, font_map, parent=-1, path="", out=None):
    """Unity JsonUtility 不支持递归结构，给 Unity 一份扁平列表（parent 为父节点下标）。"""
    out = [] if out is None else out
    for n in nodes:
        p = n["name"] if not path else path + "/" + n["name"]
        item = {k: n.get(k) for k in ("type", "name", "visible", "opacity", "button", "rect", "psdLayer")}
        item.update(
            parent=parent,
            path=p,
            sprite=n.get("sprite") or "",
            solidColor=n.get("solidColor") or "",
            border=n.get("border") or [],
            role=n.get("role") or "",
            atlasGroup=n.get("atlasGroup") or "",
            sliceMode=n.get("sliceMode") or "",
            mirror=(n.get("mirror") or {}).get("axis", ""),
            slot=bool(n.get("slot")),
            slotKind=n.get("slotKind") or "",
            psdLayer=n.get("psdLayer") or 0,
            button=bool(n.get("button")),
        )
        if n.get("anchor"):
            item["anchor"] = n["anchor"]
        t = n.get("text")
        if t:
            o = t.get("outline") or {}
            item["text"] = {
                "content": t.get("content", ""),
                "font": t.get("font", ""),
                "fontAsset": font_asset(t.get("font"), font_map),
                "size": t.get("size", 24),
                "color": t.get("color", "#FFFFFFFF"),
                "align": t.get("align", "left"),
                "box": bool(t.get("box")),
                "richText": bool(t.get("richText")),
                "outlineColor": o.get("color", ""),
                "outlineSize": o.get("size", 0),
            }
        out.append(item)
        flatten(n.get("children", []), font_map, len(out) - 1, p, out)
    return out


def build_job(workdir, artboard_id=None, out_root=None):
    plan = load_json(os.path.join(workdir, "plan.json"))
    export_root = os.path.abspath(out_root) if out_root else os.path.abspath(workdir)
    out_dir = os.path.join(export_root, "Sprites")
    os.makedirs(out_dir, exist_ok=True)
    images = list(iter_images(plan["nodes"], artboard_id=artboard_id))
    return {
        "psd": plan["psd"],
        "outRoot": export_root.replace("\\", "/"),
        "outDir": out_dir.replace("\\", "/"),
        "result": os.path.join(workdir, "ps_result.json").replace("\\", "/"),
        "log": os.path.join(workdir, "ps_log.txt").replace("\\", "/"),
        "artboardId": artboard_id,
        "images": [
            {
                "file": n["file"],
                "layers": n["layers"],
                "hide": n.get("hide", []),
                "clip": n.get("clip"),
                # 进入这些智能对象隐藏文字图层（可本地化文字不进切图）
                "soHide": n.get("soHide", []),
                # 这些底板只做剪贴形状、不出自身填充（分段条的高亮段单独导出）
                "fillZero": n.get("fillZero", []),
            }
            for n in images
        ],
    }


def prepare(workdir, artboard_id=None, out_root=None):
    """只生成 run.jsx（含多行 ASCII 转义 JOB，避免单行过长与中文路径编码问题），由调用方执行。"""
    workdir = os.path.abspath(workdir)
    job = build_job(workdir, artboard_id=artboard_id, out_root=out_root)
    with open(os.path.join(TOOL_DIR, "export_layers.jsx"), encoding="utf-8") as sf:
        jsx_body = sf.read()
    # 使用 ensure_ascii=True + indent=1 避免 ExtendScript 单行过长或非 UTF-8 编码异常；加 UTF-8 BOM
    with open(os.path.join(workdir, "run.jsx"), "w", encoding="utf-8-sig") as f:
        f.write("var JOB = " + json.dumps(job, ensure_ascii=True, indent=1) + ";\n" + jsx_body)
    for p in (job["result"], job["log"]):
        if os.path.exists(p):
            os.remove(p)
    print("PROGRESS export 0 {}".format(len(job["images"])), flush=True)


def finalize(workdir, artboard_id=None, out_root=None):
    """读 Photoshop 结果，做分辨率缩放、九宫格压缩、4px 对齐、去重、manifest 与画板子 manifest。"""
    workdir = os.path.abspath(workdir)
    job = build_job(workdir, artboard_id=artboard_id, out_root=out_root)
    if job["images"]:
        if not os.path.exists(job["result"]):
            raise RuntimeError("Photoshop 没有返回结果，请检查 Photoshop 是否正常响应或有弹窗未关闭；日志：" + job["log"])
        result = load_json(job["result"])
        if "error" in result:
            raise RuntimeError("Photoshop 脚本出错：" + result["error"])
        bounds = {r["file"]: r["bounds"] for r in result["images"]}
    else:
        bounds = {}
    write_manifest(workdir, bounds, artboard_id=artboard_id, out_root=out_root)


def export(workdir, timeout=1800, artboard_id=None, out_root=None):
    """命令行用：PowerShell 调 Photoshop，一步完成。"""
    workdir = os.path.abspath(workdir)
    write_manifest(
        workdir,
        run_photoshop(build_job(workdir, artboard_id=artboard_id, out_root=out_root), workdir, timeout),
        artboard_id=artboard_id,
        out_root=out_root,
    )


def write_manifest(workdir, bounds, artboard_id=None, out_root=None):
    rules = load_rules(workdir)
    plan = load_json(os.path.join(workdir, "plan.json"))
    export_root = os.path.abspath(out_root) if out_root else os.path.abspath(workdir)
    out_dir = os.path.join(export_root, "Sprites")
    os.makedirs(out_dir, exist_ok=True)
    images = list(iter_images(plan["nodes"], artboard_id=artboard_id))
    artboards = plan.get("artboards") or []
    ab_map = {ab["id"]: ab for ab in artboards}

    print("正在整理切图（缩放、九宫格压缩、4px 对齐、去重）…", flush=True)

    ref_res = rules.get("referenceResolution", [750, 1334])
    match_mode = rules.get("matchMode", "width")
    scale_mode = rules.get("exportScaleMode", "reference")
    big_limit = int(rules.get("bigTextureSize", 1024))

    def scale_for_node(n):
        if scale_mode != "reference":
            return 1.0
        ab = ab_map.get(n.get("artboard"))
        if ab:
            return float(ab.get("scale", compute_ui_scale(ab["canvas"], ref_res, match_mode)))
        return compute_ui_scale(plan["canvas"], ref_res, match_mode)

    sprites, by_hash = {}, {}
    total_orig_px = total_final_px = sliced_count = deduped_count = 0

    for n in images:
        path = os.path.join(out_dir, n["file"] + ".png")
        stale_jpg = os.path.splitext(path)[0] + ".jpg"
        if os.path.exists(stale_jpg):
            os.remove(stale_jpg)  # 上次导出的 JPG 背景，避免目录里同名两份
        if not bounds.get(n["file"]) or not os.path.exists(path):
            continue
        sc = scale_for_node(n)
        proc = process_sprite_image(path, n, rules, sc)
        path = proc["path"]
        fw, fh = proc["finalSize"]
        ow, oh = proc["origSize"]
        total_orig_px += ow * oh
        if proc["border"]:
            sliced_count += 1
        atlas_group = "big" if (not proc["border"] and max(fw, fh) > big_limit) else "atlas"

        h = file_hash(path) + str(proc["border"]) + str(proc["mirror"])
        if h in by_hash:
            os.remove(path)
            deduped_count += 1
            prev = dict(sprites[by_hash[h]])
            prev["pad"] = proc["pad"]
            prev["padLTRB"] = proc["padLTRB"]
            sprites[n["file"]] = prev
            continue
        total_final_px += fw * fh
        by_hash[h] = n["file"]
        sprites[n["file"]] = {
            "file": proc["fileName"],
            "mirror": proc["mirror"],
            "padLTRB": proc["padLTRB"],
            "format": "jpg" if proc["opaque"] else "png",
            "border": proc["border"],
            "origSize": proc["origSize"],
            "finalSize": proc["finalSize"],
            "sliceMode": proc["sliceMode"],
            "savedPct": proc["savedPct"],
            "pad": proc["pad"],
            "atlasGroup": atlas_group,
        }

    # 规范：同一套功能的图标统一尺寸输出（居中补透明到同组最大尺寸）
    icon_sets = 0
    iu_cfg = rules.get("iconSetUnify") or {}
    if iu_cfg.get("enabled", True):
        scoped = [nd for nd in plan["nodes"] if artboard_id is None or nd.get("artboard") == artboard_id]
        for files in unify_icon_sets(scoped, float(iu_cfg.get("maxRatio", 1.35))):
            keys = [f for f in files if f in sprites]
            uniq = sorted({sprites[k]["file"] for k in keys})
            if len(uniq) < 2:
                continue
            sizes = {u: next(sprites[k]["finalSize"] for k in keys if sprites[k]["file"] == u) for u in uniq}
            tw = max(w for w, _ in sizes.values())
            th = max(h for _, h in sizes.values())
            tw, th = tw + (4 - tw % 4) % 4, th + (4 - th % 4) % 4
            set_name = "icons_{}x{}_{}".format(tw, th, icon_sets)
            icon_sets += 1
            extra = {}
            for u in uniq:
                w, hh = sizes[u]
                el, et = (tw - w) // 2, (th - hh) // 2
                er, eb = tw - w - el, th - hh - et
                extra[u] = (el, et, er, eb)
                if el or et or er or eb:
                    fp = os.path.join(out_dir, u)
                    im = np.asarray(Image.open(fp).convert("RGBA"))
                    Image.fromarray(pad_sides(im, el, et, er, eb)).save(fp)
                    total_final_px += tw * th - w * hh
            for k in keys:
                info = dict(sprites[k])
                el, et, er, eb = extra[info["file"]]
                pl, pt, pr, pb = info.get("padLTRB") or [0, 0, 0, 0]
                info["padLTRB"] = [pl + el, pt + et, pr + er, pb + eb]
                info["pad"] = [pr + er, pb + eb]
                info["finalSize"] = [tw, th]
                info["iconSet"] = set_name
                sprites[k] = info

    # 显式尺寸组（override sizeGroup）：组内切图居中补透明到同一尺寸；九宫格的 border 同步加上补边
    size_groups = {}
    for n in images:
        if n.get("sizeGroup") and n["file"] in sprites:
            size_groups.setdefault(n["sizeGroup"], []).append(n["file"])
    for gname, keys in sorted(size_groups.items()):
        uniq = sorted({sprites[k]["file"] for k in keys})
        if len(uniq) < 2:
            continue
        sizes = {u: next(sprites[k]["finalSize"] for k in keys if sprites[k]["file"] == u) for u in uniq}
        tw = max(w for w, _ in sizes.values())
        th = max(h for _, h in sizes.values())
        tw, th = tw + (4 - tw % 4) % 4, th + (4 - th % 4) % 4
        extra = {}
        for u in uniq:
            w, hh = sizes[u]
            el, et = (tw - w) // 2, (th - hh) // 2
            er, eb = tw - w - el, th - hh - et
            extra[u] = (el, et, er, eb)
            if el or et or er or eb:
                fp = os.path.join(out_dir, u)
                im = np.asarray(Image.open(fp).convert("RGBA"))
                Image.fromarray(pad_sides(im, el, et, er, eb)).save(fp)
                total_final_px += tw * th - w * hh
        for k in keys:
            info = dict(sprites[k])
            el, et, er, eb = extra[info["file"]]
            pl, pt, pr, pb = info.get("padLTRB") or [0, 0, 0, 0]
            info["padLTRB"] = [pl + el, pt + et, pr + er, pb + eb]
            info["pad"] = [pr + er, pb + eb]
            if info.get("border"):
                bl, bb, br, bt = info["border"]
                info["border"] = [bl + el, bb + eb, br + er, bt + et]  # Unity 顺序：左 下 右 上
            info["finalSize"] = [tw, th]
            info["sizeGroup"] = gname
            sprites[k] = info
        print("  统一尺寸组 {}：{} → {}x{}".format(gname, ", ".join(uniq), tw, th), flush=True)

    saved_pct = round(max(0.0, 1.0 - total_final_px / max(1.0, total_orig_px)) * 100.0, 1)
    export_stats = {
        "uniqueSprites": len(by_hash),
        "dedupedSprites": deduped_count,
        "nineSlicedSprites": sliced_count,
        "savedPixelsPct": saved_pct,
        "mirroredSprites": sum(1 for v in {v["file"]: v for v in sprites.values()}.values() if v.get("mirror")),
        "jpgSprites": sum(1 for v in {v["file"]: v for v in sprites.values()}.values() if v.get("format") == "jpg"),
        "iconSets": icon_sets,
        "sizeGroups": sum(1 for v in size_groups.values() if len({sprites[k]["file"] for k in v}) >= 2),
        "align4": bool(rules.get("align4", True)),
        "exportScaleMode": scale_mode,
        "referenceResolution": ref_res,
    }

    # 若指定单个画板：主 manifest 直接按该画板的局部坐标与尺寸输出（可直接进 Unity！）
    artboard_manifests = []
    if artboard_id is not None and artboard_id in ab_map:
        ab = ab_map[artboard_id]
        ab_node = next((nd for nd in plan["nodes"] if nd.get("artboardRoot") and nd.get("artboard") == artboard_id), None)
        sc = float(ab.get("scale", 1.0)) if scale_mode == "reference" else 1.0
        target_canvas = [int(round(ab["canvas"][0] * sc)), int(round(ab["canvas"][1] * sc))]
        src_children = ab_node.get("children", []) if ab_node else []
        nodes = [c for c in (to_manifest_node(k, bounds, sprites, origin=(ab["bbox"][0], ab["bbox"][1]), scale=sc) for k in src_children) if c]
        manifest = {
            "version": 2,
            "psd": plan["psd"],
            "psdName": safe_node_name(ab["name"], "artboard"),
            "artboard": ab["name"],
            "artboardId": ab["id"],
            "canvas": target_canvas,
            "referenceResolution": ref_res,
            "scale": 1.0 if scale_mode == "reference" else float(ab.get("scale", 1.0)),
            "maxAtlasSize": int(rules.get("maxAtlasSize", 512)),
            "bigTextureSize": big_limit,
            "spriteDir": out_dir.replace("\\", "/"),
            "stats": export_stats,
            "nodes": nodes,
            "flat": flatten(nodes, rules.get("fontMap", {})),
            "spriteMap": {
                k: {
                    "file": v["file"],
                    "bounds": bounds.get(k),
                    "border": v["border"],
                    "origSize": v["origSize"],
                    "finalSize": v["finalSize"],
                    "sliceMode": v["sliceMode"],
                    "savedPct": v["savedPct"],
                    "atlasGroup": v["atlasGroup"],
                    "mirror": v.get("mirror"),
                    "padLTRB": v.get("padLTRB"),
                    "format": v.get("format", "png"),
                    "iconSet": v.get("iconSet"),
                    "sizeGroup": v.get("sizeGroup"),
                }
                for k, v in sprites.items()
            },
        }
        manifest_path = os.path.join(export_root, "manifest.json")
        save_json(manifest_path, manifest)
        if export_root != os.path.abspath(workdir):
            save_json(os.path.join(workdir, "manifest.json"), manifest)
        artboard_manifests.append({"id": ab["id"], "name": ab["name"], "manifest": manifest_path.replace("\\", "/")})
    else:
        # 全量导出：如果含多个画板，为每个画板额外生成独立的 Unity 可直接导入的 manifest.json！
        if artboards:
            ab_dir = os.path.join(export_root, "artboards")
            os.makedirs(ab_dir, exist_ok=True)
            for ab in artboards:
                ab_node = next((nd for nd in plan["nodes"] if nd.get("artboardRoot") and nd.get("artboard") == ab["id"]), None)
                if not ab_node:
                    continue
                sc = float(ab.get("scale", 1.0)) if scale_mode == "reference" else 1.0
                target_canvas = [int(round(ab["canvas"][0] * sc)), int(round(ab["canvas"][1] * sc))]
                ab_nodes = [
                    c for c in (
                        to_manifest_node(k, bounds, sprites, origin=(ab["bbox"][0], ab["bbox"][1]), scale=sc)
                        for k in ab_node.get("children", [])
                    ) if c
                ]
                ab_file = os.path.join(ab_dir, safe_node_name(ab["name"], "artboard_{}".format(ab["id"])) + ".manifest.json")
                ab_manifest = {
                    "version": 2,
                    "psd": plan["psd"],
                    "psdName": safe_node_name(ab["name"], "artboard"),
                    "artboard": ab["name"],
                    "artboardId": ab["id"],
                    "canvas": target_canvas,
                    "referenceResolution": ref_res,
                    "scale": 1.0 if scale_mode == "reference" else float(ab.get("scale", 1.0)),
                    "maxAtlasSize": int(rules.get("maxAtlasSize", 512)),
                    "bigTextureSize": big_limit,
                    "spriteDir": out_dir.replace("\\", "/"),
                    "stats": export_stats,
                    "nodes": ab_nodes,
                    "flat": flatten(ab_nodes, rules.get("fontMap", {})),
                }
                save_json(ab_file, ab_manifest)
                artboard_manifests.append({"id": ab["id"], "name": ab["name"], "manifest": ab_file.replace("\\", "/")})

        root_scale = 1.0 if artboards else (compute_ui_scale(plan["canvas"], ref_res, match_mode) if scale_mode == "reference" else 1.0)
        nodes = [c for c in (to_manifest_node(n, bounds, sprites, origin=(0, 0), scale=root_scale) for n in plan["nodes"]) if c]
        manifest = {
            "version": 2,
            "psd": plan["psd"],
            "psdName": os.path.splitext(os.path.basename(plan["psd"]))[0],
            "canvas": [int(round(plan["canvas"][0] * root_scale)), int(round(plan["canvas"][1] * root_scale))],
            "referenceResolution": ref_res,
            "scale": 1.0 if scale_mode == "reference" else compute_ui_scale(plan["canvas"], ref_res, match_mode),
            "maxAtlasSize": int(rules.get("maxAtlasSize", 512)),
            "bigTextureSize": big_limit,
            "spriteDir": out_dir.replace("\\", "/"),
            "stats": export_stats,
            "artboardManifests": artboard_manifests,
            "nodes": nodes,
            "flat": flatten(nodes, rules.get("fontMap", {})),
            "spriteMap": {
                k: {
                    "file": v["file"],
                    "bounds": bounds.get(k),
                    "border": v["border"],
                    "origSize": v["origSize"],
                    "finalSize": v["finalSize"],
                    "sliceMode": v["sliceMode"],
                    "savedPct": v["savedPct"],
                    "atlasGroup": v["atlasGroup"],
                    "mirror": v.get("mirror"),
                    "padLTRB": v.get("padLTRB"),
                    "format": v.get("format", "png"),
                    "iconSet": v.get("iconSet"),
                }
                for k, v in sprites.items()
            },
        }
        manifest_path = os.path.join(export_root, "manifest.json")
        save_json(manifest_path, manifest)
        if export_root != os.path.abspath(workdir):
            save_json(os.path.join(workdir, "manifest.json"), manifest)

    contact_sheet(out_dir, os.path.join(export_root, "contact.png"))
    plan_md_src = os.path.join(workdir, "plan.md")
    if export_root != os.path.abspath(workdir) and os.path.exists(plan_md_src):
        try:
            shutil.copy2(plan_md_src, os.path.join(export_root, "plan.md"))
        except OSError:
            pass
    print(
        "manifest.json 已生成：{} 张图片（去重 {} 张，九宫格 {} 张，节省像素 {}%），目录 {}".format(
            len(by_hash), deduped_count, sliced_count, saved_pct, export_root
        )
    )


def contact_sheet(sprite_dir, out_path, width=1400, cell=360):
    """把导出的图拼成一张总览图，供人/LLM 快速检查拆图结果。"""
    files = sorted(f for f in os.listdir(sprite_dir) if f.lower().endswith((".png", ".jpg")))
    if not files:
        return
    x = y = row_h = 0
    places = []
    for f in files:
        im = Image.open(os.path.join(sprite_dir, f)).convert("RGBA")
        im.thumbnail((cell, cell))
        if x + im.width > width:
            x, y, row_h = 0, y + row_h + 24, 0
        places.append((im, x, y, f))
        x += im.width + 10
        row_h = max(row_h, im.height)
    from PIL import ImageDraw

    sheet = Image.new("RGBA", (width, y + row_h + 24), (90, 90, 120, 255))
    draw = ImageDraw.Draw(sheet)
    for im, px, py, f in places:
        sheet.alpha_composite(im, (px, py))
        draw.text((px, py + im.height + 2), f[:-4][:28], fill=(255, 255, 255, 255))
    sheet.save(out_path)

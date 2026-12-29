"""PSD → Unity UI 流水线命令入口。

  python -X utf8 psd_ui.py inspect  <psd> [--out DIR]        看图：structure.json / preview.png / artboard_*.png / plan.md
  python -X utf8 psd_ui.py plan     <workdir>                按 overrides.json + rules.json 重新生成 plan
  python -X utf8 psd_ui.py export   <workdir> [--artboard N] 拆图：调用 Photoshop 导出 PNG + manifest.json
  python -X utf8 psd_ui.py prepare  <workdir> [--artboard N] 仅生成 run.jsx
  python -X utf8 psd_ui.py finalize <workdir> [--artboard N] 仅整理 PNG 与 manifest.json
  python -X utf8 psd_ui.py summary  <workdir> [--artboard N] 输出方案摘要 JSON（给 Agent / MCP）
  python -X utf8 psd_ui.py override <workdir> --json '{"<图层ID>": {...} | null}'  合并覆盖规则并重建方案
  python -X utf8 psd_ui.py rules    [<workdir>]              输出游戏切图规范 Markdown
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import default_workdir  # noqa: E402


def cmd_inspect(args):
    from inspect_psd import inspect
    from build_plan import build_plan
    workdir = args.out or default_workdir(args.psd)
    t = time.time()
    structure = inspect(args.psd, workdir)
    plan = build_plan(workdir)
    print("workdir:", os.path.abspath(workdir))
    print(
        "canvas: {}x{}  画板: {}  图片: {}  九宫格: {}  耗时 {:.1f}s".format(
            structure["canvas"][0],
            structure["canvas"][1],
            len(plan.get("artboards", [])),
            plan["unityAudit"]["summary"]["images"],
            plan["unityAudit"]["summary"]["nineSlice"],
            time.time() - t,
        )
    )
    print("下一步：读 plan.md + preview.png，确认/修改 overrides.json 后执行 export")
    for w in plan["warnings"]:
        print("提醒:", w)


def cmd_plan(args):
    from build_plan import build_plan
    plan = build_plan(args.workdir)
    print(
        "plan.md 已更新，图片 {} 张，九宫格 {} 张，提醒 {} 条".format(
            plan["unityAudit"]["summary"]["images"],
            plan["unityAudit"]["summary"]["nineSlice"],
            len(plan["warnings"]),
        )
    )


def cmd_export(args):
    from export_ps import export
    export(args.workdir, timeout=args.timeout, artboard_id=args.artboard, out_root=args.out_dir)


def cmd_prepare(args):
    from export_ps import prepare
    prepare(args.workdir, artboard_id=args.artboard, out_root=args.out_dir)


def cmd_finalize(args):
    from export_ps import finalize
    finalize(args.workdir, artboard_id=args.artboard, out_root=args.out_dir)


def _print_json(data):
    sys.stdout.write(json.dumps(data, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def plan_summary(workdir, artboard=None):
    """给 Agent / MCP 用的紧凑方案摘要：切片清单 + 文字 + 占位 + 体检问题。"""
    from common import load_json
    workdir = os.path.abspath(workdir)
    plan = load_json(os.path.join(workdir, "plan.json"))
    ov_path = os.path.join(workdir, "overrides.json")
    overrides = load_json(ov_path) if os.path.exists(ov_path) else {}
    abs_ = plan.get("artboards") or []
    ab_map = {a["id"]: a for a in abs_}
    slices, texts, slots, groups = [], [], [], []

    def walk(nodes, path):
        for n in nodes:
            if artboard is not None and n.get("artboardRoot") and n.get("artboard") != artboard:
                continue
            p = n["name"] if not path else path + "/" + n["name"]
            ab = ab_map.get(n.get("artboard"))
            ox, oy = (ab["bbox"][0], ab["bbox"][1]) if ab else (0, 0)
            b = n.get("bbox")
            local = [b[0] - ox, b[1] - oy, b[2] - b[0], b[3] - b[1]] if b else None
            base = {"src": n.get("src"), "name": n["name"], "path": p, "rect": local, "visible": n.get("visible", True)}
            if n["type"] == "image" and n.get("exportMode") == "slot":
                slots.append(dict(base, slotKind=n.get("slotKind"), reason=n.get("slotReason")))
            elif n["type"] == "image":
                item = dict(
                    base,
                    file=n.get("file"),
                    role=n.get("role"),
                    mode=n.get("exportMode"),
                    layers=n.get("layers"),
                    gameSize=n.get("gameSize"),
                    nineSlice=n.get("nineSlice"),
                    button=bool(n.get("button")),
                )
                for k in ("solidColor", "soHide", "fillZero", "aiReason", "overrideSource"):
                    if n.get(k):
                        item[k] = n[k]
                slices.append(item)
            elif n["type"] == "text":
                t = n.get("text") or {}
                texts.append(dict(base, content=t.get("content", "")[:60], size=t.get("size"), color=t.get("color"),
                                  fromSmartObject=bool(n.get("fromSmartObject"))))
            else:
                if not n.get("artboardRoot"):
                    groups.append(dict(base, role=n.get("role"), button=bool(n.get("button")), children=len(n.get("children", []))))
            walk(n.get("children", []), p)

    walk(plan["nodes"], "")
    audit = plan.get("unityAudit") or {}
    issues = [i for i in audit.get("issues", []) if artboard is None or i.get("artboard") == artboard]
    issues.sort(key=lambda i: {"error": 0, "warn": 1, "info": 2}.get(i.get("severity"), 3))
    stats = (audit.get("byArtboard") or {}).get(str(artboard)) if artboard is not None else audit.get("summary")
    return {
        "workdir": workdir,
        "psd": plan.get("psd"),
        "canvas": plan.get("canvas"),
        "artboards": [{"id": a["id"], "name": a["name"], "canvas": a["canvas"], "scale": a.get("scale")} for a in abs_],
        "artboard": artboard,
        "rules": plan.get("rules"),
        "stats": stats,
        "slices": slices,
        "slots": slots,
        "texts": texts,
        "groups": groups,
        "issues": issues[:120],
        "overrides": len(overrides),
        "rulesDoc": rules_doc_path(workdir),
    }


def rules_doc_path(workdir=None):
    """游戏切图规范文档：工作目录 game_rules.md > 环境变量 QDM_PSD_UI_RULES > 内置 game_ui_rules.md。"""
    from common import TOOL_DIR
    cands = []
    if workdir:
        cands.append(os.path.join(workdir, "game_rules.md"))
    if os.environ.get("QDM_PSD_UI_RULES"):
        cands.append(os.environ["QDM_PSD_UI_RULES"])
    cands.append(os.path.join(TOOL_DIR, "game_ui_rules.md"))
    for c in cands:
        if c and os.path.isfile(c):
            p = os.path.abspath(c)
            if getattr(sys, "_MEIPASS", None) and p.startswith(os.path.abspath(sys._MEIPASS)):
                return "builtin:game_ui_rules.md"
            return p
    return ""


def cmd_summary(args):
    _print_json(plan_summary(args.workdir, args.artboard))


def cmd_rules(args):
    from common import TOOL_DIR
    p = rules_doc_path(args.workdir)
    if p.startswith("builtin:"):
        p = os.path.join(TOOL_DIR, "game_ui_rules.md")
    if not p:
        sys.stdout.write("（未找到游戏切图规范文档 game_ui_rules.md）\n")
        return
    with open(p, encoding="utf-8") as f:
        sys.stdout.write(f.read())
    sys.stdout.flush()


def merge_overrides(current, patch):
    out = dict(current or {})
    for key, val in (patch or {}).items():
        key = str(key).strip()
        if not key.isdigit():
            raise ValueError("覆盖规则的键必须是数字图层 ID：{}".format(key))
        if val is None:
            out.pop(key, None)
            continue
        if isinstance(val, str):
            out[key] = val
            continue
        if not isinstance(val, dict):
            raise ValueError("图层 {} 的覆盖值必须是对象或 null".format(key))
        prev = out.get(key)
        entry = {"tags": prev} if isinstance(prev, str) else dict(prev or {})
        for k, v in val.items():
            if v is None:
                entry.pop(k, None)
            else:
                entry[k] = v
        if entry:
            out[key] = entry
        else:
            out.pop(key, None)
    return out


def cmd_override(args):
    from build_plan import build_plan
    from common import load_json, save_json
    if args.file:
        with open(args.file, encoding="utf-8") as f:
            patch = json.load(f)
    else:
        patch = json.loads(args.json or "{}")
    if not isinstance(patch, dict):
        raise SystemExit("--json 必须是 JSON 对象")
    workdir = os.path.abspath(args.workdir)
    ov_path = os.path.join(workdir, "overrides.json")
    current = load_json(ov_path) if os.path.exists(ov_path) else {}
    merged = merge_overrides(current, patch)
    save_json(ov_path, merged)
    plan = build_plan(workdir)
    s = plan["unityAudit"]["summary"]
    _print_json({
        "ok": True,
        "workdir": workdir,
        "changed": sorted(patch.keys()),
        "overrides": len(merged),
        "images": s.get("images"),
        "nineSlice": s.get("nineSlice"),
        "slots": s.get("slots", 0),
        "texts": s.get("texts"),
        "warnings": len(plan.get("warnings", [])),
    })


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("inspect")
    p.add_argument("psd")
    p.add_argument("--out")
    p.set_defaults(func=cmd_inspect)
    p = sub.add_parser("plan")
    p.add_argument("workdir")
    p.set_defaults(func=cmd_plan)
    p = sub.add_parser("export")
    p.add_argument("workdir")
    p.add_argument("--timeout", type=int, default=1800)
    p.add_argument("--artboard", type=int, default=None)
    p.add_argument("--out-dir", default=None)
    p.set_defaults(func=cmd_export)
    for name, func in (("prepare", cmd_prepare), ("finalize", cmd_finalize)):
        p = sub.add_parser(name)
        p.add_argument("workdir")
        p.add_argument("--artboard", type=int, default=None)
        p.add_argument("--out-dir", default=None)
        p.set_defaults(func=func)
    p = sub.add_parser("summary")
    p.add_argument("workdir")
    p.add_argument("--artboard", type=int, default=None)
    p.set_defaults(func=cmd_summary)
    p = sub.add_parser("override")
    p.add_argument("workdir")
    p.add_argument("--json", default=None)
    p.add_argument("--file", default=None)
    p.set_defaults(func=cmd_override)
    p = sub.add_parser("rules")
    p.add_argument("workdir", nargs="?", default=None)
    p.set_defaults(func=cmd_rules)
    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()

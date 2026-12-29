"""Atelier sketch UI job. One JSON request on stdin, one JSON reply on stdout."""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile


def need(condition, message):
    if not condition:
        raise ValueError(message)


def string(value, name, maximum=2000, required=True):
    need(isinstance(value, str) and len(value) <= maximum and (not required or value.strip()), f"{name} 为空或过长")
    return value


def integer(value, name, low, high):
    need(type(value) is int and low <= value <= high, f"{name} 需要 {low} 至 {high} 的整数")
    return value


def atomic_json(path, value):
    temp = path.with_name(".job.tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temp, path)


@contextlib.contextmanager
def job_lock(root):
    with (root / ".job.lock").open("a+b") as fp:
        if os.name == "nt":
            import msvcrt
            if fp.tell() == 0:
                fp.write(b"0")
                fp.flush()
            fp.seek(0)
            msvcrt.locking(fp.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(fp, fcntl.LOCK_EX)
        yield


def source_file(value):
    path = Path(string(value, "sourcePath", 32767)).resolve()
    need(path.is_file(), f"找不到素材文件 {path}")
    return path


def init_job(root, args):
    job = {key: string(args.get(key, ""), key, limit, required)
           for key, limit, required in [("title", 250, True), ("brief", 80000, False), ("styleSkill", 1024, True),
                                         ("projectId", 250, False), ("documentSessionId", 250, False),
                                         ("model", 1024, False), ("channel", 1024, False)]}
    for key in ("width", "height"):
        job[key] = integer(args.get(key), key, 1, 8192)
    need(job["width"] * job["height"] <= 32_000_000, "画布面积超过 3200 万像素")
    if args.get("sourcePath"):
        source = source_file(args["sourcePath"])
        from PIL import Image
        with Image.open(source) as image:
            image.verify()
        to = root / ("brief-source" + source.suffix.lower())
        shutil.copyfile(source, to)
        job["sourcePath"] = str(to)
    else:
        job["sourcePath"] = ""
    shutil.copyfile(Path(__file__).with_name("CLI_GUIDE.md"), root / "CLI_GUIDE.md")
    return {**job, "schemaVersion": 1, "revision": 1, "layers": [], "styleGuide": "", "references": [], "layoutNotes": "", "_receipts": {}}


def plan(job, args):
    items = args.get("layers")
    need(isinstance(items, list) and 0 < len(items) <= 512, "请提交 1 至 512 个图层，顺序自底向顶")
    style = string(args.get("styleGuide", job["styleGuide"]), "styleGuide", 16000, False)
    notes = string(args.get("layoutNotes", job["layoutNotes"]), "layoutNotes", 16000, False)
    refs = args.get("references", job["references"])
    need(isinstance(refs, list) and len(refs) <= 60, "references 必须是参考稿路径或画布节点的列表")
    refs = [string(v, "reference", 32767) for v in refs]
    style_changed = style != job["styleGuide"] or refs != job["references"]
    by_id = {layer["id"]: layer for layer in job["layers"]}
    layers, ids = [], set()
    for raw in items:
        need(isinstance(raw, dict), "图层必须是 JSON 对象")
        layer = {k: string(raw.get(k), k, n) for k, n in (("name", 250), ("id", 96), ("kind", 16))}
        key = layer["id"]
        need(re.fullmatch(r"[a-zA-Z0-9_-]+", key) and key not in ids, f"图层 ID 重复或无效 {key}")
        ids.add(key)
        layer["group"] = string(raw.get("group", ""), "group", 250, False)
        if layer["group"]:
            parts = [s.strip() for s in layer["group"].split("/")]
            need(all(parts), "组路径不能含空的组名")
            layer["group"] = "/".join(parts)
        for pos, dim in (("x", "width"), ("y", "height")):
            layer[pos] = integer(raw.get(pos), pos, 0, job[dim]-1)
            layer[dim] = integer(raw.get(dim), dim, 1, job[dim]-layer[pos])
        kind = layer["kind"]
        need(kind in ("image", "text", "shape"), "kind 必须是 image、text 或 shape")
        old = by_id.get(key, {})
        if kind == "image":
            layer["prompt"] = string(raw.get("prompt", ""), "prompt", 16000, False)
            layer["requireAlpha"] = raw.get("requireAlpha", False)
            need(type(layer["requireAlpha"]) is bool, "requireAlpha 必须是布尔值")
            changed = style_changed or any(old.get(k) != layer[k] for k in ("kind", "width", "height", "prompt", "requireAlpha"))
            layer["versions"] = old.get("versions", [])
            layer["planVersion"] = old.get("planVersion", 0) + int(changed)
            layer["status"] = "planned" if changed else old["status"]
            if not changed and old.get("approvedVersion"):
                layer["approvedVersion"] = old["approvedVersion"]
        else:
            color = raw.get("color", "#FFFFFF")
            need(isinstance(color, str) and re.fullmatch(r"#[\da-fA-F]{6}", color), "color 使用 #RRGGBB")
            layer.update(color=color, status="approved", versions=[])
            if kind == "text":
                layer["text"] = string(raw.get("text"), "text", 2048)
                need(not any(c in layer["text"] for c in "\r\n\0"), "每个文字层需要一行独立文字")
                layer["size"] = integer(raw.get("size", 24), "size", 1, 2048)
                from render_psd import text_bitmap
                text_bitmap(layer)  # Fail before accepting a plan that will clip paid artwork later.
        layers.append(layer)
    job.update(layers=layers, styleGuide=style, references=refs, layoutNotes=notes)


def target(job, args):
    layer = next((x for x in job["layers"] if x["id"] == args.get("layerId")), None)
    need(layer is not None and layer["kind"] == "image", "找不到指定的绘画图层")
    return layer


def submit(root, job, args):
    from PIL import Image
    layer = target(job, args)
    source = source_file(args.get("sourcePath"))
    with Image.open(source) as image:
        need(image.format == "PNG", "独立素材需要 PNG")
        need(image.width * image.height <= 64_000_000, "单张素材超过 6400 万像素")
        alpha = image.convert("RGBA").getchannel("A").getextrema()
        need(alpha[1] > 0, "素材完全透明")
        need(not layer["requireAlpha"] or alpha[0] < 255, "该层要求真实透明像素，请去除底色后再提交")
    versions = layer["versions"]
    version = len(versions) + 1
    # Distinct subdirectory for each file. Do not overwrite an older accepted asset,
    # including when a layer is removed and later planned again with the same ID.
    assetdir = root / "assets"
    assetdir.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=assetdir, prefix=f"{layer['id']}-v{version}-", suffix=".png", delete=False) as fp, source.open("rb") as inp:
        shutil.copyfileobj(inp, fp)
    versions.append({"version": version, "planVersion": layer["planVersion"], "path": fp.name, "decision": "pending", "reason": "",
                     "nodeId": args.get("nodeId", ""), "taskId": args.get("taskId", ""), "requestId": args["requestId"]})
    layer["status"] = "pending"
    layer.pop("approvedVersion", None)


def review(job, args):
    layer = target(job, args)
    latest = layer["versions"][-1] if layer["versions"] else {}
    need(latest and latest["version"] == args.get("version") and layer["planVersion"] == latest["planVersion"], "版本已变化，请审核当前版本")
    decision = args.get("decision")
    need(layer["status"] == "pending" or (layer["status"] == "approved" and decision == "reject"),
         "当前状态不能再次审核，要重画请提交新版本")
    need(decision in ("approve", "reject"), "decision 必须是 approve 或 reject")
    reason = string(args.get("reason", ""), "reason", 16000, decision == "reject")
    latest.setdefault("reviews", []).append({"decision": decision, "reason": reason, "requestId": args["requestId"]})
    latest.update(decision=decision, reason=reason)
    layer["status"] = "approved" if decision == "approve" else "rejected"
    if decision == "approve":
        layer["approvedVersion"] = latest["version"]
    else:
        layer.pop("approvedVersion", None)


def perform(root, action, args):
    from render_psd import render
    root = Path(root).resolve()
    if action == "init":
        root.mkdir(parents=True, exist_ok=True)
    need(root.is_dir(), "作业目录不存在")
    with job_lock(root):
        file = root / "job.json"
        reply = {"ok": True, "workdir": str(root)}
        digest = hashlib.sha256(json.dumps([action, args], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        if action == "init":
            if file.exists():
                job = json.loads(file.read_text(encoding="utf-8"))
                need(job.get("_init") == digest, "该目录中已有其他作业")
            else:
                job = init_job(root, args)
                job["_init"] = digest
                atomic_json(file, job)
        else:
            need(file.is_file(), "找不到 job.json")
            job = json.loads(file.read_text(encoding="utf-8"))
            if "expectedRevision" in args:
                need(args["expectedRevision"] == job["revision"] or
                     job["_receipts"].get(args.get("requestId")) == digest, "作业已更新，请读取新版本")
            if action in ("submit", "review", "plan"):
                request = args.get("requestId")
                if request or action != "plan":
                    string(request, "requestId", 256)
                previous = job["_receipts"].get(request)
                need(not previous or previous == digest, "requestId 已用于不同的操作")
                if not previous:
                    if action == "plan":
                        plan(job, args)
                    elif action == "submit":
                        submit(root, job, args)
                    else:
                        review(job, args)
                    if request:
                        job["_receipts"][request] = digest
                    for field in ("previewPath", "previewRevision", "psdPath", "exportRevision"):
                        job.pop(field, None)
                    job["revision"] += 1
                    atomic_json(file, job)
            elif action in ("preview", "export"):
                need(job["layers"], "请先提交分层计划")
                export = action == "export"
                if export:
                    pending = [x["name"] for x in job["layers"] if x["status"] != "approved"]
                    need(not pending, "以下素材尚未通过审核：" + "、".join(pending))
                out = root / ("exports" if export else "previews") / f"r{job['revision']}"
                out.mkdir(parents=True, exist_ok=True)
                png, psd = out/"preview.png", out/"design.psd"
                if not png.is_file() or (export and not psd.is_file()):
                    with tempfile.TemporaryDirectory(dir=out) as tmp:
                        temp = Path(tmp)
                        render(job, temp/"preview.png", temp/"design.psd" if export else None)
                        if export:
                            os.replace(temp/"design.psd", psd)
                        os.replace(temp/"preview.png", png)
                reply["previewPath"] = str(png)
                if export:
                    reply["psdPath"] = str(psd)
                # The same paths are accessible after another client polls "get".
                job["previewPath"] = str(png)
                job["previewRevision"] = job["revision"]
                if export:
                    job["psdPath"] = str(psd)
                    job["exportRevision"] = job["revision"]
                atomic_json(file, job)
            else:
                need(action == "get", "不支持的操作")
        for field, rev in (("previewPath", "previewRevision"), ("psdPath", "exportRevision")):
            if job.get(rev) == job["revision"] and Path(job[field]).is_file():
                reply[field] = job[field]
        reply["job"] = {k: v for k, v in job.items() if not k.startswith("_")}
        return reply


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("init", "get", "plan", "submit", "review", "preview", "export"))
    parser.add_argument("--workdir", required=True)
    opts = parser.parse_args()
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig") or "{}")
        need(isinstance(payload, dict), "输入必须是 JSON 对象")
        result = perform(opts.workdir, opts.action, payload)
    except Exception as error:
        result = {"ok": False, "error": str(error)}
    sys.stdout.buffer.write((json.dumps(result, ensure_ascii=False) + "\n").encode())
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

"""Link the three downloaded image families without copying model weights."""
import json
import os
import shutil
import sys
import zipfile
from pathlib import Path


QUANTS = ["q4", "q5", "q3", "q6", "q2", "q8", "bf16", "f16"]


def normalize(name):
    return name.lower().replace("_", "-").replace(" ", "-")


def choose(files, names, include=(), exclude=(), suffix=None):
    for name in names:
        matches = [p for p in files if p.name.lower() == name.lower()]
        if len(matches) > 1:
            raise ValueError(f"存在多个同名文件，请选择更具体的模型目录：{name}")
        if matches:
            return str(matches[0])
    # Fall back to keyword matching so renamed downloads (extra tags such as
    # "Uncensored", other quant suffixes) are still found.
    if include:
        candidates = [p for p in files if (suffix is None or p.suffix.lower() == suffix)
                      and all(k in normalize(p.name) for k in include)
                      and not any(k in normalize(p.name) for k in exclude)]
        for quant in QUANTS:
            matches = [p for p in candidates if f"-{quant}" in normalize(p.stem)]
            if len(matches) > 1:
                raise ValueError("存在多个可用模型文件，请选择更具体的模型目录：" + " / ".join(str(p) for p in matches))
            if matches:
                return str(matches[0])
        if len(candidates) == 1:
            return str(candidates[0])
        if candidates:
            raise ValueError("存在多个可用模型文件，请选择更具体的模型目录：" + " / ".join(str(p) for p in candidates))
    raise ValueError("缺少模型文件：" + " / ".join(names))


def moss_compat(data):
    text = data.decode("utf-8")
    text = text.replace("    storage,\n", "")
    text = text.replace("from .model import MOSSImageTransformer", "try:\n    from comfy import storage\nexcept ImportError:\n    storage = None\n\nfrom .model import MOSSImageTransformer")
    text = text.replace("offload_device=offload, fast_disk=storage.state_dict_fast_disk(state)",
                        'offload_device=offload, **({"fast_disk": storage.state_dict_fast_disk(state)} if storage is not None else {})')
    text = text.replace('    config = model_config(state)', '    state = {k: v for k, v in state.items() if not k.endswith(".comfy_attention.config")}\n    config = model_config(state)')
    return text.encode("utf-8")


def moss_model_compat(data):
    # The downloaded Comfy weights fuse Q/K/V, including their quantization
    # metadata. Keep that linear layer intact instead of splitting quantized data.
    text = data.decode("utf-8")
    text = text.replace('for name in ("q", "k", "v", "o")', 'for name in ("o",)')
    text = text.replace('        self.proj["ffn_up_gate"] =', '        self.proj["qkv"] = operations.Linear(dim, 3 * dim, bias=False, device=device, dtype=dtype)\n        self.proj["ffn_up_gate"] =')
    text = text.replace('dtype = self.proj["q"].weight.dtype', 'dtype = self.proj["qkv"].weight.dtype')
    text = text.replace('        q = self.q_norm(self.proj["q"](y).unflatten(-1, (self.heads, -1))).flatten(2)', '        q, k, v = self.proj["qkv"](y).chunk(3, -1)\n        q = self.q_norm(q.unflatten(-1, (self.heads, -1))).flatten(2)')
    text = text.replace('self.proj["k"](y).unflatten', 'k.unflatten')
    text = text.replace('self.proj["v"](y), rope', 'v, rope')
    return text.encode("utf-8")


def extract(archive, destination, prefix=""):
    with zipfile.ZipFile(archive) as z:
        for entry in z.infolist():
            if not entry.filename.startswith(prefix) or entry.is_dir():
                continue
            relative = Path(entry.filename[len(prefix):])
            target = (destination / relative).resolve()
            if not target.is_relative_to(destination.resolve()):
                raise ValueError("压缩包包含无效路径")
            target.parent.mkdir(parents=True, exist_ok=True)
            if prefix and relative.name in ("loaders.py", "model.py"):
                original = z.read(entry)
                compatible = (moss_compat if relative.name == "loaders.py" else moss_model_compat)(original)
                if target.exists() and target.read_bytes() not in (original, compatible):
                    raise ValueError(f"MOSS 加载器已有其他修改，请先检查：{target}")
                target.write_bytes(compatible)
                continue
            if target.exists():
                if target.stat().st_size != entry.file_size:
                    raise ValueError(f"组件已存在且版本不同，请先检查：{target}")
                continue
            temporary = target.with_suffix(target.suffix + ".partial")
            with z.open(entry) as source, temporary.open("wb") as output:
                shutil.copyfileobj(source, output)
            temporary.replace(target)


def setup(source, package):
    source, package = Path(source).resolve(strict=True), Path(package).resolve(strict=True)
    if not (package / "ComfyUI/main.py").is_file():
        raise ValueError("请先关联已有 ComfyUI 模型包")
    aliases = source / ".canvas-local-models"
    files = [p for p in source.rglob("*") if p.is_file() and not p.is_relative_to(aliases)]
    qwen_diffusion = choose(files, ["qwen-image-2.1-UC-Q4_K_M.gguf", "qwen-image-2.1-UC-Q5_K_M.gguf", "qwen-image-2.1-Q6_K.gguf", "qwen-image-2.1-Q8_0.gguf"],
                            include=("qwen-image-2.1",), exclude=("turbo", "mmproj", "vae"), suffix=".gguf")
    qwen_root = Path(qwen_diffusion).parent.parent
    qwen_files = [p for p in files if p.is_relative_to(qwen_root)]
    turbo_diffusion = choose(files, [f"Qwen-Image-2.1-Turbo-AD-{q}.gguf" for q in ["Q4_K", "Q5_K", "Q3_K", "Q6_K", "Q2_K"]] + ["Qwen-Image-2.1-Turbo-Q8_0.gguf", "Qwen-Image-2.1-Turbo-BF16.gguf"],
                             include=("qwen-image-2.1-turbo",), exclude=("abliterated", "mmproj", "vae"), suffix=".gguf")
    turbo_root = Path(turbo_diffusion).parent.parent
    turbo_files = [p for p in files if p.is_relative_to(turbo_root)]
    moss_diffusion = choose(files, ["moss_image_sft_int8_convrot.safetensors", "moss_image_sft_bf16.safetensors", "moss_image_base_int8_convrot.safetensors", "moss_image_base_bf16.safetensors"])
    moss_root = Path(moss_diffusion).parent.parent
    moss_files = [p for p in files if p.is_relative_to(moss_root)]
    models = [
        dict(id="qwen-image-2.1", label="Qwen Image 2.1", diffusion=qwen_diffusion,
             encoder=choose(qwen_files, ["qwen3vl_8b_int8_convrot.safetensors", "qwen3vl_8b_bf16.safetensors"]),
             vae=choose(qwen_files, ["qwen_image_2.1_vae_bf16.safetensors"])),
        dict(id="qwen-image-2.1-turbo", label="Qwen Image 2.1 Turbo", diffusion=turbo_diffusion,
             encoder=choose(turbo_files, [f"Qwen-Image-2.1-Turbo-Abliterated-Uncensored-AD-{q}.gguf" for q in ["Q4_K", "Q5_K", "Q3_K", "Q6_K", "Q2_K"]] + ["Qwen-Image-2.1-Turbo-Abliterated-Uncensored-Q8_0.gguf", "Qwen-Image-2.1-Turbo-Abliterated-Uncensored-BF16.gguf"],
                            include=("turbo", "abliterated"), exclude=("mmproj",), suffix=".gguf"),
             vision=choose(turbo_files, ["mmproj-Qwen-Image-2.1-Turbo-Abliterated-Uncensored-F16.gguf", "mmproj-Qwen-Image-2.1-Turbo-Abliterated-Uncensored-BF16.gguf"],
                           include=("mmproj", "turbo"), suffix=".gguf"),
             vae=choose(turbo_files, ["qwen_image_2.1_vae_bf16.safetensors"])),
        dict(id="moss-image", label="MOSS Image", diffusion=moss_diffusion,
             encoder=choose(moss_files, ["qwen3.5_9b_int8_convrot.safetensors", "qwen3.5_9b_bf16.safetensors"]),
             vae=choose(moss_files, ["flux2-vae.safetensors"])),
    ]
    # The supplied sd-cli cannot open Unicode filenames. NTFS hard links keep the
    # weights on their source volume without duplicating tens of GB of data.
    for model in models[:2]:
        directory = aliases / "weights" / model["id"]
        directory.mkdir(parents=True, exist_ok=True)
        for role in ("diffusion", "encoder", "vae", "vision"):
            if role not in model:
                continue
            original = Path(model[role])
            alias = directory / (role + original.suffix)
            if alias.exists():
                if not alias.samefile(original):
                    raise ValueError(f"模型别名已指向其他文件，请先检查：{alias}")
            else:
                os.link(original, alias)
    runtime = package / "canvas-image-models"
    cli = runtime / "stable-diffusion"
    extract(choose(files, ["sd-master-1b0ba10-bin-win-cuda12-x64.zip"]), cli)
    extract(choose(files, ["cudart-sd-bin-win-cu12-x64.zip"]), cli)
    extract(choose(files, ["MOSS-Image-main.zip"]), package / "ComfyUI/custom_nodes/moss-image", "MOSS-Image-main/comfyui/moss-image/")
    if not (cli / "sd-cli.exe").is_file():
        raise ValueError("推理组件缺少 sd-cli.exe")
    paths = {"canvas_moss": {"base_path": str(moss_root), "is_default": True,
             "diffusion_models": "diffusion_models", "text_encoders": "text_encoders", "vae": "vae"}}
    (runtime / "extra-model-paths.json").write_text(json.dumps(paths, ensure_ascii=False), encoding="utf-8")
    manifest = dict(source=str(source), cli=str(cli / "sd-cli.exe"), models=models)
    temporary = runtime / "manifest.tmp"
    temporary.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(runtime / "manifest.json")
    return manifest


if __name__ == "__main__":
    print(json.dumps(setup(sys.argv[1], sys.argv[2]), ensure_ascii=False))

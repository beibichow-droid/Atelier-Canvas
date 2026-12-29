"""Compatibility and bounded GPU use for the pinned, cache-owned See-through plugin."""
import functools
import inspect
import json

import cv2
import numpy as np
import torch
from diffusers.hooks import apply_group_offloading
import comfy.model_management as mm

_budget_reserved = False
_budget_bytes = 0


def report(value, message):
    print('ATELIER_SEETHROUGH=' + json.dumps({'progress': value, 'message': message}, ensure_ascii=False), flush=True)


def reserve_desktop_memory():
    global _budget_bytes
    # ComfyUI's reserve-vram does not govern this plugin's direct Diffusers allocations.
    free, total = torch.cuda.mem_get_info()
    budget = min(total * 0.70, free - 1.5 * 1024 ** 3)
    if budget < 3 * 1024 ** 3:
        raise RuntimeError('可用显存不足，请先关闭其他本地模型，再运行角色分层。')
    torch.cuda.set_per_process_memory_fraction(budget / total)
    _budget_bytes = budget
    report(22, f'为桌面预留显存 · 推理预算 {budget / 1024 ** 3:.1f} GiB')


def prepare_pipeline(pipeline):
    def align_quant_state(module, _):
        # Diffusers 0.35 onloads param.data directly. NF4's scale tensors must
        # follow it too, otherwise bitsandbytes dereferences CPU data on CUDA.
        mm.throw_exception_if_processing_interrupted()
        module.weight.quant_state.to(module.weight.device)

    quantized = False
    for module in pipeline.unet.modules():
        if getattr(getattr(module, 'weight', None), 'quant_state', None) is not None:
            quantized = True
            module.register_forward_pre_hook(align_quant_state)
    # At 512, NF4's ~2.6GiB weights fit alongside chunked activations. Avoid
    # transferring every block for every step; keep VAE/depth offloading below.
    pipeline._atelier_resident_unet = quantized and hasattr(pipeline, 'trans_vae') and _budget_bytes >= 4 * 1024 ** 3
    if pipeline._atelier_resident_unet:
        pipeline.unet.to(mm.get_torch_device())
        report(24, '已启用 NF4 分层加速，保留桌面显存预算')
    else:
        # 0.35 supports this on models, not on DiffusionPipeline itself.
        apply_group_offloading(pipeline.unet, onload_device=mm.get_torch_device(),
                              offload_type='block_level', num_blocks_per_group=1, use_stream=False)
    apply_group_offloading(pipeline.vae, onload_device=mm.get_torch_device(),
                          offload_type='leaf_level', use_stream=False)
    pipeline.vae.enable_slicing()
    pipeline.vae.enable_tiling()
    for module in pipeline.unet.modules():
        if hasattr(module, 'set_chunk_feed_forward'):
            module.set_chunk_feed_forward(1, dim=0)
    pipeline._st_group_offload = True
    # Interrupt between blocks as well as steps; upstream only checks between nodes.
    def check_interrupt(*_):
        mm.throw_exception_if_processing_interrupted()
    models = [pipeline.unet, pipeline.vae.encoder, pipeline.vae.decoder]
    if hasattr(pipeline, 'trans_vae'):
        models.append(pipeline.trans_vae.decoder.model)
    for model in models:
        for block in [*getattr(model, 'down_blocks', []), getattr(model, 'mid_block', None), *getattr(model, 'up_blocks', [])]:
            if block is not None:
                block.register_forward_pre_hook(check_interrupt)
    torch.cuda.empty_cache()


def wrap_loader(original):
    signature = inspect.signature(original)

    @functools.wraps(original)
    def load(*args, **kwargs):
        global _budget_reserved
        if not _budget_reserved:
            reserve_desktop_memory()
            _budget_reserved = True
        bound = signature.bind(*args, **kwargs)
        offload = bound.arguments.get('group_offload', False)
        bound.arguments['group_offload'] = False
        result = original(*bound.args, **bound.kwargs)
        if offload:
            prepare_pipeline(result[0])
        return result
    return load


def wrap_generation(original, model_arg, depth=False):
    signature = inspect.signature(original)

    @functools.wraps(original)
    def generate(*args, **kwargs):
        bound = signature.bind(*args, **kwargs)
        pipeline = bound.arguments[model_arg]
        scheduler = pipeline.scheduler
        step = scheduler.step
        set_timesteps = scheduler.set_timesteps
        phase, current, total, decoded = 0, 0, 1, 0
        start, span = (75, 15) if depth else (35, 20)
        label = '深度采样' if depth else '分层采样'

        def begin_steps(*a, **kw):
            nonlocal phase, current, total, decoded
            result = set_timesteps(*a, **kw)
            phase += 1
            current, decoded, total = 0, 0, len(scheduler.timesteps)
            report(min(90 if depth else 75, start + (phase - 1) * span), f'{label} · 第 {phase} 轮 · 0/{total}')
            return result

        def progress_step(*a, **kw):
            nonlocal current
            mm.throw_exception_if_processing_interrupted()
            result = step(*a, **kw)
            current += 1
            value = min(90 if depth else 75, start + (phase - 1) * span + span * current // max(total, 1))
            report(value, f'{label} · 第 {phase} 轮 · {current}/{total}')
            return result

        def decode_progress(*_):
            nonlocal decoded
            mm.throw_exception_if_processing_interrupted()
            decoded += 1
            report(min(75, start + phase * span), f'解码透明图层 · 第 {phase} 轮 · {decoded}')

        scheduler.step, scheduler.set_timesteps = progress_step, begin_steps
        handle = pipeline.trans_vae.decoder.register_forward_pre_hook(decode_progress) if not depth else None
        resident = getattr(pipeline, '_atelier_resident_unet', False) is True
        try:
            mm.throw_exception_if_processing_interrupted()
            if resident:
                pipeline.unet.to(mm.get_torch_device())
            report(start, f'{label} · 准备图像与模型')
            result = original(*args, **kwargs)
            if depth:
                layers = bound.arguments['layers']
                result[0]._atelier_source = (layers.input_img, layers.pad_size, layers.pad_pos)
            return result
        except torch.OutOfMemoryError as error:
            raise RuntimeError('角色分层达到显存预算，已停止以保留桌面运行空间。请改用 512 分辨率，或关闭其他占用显存的程序后重试。') from error
        finally:
            scheduler.step, scheduler.set_timesteps = step, set_timesteps
            if handle is not None:
                handle.remove()
            if resident:
                pipeline.unet.to('cpu')
                torch.cuda.empty_cache()
    return generate


def restore_visible_details(parts, source, pad_size, pad_pos, resolution):
    # Restore original coordinates on CPU; inference and its VRAM budget stay unchanged.
    source_h, source_w = source.shape[:2]
    count = len(parts['tag2pinfo'])
    factor = min(1.0, 2048 / max(source_w, source_h),
                 (64 * 1024 ** 2 / max(1, source_w * source_h * count)) ** 0.5)
    width, height = max(1, int(source_w * factor)), max(1, int(source_h * factor))
    target = cv2.resize(source[..., :3], (width, height), interpolation=cv2.INTER_AREA).astype(np.float32)
    sx, sy = width / source_w, height / source_h
    qx, qy = pad_size[0] / resolution * sx, pad_size[1] / resolution * sy
    for tag, part in list(parts['tag2pinfo'].items()):
        mm.throw_exception_if_processing_interrupted()
        x1, y1, x2, y2 = part['xyxy']
        left, top = max(0, int(np.floor(x1 * qx - pad_pos[0] * sx - 1))), max(0, int(np.floor(y1 * qy - pad_pos[1] * sy - 1)))
        right, bottom = min(width, int(np.ceil(x2 * qx - pad_pos[0] * sx + 1))), min(height, int(np.ceil(y2 * qy - pad_pos[1] * sy + 1)))
        if right <= left or bottom <= top:
            del parts['tag2pinfo'][tag]
            continue
        transform = np.array([[qx, 0, (x1 + 0.5) * qx - 0.5 - pad_pos[0] * sx - left],
                              [0, qy, (y1 + 0.5) * qy - 0.5 - pad_pos[1] * sy - top]], dtype=np.float32)
        pixels = part['img'].astype(np.float32)
        pixels[..., :3] *= pixels[..., 3:] / 255
        pixels = cv2.warpAffine(pixels, transform, (right - left, bottom - top))
        pixels[..., :3] = np.divide(pixels[..., :3] * 255, pixels[..., 3:],
                                    out=np.zeros_like(pixels[..., :3]), where=pixels[..., 3:] > 0)
        part['img'] = np.clip(np.rint(pixels), 0, 255).astype(np.uint8)
        part['xyxy'] = [left, top, right, bottom]
        if 'depth' in part:
            part['depth'] = cv2.warpAffine(part['depth'], transform, (right - left, bottom - top), borderValue=255)

    # Match the save node's exact ordering, including equal-depth ties.
    front = list(reversed(sorted(parts['tag2pinfo'].values(), key=lambda p: p.get('depth_median', 1), reverse=True)))
    # Project the source residual onto each layer's visible contribution. Bounded
    # passes handle RGB clipping without changing alpha or adding a cover layer.
    for _ in range(4):
        transmission = np.ones((height, width), dtype=np.float32)
        composite = np.zeros((height, width, 3), dtype=np.float32)
        denominator = np.zeros((height, width), dtype=np.float32)
        for part in front:
            x1, y1, x2, y2 = part['xyxy']
            area = np.s_[y1:y2, x1:x2]
            alpha = part['img'][..., 3].astype(np.float32) / 255
            weight = alpha * transmission[area]
            composite[area] += weight[..., None] * part['img'][..., :3]
            denominator[area] += weight * weight
            transmission[area] *= 1 - alpha
        residual = (target * (1 - transmission[..., None]) - composite) / np.maximum(denominator[..., None], 1e-6)
        transmission.fill(1)
        for part in front:
            mm.throw_exception_if_processing_interrupted()
            x1, y1, x2, y2 = part['xyxy']
            area = np.s_[y1:y2, x1:x2]
            alpha = part['img'][..., 3].astype(np.float32) / 255
            weight = alpha * transmission[area]
            # A fully hidden pixel has zero weight: keep its generated inpainting intact.
            part['img'][..., :3] = np.clip(np.rint(part['img'][..., :3] + residual[area] * weight[..., None]), 0, 255).astype(np.uint8)
            transmission[area] *= 1 - alpha
    parts['frame_size'] = (height, width)


def wrap_postprocess(original, blend):
    signature = inspect.signature(original)

    @functools.wraps(original)
    def process(*args, **kwargs):
        layers = signature.bind(*args, **kwargs).arguments['layers_depth']
        parts, _ = original(*args, **kwargs)
        report(92, '按原图还原可见细节，保留遮挡处补全')
        restore_visible_details(parts, *layers._atelier_source, layers.resolution)
        ordered = sorted(parts['tag2pinfo'].values(), key=lambda p: p.get('depth_median', 1), reverse=True)
        preview = blend([{'img': p['img'], 'xyxy': p['xyxy']} for p in ordered],
                        final_size=parts['frame_size'], premultiplied=False)
        height, width = preview.shape[:2]
        scale = min(1, 512 / max(width, height))
        preview = cv2.resize(preview[..., :3], (max(1, int(width * scale)), max(1, int(height * scale))))
        return parts, torch.from_numpy(preview.astype(np.float32) / 255).unsqueeze(0)
    return process


def install(nodes):
    for name in ['SeeThrough_LoadLayerDiffModel', 'SeeThrough_LoadDepthModel']:
        cls = nodes[name]
        cls.load_model = wrap_loader(cls.load_model)
    for name, argument, depth in [('SeeThrough_GenerateLayers', 'layerdiff_model', False),
                                  ('SeeThrough_GenerateDepth', 'depth_model', True)]:
        cls = nodes[name]
        cls.generate = wrap_generation(cls.generate, argument, depth)
    cls = nodes['SeeThrough_PostProcess']
    cls.process = wrap_postprocess(cls.process, nodes['img_alpha_blending'])

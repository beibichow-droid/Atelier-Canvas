"""Private ComfyUI nodes for Atelier's local upscale workflow."""
import json
import math
import torch
import torch.nn.functional as F
import comfy.utils
import comfy.model_management as mm
from comfy_extras.nodes_upscale_model import ImageUpscaleWithModel


def report(stage, value, total):
    print('ATELIER_UPSCALE=' + json.dumps(dict(stage=stage, value=value, total=total)), flush=True)


def dimensions(width, height, scale):
    if scale.endswith('MP'):
        budget = int(scale[:-2]) * 1024 ** 2
        align = lambda n: max(8, math.floor(n / 8 + .5) * 8)
        lo, hi = 0., math.sqrt(budget / (width * height)) * 2
        for _ in range(40):
            mid = (lo + hi) / 2
            if align(width * mid) * align(height * mid) <= budget:
                lo = mid
            else:
                hi = mid
        return align(width * lo), align(height * lo)
    return width * int(scale[:-1]), height * int(scale[:-1])


class AtelierUpscaleModel:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'upscale_model': ('UPSCALE_MODEL',), 'image': ('IMAGE',)}}
    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'upscale'
    CATEGORY = 'Atelier'

    def upscale(self, upscale_model, image):
        original = comfy.utils.PROGRESS_BAR_HOOK
        def progress(value, total, preview=None, *args, **kwargs):
            if original:
                original(value, total, preview, *args, **kwargs)
            report('upscale', value, total)
        comfy.utils.set_progress_bar_global_hook(progress)
        try:
            report('upscale', 0, 1)
            return (ImageUpscaleWithModel.execute(upscale_model, image)[0],)
        finally:
            comfy.utils.set_progress_bar_global_hook(original)


class AtelierUpscaleResize:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'image': ('IMAGE',), 'reference': ('IMAGE',), 'scale': (['1x', '2x', '3x', '4x', '1MP', '2MP', '4MP', '8MP', '16MP', '24MP', '32MP'],)}}
    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'resize'
    CATEGORY = 'Atelier'

    def resize(self, image, reference, scale):
        w, h = dimensions(reference.shape[2], reference.shape[1], scale)
        if w > 8192 or h > 8192 or w * h > 32 * 1024 ** 2:
            raise ValueError('Output exceeds 32MP / 8192 pixels per side')
        return (comfy.utils.common_upscale(image.movedim(-1, 1), w, h, 'lanczos', 'disabled').movedim(1, -1),)


def restore_strip(reference, generated, structure, detail_repair):
    if not structure:
        return generated
    # Keep source geometry and low frequencies. Transfer only small, spatially consistent
    # texture residuals; dissimilar edges are suppressed on BOTH images, not alpha blended.
    blur = lambda x: F.avg_pool2d(F.pad(x, (4, 4, 4, 4), mode='replicate'), 9, stride=1)
    ref_low, gen_low = blur(reference), blur(generated)
    edge = torch.maximum((reference - ref_low).abs().amax(1, keepdim=True), (generated - gen_low).abs().amax(1, keepdim=True))
    edge = F.max_pool2d(edge, 9, stride=1, padding=4)
    displacement = F.max_pool2d((reference - generated).abs().amax(1, keepdim=True), 9, stride=1, padding=4)
    threshold = (0.12, 0.085, 0.055)[structure - 1]
    safe = (1 - edge / threshold).clamp(0, 1) * (1 - displacement / 0.18).clamp(0, 1)
    residual = ((generated - gen_low) - (reference - ref_low)).clamp(-0.055, 0.055)
    return reference + residual * safe * (0.45 + detail_repair * 0.25)


class AtelierDetailRestore:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'reference': ('IMAGE',), 'generated': ('IMAGE',), 'structure': ('INT', {'default': 2, 'min': 0, 'max': 3}),
            'detail_repair': ('INT', {'default': 1, 'min': 0, 'max': 3}), 'detail': ('FLOAT', {'default': 0., 'min': 0., 'max': 1.}),
            'optimization': (['denoise', 'balanced', 'deblur', 'repair', 'fidelity', 'smart', 'poster'],)}}
    RETURN_TYPES = ('IMAGE',)
    FUNCTION = 'restore'
    CATEGORY = 'Atelier'

    def restore(self, reference, generated, structure, detail_repair, detail, optimization):
        # Tiled redraw rounds to multiples of eight; keep the requested output size.
        if reference.shape[1:3] != generated.shape[1:3]:
            generated = comfy.utils.common_upscale(generated.movedim(-1, 1), reference.shape[2], reference.shape[1], 'lanczos', 'disabled').movedim(1, -1)
        if reference.shape != generated.shape:
            raise ValueError('Reference and redraw dimensions must match')
        device = mm.get_torch_device()
        if device.type == 'cpu':
            raise RuntimeError('GPU is unavailable; refusing silent CPU inference')
        height = reference.shape[1]
        result = torch.empty_like(reference, device='cpu')
        # Bound GPU memory even for 32MP output; halo exceeds the combined filter radii.
        for y in range(0, height, 128):
            mm.throw_exception_if_processing_interrupted()
            lo, hi = max(0, y - 16), min(height, y + 128 + 16)
            ref = reference[:, lo:hi].movedim(-1, 1).to(device)
            gen = generated[:, lo:hi].movedim(-1, 1).to(device)
            out = restore_strip(ref, gen, structure, detail_repair)
            smooth = F.avg_pool2d(F.pad(out, (1, 1, 1, 1), mode='replicate'), 3, stride=1)
            if optimization == 'denoise':
                out = out + (smooth - out).clamp(-0.02, 0.02) * .3
            sharp = detail * .35 + (0.15 if optimization == 'deblur' else 0.)
            out = (out + (out - smooth).clamp(-0.08, 0.08) * sharp).clamp(0, 1)
            end = min(height, y + 128)
            result[:, y:end] = out[:, :, y-lo:end-lo].movedim(1, -1).cpu()
            report('restore', end, height)
        return (result,)


NODE_CLASS_MAPPINGS = {cls.__name__: cls for cls in [AtelierUpscaleModel, AtelierUpscaleResize, AtelierDetailRestore]}

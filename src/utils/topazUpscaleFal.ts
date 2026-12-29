/**
 * Topaz Labs 图片放大（Fal 新拆分端点）。
 * 旧统一入口 fal-ai/topaz/upscale/image 已拆成 precision / generative / creative / transparent。
 * 视频见 topazVideoUpscaleFal.ts。
 */

export const TOPAZ_IMAGE_PRECISION_API_PATH = 'topaz/upscale/image/precision';
export const TOPAZ_IMAGE_GENERATIVE_API_PATH = 'topaz/upscale/image/generative';
export const TOPAZ_IMAGE_CREATIVE_API_PATH = 'topaz/upscale/image/creative';
export const TOPAZ_IMAGE_TRANSPARENT_API_PATH = 'topaz/upscale/image/transparent';

export type TopazImageFamily = 'precision' | 'generative' | 'creative' | 'transparent';

export type TopazImageModelOption = {
    value: string;
    label: string;
    family: TopazImageFamily;
};

export const TOPAZ_IMAGE_MODEL_OPTIONS: TopazImageModelOption[] = [
    { value: 'Standard V2', label: '通用（Standard V2）', family: 'precision' },
    { value: 'High Fidelity V3', label: '高保真 V3（High Fidelity V3）', family: 'precision' },
    { value: 'High Fidelity V2', label: '高保真（High Fidelity V2）', family: 'precision' },
    { value: 'Low Resolution V2', label: '低分辨率（Low Resolution V2）', family: 'precision' },
    { value: 'CGI', label: '3D动画（CGI）', family: 'precision' },
    { value: 'Text Refine', label: '文本优化（Text Refine）', family: 'precision' },
    { value: 'Wonder 3.5', label: 'Wonder 3.5', family: 'generative' },
    { value: 'Wonder 3', label: 'Wonder 3', family: 'generative' },
    { value: 'Wonder 2', label: 'Wonder 2', family: 'generative' },
    { value: 'Wonder', label: '创意增强（Wonder）', family: 'generative' },
    { value: 'Recover 3', label: '恢复 3（Recover 3）', family: 'generative' },
    { value: 'Recovery V2', label: '恢复增强（Recovery V2）', family: 'generative' },
    { value: 'Recovery', label: '恢复（Recovery）', family: 'generative' },
    { value: 'Standard MAX', label: '标准MAX（Standard MAX）', family: 'generative' },
    { value: 'Redefine', label: '重定义（Redefine）', family: 'generative' },
    { value: 'Bloom 2', label: 'Bloom 2', family: 'creative' },
    { value: 'Bloom', label: 'Bloom', family: 'creative' },
    { value: 'Bloom Realism', label: 'Bloom 写实（Bloom Realism）', family: 'creative' },
    { value: 'Transparent', label: '透明图 4× PNG', family: 'transparent' },
];

export const TOPAZ_IMAGE_MODEL_GROUPS: Array<{ id: TopazImageFamily; label: string }> = [
    { id: 'precision', label: '精度放大' },
    { id: 'generative', label: '生成重建' },
    { id: 'creative', label: '创意增强' },
    { id: 'transparent', label: '透明通道' },
];

export const TOPAZ_IMAGE_FACTOR_CHOICES = [2, 4] as const;
export const TOPAZ_ENHANCEMENT_STRENGTHS = ['low', 'medium', 'high'] as const;
export type TopazEnhancementStrength = (typeof TOPAZ_ENHANCEMENT_STRENGTHS)[number];

const IMAGE_MODEL_SET = new Set(TOPAZ_IMAGE_MODEL_OPTIONS.map((item) => item.value));
const IMAGE_FAMILY_BY_MODEL = new Map(TOPAZ_IMAGE_MODEL_OPTIONS.map((item) => [item.value, item.family]));

const GENERATIVE_SUBJECT_DETECTION_MODELS = new Set(['Wonder 3', 'Recovery', 'Recovery V2']);
const WONDER_ENHANCEMENT_MODELS = new Set(['Wonder 3', 'Wonder 3.5']);

export function resolveTopazImageModel(value: unknown): string {
    const raw = String(value || '').trim();
    if (IMAGE_MODEL_SET.has(raw)) return raw;
    return 'Standard V2';
}

export function getTopazImageFamily(model: unknown): TopazImageFamily {
    return IMAGE_FAMILY_BY_MODEL.get(resolveTopazImageModel(model)) || 'precision';
}

export function resolveTopazImageApiPath(model: unknown): string {
    switch (getTopazImageFamily(model)) {
        case 'generative':
            return TOPAZ_IMAGE_GENERATIVE_API_PATH;
        case 'creative':
            return TOPAZ_IMAGE_CREATIVE_API_PATH;
        case 'transparent':
            return TOPAZ_IMAGE_TRANSPARENT_API_PATH;
        default:
            return TOPAZ_IMAGE_PRECISION_API_PATH;
    }
}

export function clampTopazImageUpscaleFactor(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 2;
    return Math.min(4, Math.max(1, n));
}

export function clampTopazBloomCreativity(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 5;
    return Math.min(9, Math.max(1, Math.round(n)));
}

export function normalizeTopazEnhancementStrength(value: unknown): TopazEnhancementStrength | undefined {
    const raw = String(value || '').trim().toLowerCase();
    if (raw === 'low' || raw === 'medium' || raw === 'high') return raw;
    return undefined;
}

export function normalizeTopazOutputFormat(value: unknown, family: TopazImageFamily): 'jpeg' | 'png' {
    if (family === 'transparent') return 'png';
    const raw = String(value || '').trim().toLowerCase();
    return raw === 'png' ? 'png' : 'jpeg';
}

export function buildTopazImageUpscaleInput(options: {
    imageUrl: string;
    model?: unknown;
    upscaleFactor?: unknown;
    outputFormat?: unknown;
    bloomCreativity?: unknown;
    colorPreservation?: unknown;
    redefinePrompt?: unknown;
    enhancementStrength?: unknown;
    faceEnhancement?: boolean;
}): Record<string, unknown> {
    const model = resolveTopazImageModel(options.model);
    const family = getTopazImageFamily(model);
    const outputFormat = normalizeTopazOutputFormat(options.outputFormat, family);

    if (family === 'transparent') {
        return {
            image_url: options.imageUrl,
            output_format: 'png',
        };
    }

    const body: Record<string, unknown> = {
        image_url: options.imageUrl,
        model,
        upscale_factor: clampTopazImageUpscaleFactor(options.upscaleFactor),
        output_format: outputFormat,
    };

    if (family === 'creative') {
        if (model === 'Bloom 2') {
            body.creativity = clampTopazBloomCreativity(options.bloomCreativity);
            if (options.colorPreservation === true) body.color_preservation = true;
            if (options.colorPreservation === false) body.color_preservation = false;
        }
        return body;
    }

    body.face_enhancement = options.faceEnhancement !== false;
    if (body.face_enhancement) {
        body.face_enhancement_strength = 0.8;
    }

    if (family === 'precision' || GENERATIVE_SUBJECT_DETECTION_MODELS.has(model)) {
        body.subject_detection = 'All';
    }

    if (family === 'generative' && WONDER_ENHANCEMENT_MODELS.has(model)) {
        const strength = normalizeTopazEnhancementStrength(options.enhancementStrength);
        if (strength) body.enhancement_strength = strength;
    }

    if (model === 'Redefine') {
        const prompt = String(options.redefinePrompt || '').trim();
        if (prompt) body.prompt = prompt.slice(0, 1024);
    }

    return body;
}

export {
    buildTopazVideoUpscaleInput,
    clampTopazAstraCreativity,
    getTopazVideoFamily,
    resolveTopazVideoApiPath,
    resolveTopazVideoModel,
    TOPAZ_VIDEO_CREATIVE_API_PATH,
    TOPAZ_VIDEO_DENOISE_API_PATH,
    TOPAZ_VIDEO_GENERATIVE_API_PATH,
    TOPAZ_VIDEO_MODEL_GROUPS,
    TOPAZ_VIDEO_MODEL_OPTIONS,
    TOPAZ_VIDEO_PRECISION_API_PATH,
} from './topazVideoUpscaleFal';

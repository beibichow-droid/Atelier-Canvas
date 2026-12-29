import type { ApiConfig } from './api.types';

export const FLOW_WEB_IMAGE = 'flow-web:image';
export const FLOW_WEB_VIDEO = 'flow-web:video';
export const FLOW_WEB_IMAGE_3 = 'flow-web:image-3';
export const FLOW_IMAGE_RESOLUTIONS = ['1K', '2K', '4K'] as const;
// Nano Banana 3 下载菜单另提供 8K（高清重塑），与 4K 同属生成后的放大令牌。
export const FLOW_IMAGE_RESOLUTIONS_8K = ['1K', '2K', '4K', '8K'] as const;
export type FlowImageSize = '1K' | '2K' | '4K' | '8K';
export const FLOW_THINKING_LEVELS = ['low', 'medium', 'high'] as const;
export type FlowThinkingLevel = typeof FLOW_THINKING_LEVELS[number];
type FlowImageModel = { id: string; label: string; resolutions?: readonly FlowImageSize[]; thinking?: boolean };
export const FLOW_IMAGE_MODELS: readonly FlowImageModel[] = [
    // 新版 Flow 设置面板中 Nano Banana 2.1 提供「思考等级」低 / 中 / 高（无 1K / 2K 选项）。
    { id: FLOW_WEB_IMAGE, label: 'Nano Banana 2.1', thinking: true },
    { id: 'flow-web:image-lite', label: 'Nano Banana 2 Lite' },
    { id: 'flow-web:image-pro', label: 'Nano Banana Pro' },
    // 设置面板只有 1K / 2K 和「思考等级」低 / 中 / 高；4K / 8K 是成品下载菜单里的高清重塑。
    { id: FLOW_WEB_IMAGE_3, label: 'Nano Banana 3', resolutions: FLOW_IMAGE_RESOLUTIONS_8K, thinking: true },
];
// Flow 设置面板里的比例下拉，顺序同画布比例图例：横向从宽到方，再到竖向。
export const FLOW_RATIOS: readonly string[] = ['8:1', '4:1', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '1:4', '1:8'];

/** Flow 不接受 Auto：按原图宽高选最接近的 Flow 比例。 */
export function nearestFlowRatio(width: number, height: number): string {
    if (!(width > 0 && height > 0)) return '1:1';
    const target = Math.log(width / height);
    let best = '1:1', diff = Infinity;
    for (const ratio of FLOW_RATIOS) {
        const [a, b] = ratio.split(':').map(Number);
        const d = Math.abs(Math.log(a / b) - target);
        if (d < diff) { diff = d; best = ratio; }
    }
    return best;
}

export const flowImageModel = (id: unknown) => FLOW_IMAGE_MODELS.find(model => model.id === id);
export const flowImageResolutions = (id: unknown): readonly FlowImageSize[] => flowImageModel(id)?.resolutions ?? FLOW_IMAGE_RESOLUTIONS;
export const flowImageThinking = (id: unknown) => flowImageModel(id)?.thinking === true;

export function flowImageOptions(id: string, settings?: { ratio?: string; resolution?: string; reasoningEffort?: unknown }) {
    const model = flowImageModel(id);
    if (!model) return undefined;
    const sizes = model.resolutions ?? FLOW_IMAGE_RESOLUTIONS;
    return {
        model: model.label,
        ratio: FLOW_RATIOS.find(r => r === settings?.ratio) ?? '16:9',
        size: sizes.find(size => size === settings?.resolution?.toUpperCase()) ?? '1K',
        ...(model.thinking ? { thinking: FLOW_THINKING_LEVELS.find(level => level === settings?.reasoningEffort) ?? 'high' } : {}),
    };
}

const omniDurations = Array.from({ length: 13 }, (_, i) => `${i + 3}s`);
export const FLOW_VIDEO_MODELS = [
    { id: FLOW_WEB_VIDEO, label: 'Omni 1.2 Flash', durations: omniDurations, resolutions: ['360p', '720p', '1080p'] },
    { id: 'flow-web:video-veo-lite', label: 'Veo 3.1 - Lite', durations: ['4s', '6s', '8s'], resolutions: ['720p', '1080p'] },
];
export const FLOW_VIDEO_RATIOS = ['16:9', '9:16'];
export const flowVideoModel = (id: unknown) => FLOW_VIDEO_MODELS.find(model => model.id === id);

export function flowVideoOptions(id: string, settings: Record<string, unknown> = {}) {
    const model = flowVideoModel(id);
    if (!model) return undefined;
    const duration = String(settings.duration ?? '').replace(/s?$/, 's');
    return {
        model: model.label,
        duration: model.durations.includes(duration) ? duration : '8s',
        resolution: model.resolutions.find(r => r === String(settings.resolution).toLowerCase()) ?? '720p',
        ratio: FLOW_VIDEO_RATIOS.find(r => r === settings.ratio) ?? '16:9',
        frames: settings.veoFramesMode === true,
    };
}

export function isFlowWebModel(id: unknown): boolean {
    return !!flowVideoModel(id) || !!flowImageModel(id);
}

export const FLOW_WEB_MODELS: ApiConfig[] = [
    ...FLOW_IMAGE_MODELS.map(({ id, label }) => ({ id, provider: label, modelName: id, type: 'Image' as const, key: '', url: '' })),
    ...FLOW_VIDEO_MODELS.map(({ id, label, durations, resolutions }) => ({ id, provider: label, modelName: id, type: 'Video' as const, key: '', url: '', ratios: FLOW_VIDEO_RATIOS, durations, resolutions })),
];

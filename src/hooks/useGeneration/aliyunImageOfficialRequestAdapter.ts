import { getOfficialImageConfig, isAliyunUnifiedImageModel, normalizeAliyunImageBaseUrl } from '../../config/officialImageModels';

/** Qwen 3.0 / 2.1 and Wan 2.7 share the synchronous DashScope multimodal protocol. */
export function buildAliyunImageOfficialRequest(params: {
    currentModel: string; baseUrl: string; prompt: string; ratio: string; resolution: string; images: string[];
}) {
    const config = getOfficialImageConfig(params.currentModel);
    if (!config || !isAliyunUnifiedImageModel(params.currentModel)) throw new Error('不支持的阿里官方图像模型');
    const isQwen = config.modelName.startsWith('qwen-');
    const maxRefs = isQwen ? config.modelName.startsWith('qwen-image-3.') ? 3 : 10 : 9;
    if (params.images.length > maxRefs) throw new Error(`${config.provider} 最多支持 ${maxRefs} 张参考图`);
    if (params.resolution === '4K' && (config.modelName !== 'wan2.7-image-pro' || params.images.length)) {
        throw new Error('仅 Wan 2.7 Image Pro 文生图支持 4K；请改用 1K 或 2K');
    }
    const resolution = config.resolutions?.includes(params.resolution) ? params.resolution : 'Auto';
    const ratio = config.ratios?.includes(params.ratio) ? params.ratio : 'Auto';
    const parameters: Record<string, unknown> = { n: 1, watermark: false };
    if (ratio !== 'Auto') {
        const [w, h] = ratio.split(':').map(Number);
        const edge = resolution === '4K' ? 4096 : resolution === '1K' ? 1024 : 2048;
        // Round down so the pixel product never exceeds the official area limit.
        parameters.size = `${Math.floor(edge * Math.sqrt(w / h) / 16) * 16}*${Math.floor(edge / Math.sqrt(w / h) / 16) * 16}`;
    } else if (resolution !== 'Auto') {
        parameters.size = isQwen ? resolution === '1K' ? '1024*1024' : '2048*2048' : resolution;
    }
    return {
        endpoint: `${normalizeAliyunImageBaseUrl(params.baseUrl)}/api/v1/services/aigc/multimodal-generation/generation`,
        payload: {
            model: config.modelName,
            input: { messages: [{ role: 'user', content: [...params.images.map(image => ({ image })), { text: params.prompt }] }] },
            parameters,
        },
    };
}

export function extractAliyunImageUrls(result: unknown): string[] {
    const output = (result as { output?: { choices?: Array<{ message?: { content?: Array<{ image?: string }> } }> } })?.output;
    return (output?.choices || []).flatMap(choice => (choice.message?.content || [])
        .map(part => part.image).filter((image): image is string => typeof image === 'string' && !!image));
}

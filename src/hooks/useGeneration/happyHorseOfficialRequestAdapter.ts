import { HAPPYHORSE_OFFICIAL_RATIOS } from '../../utils/aliyunVideoOfficial';

/** 百炼 HappyHorse 1.1：三个入口分别遵守文生、首帧和参考图协议。 */
export function buildHappyHorseOfficialPayload(opts: {
    modelId: string;
    prompt: string;
    imageUrls?: string[];
    videoUrls?: string[];
    audioUrls?: string[];
    resolution: string;
    duration: string;
    ratio: string;
    seed?: number;
}): Record<string, unknown> {
    const model = opts.modelId.replace(/-official$/, '');
    const images = opts.imageUrls || [];
    if (opts.videoUrls?.length || opts.audioUrls?.length) throw new Error('HappyHorse 1.1 仅支持文本和图片输入');
    const isFirstFrame = model.endsWith('-i2v');
    const isReference = model.endsWith('-r2v');
    if (isFirstFrame && images.length !== 1) throw new Error('HappyHorse 1.1 首帧模型需要且只支持 1 张图片');
    if (isReference && (images.length < 1 || images.length > 9)) throw new Error('HappyHorse 1.1 参考模型需要 1～9 张图片');
    if (!isFirstFrame && !isReference && images.length) throw new Error('请选择 HappyHorse 1.1 首帧或参考模型使用图片');
    const prompt = isReference ? opts.prompt.replace(/(?:@?(?:图片|图像)|@Image)\s*(\d+)/gi, '[Image $1]') : opts.prompt;
    if (!isFirstFrame && !prompt.trim()) throw new Error('请填写 HappyHorse 视频提示词');
    return {
        model,
        input: {
            ...(prompt ? { prompt } : {}),
            ...(images.length ? { media: images.map(url => ({ type: isFirstFrame ? 'first_frame' : 'reference_image', url })) } : {}),
        },
        parameters: {
            resolution: ['480P', '720P', '1080P'].includes(opts.resolution.toUpperCase()) ? opts.resolution.toUpperCase() : '1080P',
            duration: Math.min(15, Math.max(3, parseInt(opts.duration, 10) || 5)),
            ...(!isFirstFrame ? { ratio: HAPPYHORSE_OFFICIAL_RATIOS.includes(opts.ratio) ? opts.ratio : '16:9' } : {}),
            watermark: false,
            ...(opts.seed != null && Number.isInteger(opts.seed) && opts.seed >= 0 && opts.seed <= 2147483647 ? { seed: opts.seed } : {}),
        },
    };
}

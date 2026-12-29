import { customMediaUrl, type CustomMediaProtocol } from './customMediaProtocol';

export const METASO_IMAGE_MODEL_ID = 'minimax-h3-image-metaso';
export const METASO_IMAGE_API_MODEL = 'MiniMax-H3-Image';
export const METASO_IMAGE_RESOLUTIONS = ['2K', '1K', '4K'];

// https://metaso.cn/minimax-h3/image-api-guide
const sizes: Record<string, Record<string, string>> = {
    '16:9': { '1K': '1376x768', '2K': '2720x1536', '4K': '5472x3072' },
    '9:16': { '1K': '768x1376', '2K': '1536x2720', '4K': '3072x5472' },
    '1:1': { '1K': '1024x1024', '2K': '2048x2048', '4K': '4096x4096' },
    '4:3': { '1K': '1184x896', '2K': '2368x1760', '4K': '4736x3552' },
    '3:4': { '1K': '896x1184', '2K': '1760x2368', '4K': '3552x4736' },
    '3:2': { '1K': '1248x832', '2K': '2496x1664', '4K': '5024x3360' },
    '2:3': { '1K': '832x1248', '2K': '1664x2496', '4K': '3360x5024' },
    '21:9': { '1K': '1568x672', '2K': '3136x1344', '4K': '6272x2688' },
    '3:1': { '1K': '1728x576', '2K': '3552x1184', '4K': '7104x2368' },
    '1:3': { '1K': '576x1728', '2K': '1184x3552', '4K': '2368x7104' },
};
export const METASO_IMAGE_RATIOS = Object.keys(sizes);

export const METASO_IMAGE_PROTOCOL: CustomMediaProtocol = {
    version: 1, path: '/v2/image_generation', auth: 'bearer', format: 'json', referenceMode: 'url',
    body: { model: '$model', prompt: '$prompt', size: '$size', images: '$images' },
    resultPaths: ['task.content.url'], errorPath: 'task.error_message',
    poll: {
        path: '/v2/query/image_generation/{id}', method: 'GET', taskIdPath: 'task_id',
        statusPath: 'task.status', successValues: ['succeeded'], failureValues: ['failed', 'canceled', 'cancelled', 'expired'],
    },
};

export async function buildMetasoImageRequest(
    input: { baseUrl: string; prompt: string; ratio: string; resolution: string; refImages: string[]; promptExtend?: boolean },
    resolveImage: (url: string) => Promise<string>,
) {
    const { refImages, ratio, resolution } = input;
    if (refImages.length > 3) throw new Error('秘塔 H3 Image 最多支持 3 张参考图');
    const text = input.prompt.trim();
    const prompt = refImages.length ? text.replace(/@(?:图片?|图像|img)?(\d+)|图片(\d+)/gi, (_, mention, index) => `<Picture ${mention || index}>`) : text;
    if (!prompt || Array.from(prompt).length > 2000) throw new Error('秘塔 H3 Image 的提示词须为 1 至 2000 个字符');
    const aspect = METASO_IMAGE_RATIOS.includes(ratio) ? ratio : '16:9';
    const area = METASO_IMAGE_RESOLUTIONS.includes(resolution) ? resolution : '2K';
    const images = await Promise.all(refImages.map(async (url) => ({
        image_url: /^data:image\//i.test(url) ? url : await resolveImage(url),
    })));
    return {
        endpoint: customMediaUrl(input.baseUrl, METASO_IMAGE_PROTOCOL.path), useMultipart: false,
        payload: { model: METASO_IMAGE_API_MODEL, prompt, size: sizes[aspect][area],
            enhance_prompt: input.promptExtend !== false, ...(images.length ? { images } : {}) },
    };
}

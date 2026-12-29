import { MUSE_VIDEO_MODEL_ID, MUSE_VIDEO_MAX_IMAGES } from '../../utils/museVideo';
import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders, museVideoChannelGroup } from '../../utils/soonVideoApi';

export function museVideoPollUrl(taskId: string, submitUrl = `${soonVideoApiOrigin()}/v1/videos`): string {
    return `${submitUrl.replace(/\/+$/, '')}/${encodeURIComponent(taskId)}`;
}

export function planMuseVideoRequest(params: { apiKey?: string; prompt: string; duration?: string; ratio?: string; images?: string[];
    settings?: Record<string, unknown>; firstImage?: string; lastImage?: string; videos?: string[]; sourceDuration?: number }) {
    const apiKey = resolveSoonVideoApiKey(params.apiKey, 'Muse Video 走 Soon，请先在 Soon 端点配置 API Key');
    const settings = params.settings || {};
    const group = museVideoChannelGroup(settings, apiKey);
    const images = (params.images || []).filter(Boolean);
    if (group === 'vip') {
        const duration = Number(String(params.duration || '10').replace(/s$/i, ''));
        if (!Number.isInteger(duration) || duration < 1 || duration > 60) throw new Error('Muse VIP 时长必须为 1–60 的整数秒');
        if (!params.prompt.trim()) throw new Error('请填写 Muse Video 提示词');
        if (images.length > 4) throw new Error('Muse VIP 最多支持 4 张参考图');
        const videos = (params.videos || []).filter(Boolean);
        if (videos.length > 1) throw new Error('Muse VIP 最多支持 1 条续写视频');
        if (videos.length && (duration <= 10 || (params.sourceDuration != null && duration < params.sourceDuration + 1))) {
            throw new Error('Muse VIP 续写的成片总时长须大于 10 秒，且至少比源视频长 1 秒');
        }
        if (params.lastImage && !params.firstImage) throw new Error('Muse VIP 提供尾帧时必须同时提供首帧');
        for (const url of [...images, params.firstImage, params.lastImage, ...videos].filter(Boolean)) {
            if (!/^https:\/\//i.test(url!)) throw new Error('Muse VIP 素材必须为公网 HTTPS 地址');
        }
        const seed = String(settings.museVideoSeed ?? '').trim();
        if (seed && !/^-?\d+$/.test(seed)) throw new Error('Muse VIP 随机种子必须为整数');
        const optional = Object.fromEntries([
            ['camera_movement', settings.museVideoCameraMovement], ['negative_prompt', settings.museVideoNegativePrompt],
            ['style', settings.museVideoStyle], ['seed', seed],
        ].map(([key, value]) => [key, String(value ?? '').trim()]).filter(([, value]) => value));
        return { endpoint: `${soonVideoApiOrigin()}/v1/videos`, apiKey,
            headers: { Authorization: `Bearer ${apiKey}`, ...soonVideoRequestHeaders(MUSE_VIDEO_MODEL_ID, apiKey), 'x-studio-channel-group': 'vip' },
            payload: { model: MUSE_VIDEO_MODEL_ID, prompt: params.prompt.trim(), duration, aspect_ratio: params.ratio || '16:9',
                ...optional, ...(images.length ? { reference_image_urls: images } : {}),
                ...(params.firstImage ? { first_image_url: params.firstImage } : {}),
                ...(params.lastImage ? { last_image_url: params.lastImage } : {}),
                ...(videos.length ? { reference_videos: videos } : {}) },
        };
    }
    if (images.length > MUSE_VIDEO_MAX_IMAGES) throw new Error(`Muse Video 最多支持 ${MUSE_VIDEO_MAX_IMAGES} 张参考图`);
    if (images.some(url => !/^https:\/\//i.test(url) && !/^data:image\/[\w.+-]+;base64,/i.test(url))) {
        throw new Error('Muse Video 参考图需要 HTTPS 地址或 Base64 图片');
    }
    return {
        endpoint: `${soonVideoApiOrigin()}/v1/videos`,
        apiKey,
        headers: { Authorization: `Bearer ${apiKey}`, ...soonVideoRequestHeaders(MUSE_VIDEO_MODEL_ID, apiKey), 'x-studio-channel-group': group },
        payload: {
            model: MUSE_VIDEO_MODEL_ID,
            prompt: params.prompt.trim() || '生成视频',
            seconds: '10',
            aspect_ratio: params.ratio || '16:9',
            ...(images.length ? { reference_images: images } : {}),
        },
    };
}

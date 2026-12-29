/** 百炼官方视频接口：保留地域 / 业务空间域名，提交和查询共用同一根地址。 */
export const ALIYUN_VIDEO_OFFICIAL_URL = 'https://dashscope.aliyuncs.com';
export const WAN30_OFFICIAL_MODEL_ID = 'wan-3.0-official';
export const WAN30_OFFICIAL_RATIOS = ['Auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
export const HAPPYHORSE_OFFICIAL_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '5:4', '9:21', '21:9'];

export function isHappyHorseOfficialModel(modelId: string | undefined): boolean {
    return /^happyhorse-1\.1-(t2v|i2v|r2v)-official$/.test(modelId || '');
}

export function isWan30OfficialModel(modelId: string | undefined): boolean {
    return modelId === WAN30_OFFICIAL_MODEL_ID;
}

export function isAliyunVideoOfficialModel(modelId: string | undefined): boolean {
    return modelId === 'wan-2.6-official' || isWan30OfficialModel(modelId) || isHappyHorseOfficialModel(modelId);
}

export function normalizeAliyunVideoBaseUrl(value: string): string {
    const base = value.trim().replace(/\/+$/, '');
    if (!base || /^https?:\/\/(127\.0\.0\.1|localhost):9527\/api\/proxy$/i.test(base)) {
        return ALIYUN_VIDEO_OFFICIAL_URL;
    }
    return base.replace(/\/api\/v1(?:\/services\/aigc\/video-generation\/video-synthesis)?$/i, '');
}

export function aliyunVideoSubmitUrl(baseUrl: string): string {
    return `${normalizeAliyunVideoBaseUrl(baseUrl)}/api/v1/services/aigc/video-generation/video-synthesis`;
}

export function aliyunVideoPollUrl(baseUrl: string, taskId: string): string {
    return `${normalizeAliyunVideoBaseUrl(baseUrl)}/api/v1/tasks/${encodeURIComponent(taskId)}`;
}

export function assertWan30OfficialReferenceCounts(images: number, videos: number, audios: number): void {
    if (images > 10 || videos > 5 || audios > 5) {
        throw new Error('万相 3.0 官方最多支持 10 张参考图、5 段参考视频、5 段参考音频');
    }
}

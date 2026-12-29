import type { HistoryItem } from '../types';
import { contentStore } from './contentStore';
import {
    buildHistoryItemPatchFromGlobalOss,
    isGlobalOssUploadEnabled,
    resolveGenImageCompletion,
} from './globalOssMaterial';

export type EditImageResultResolved = {
    /** 列表/灯箱展示用（OSS 时为 thumbnails HTTPS） */
    displayUrl: string;
    /** 图层 content / 预览：OSS 时为公网 URL，否则 content_ref */
    layerContent: string;
    width?: number;
    height?: number;
    historyExtras: Partial<HistoryItem>;
    previewSettingsPatch?: Record<string, unknown>;
};

/**
 * 改图 API 回传：全局 OSS 开启时上传至用户 OSS 并以 URL 展示；否则落本地 content_ref。
 */
export async function resolveEditImageResultForDownstream(params: {
    apiUrl: string;
    taskId: string;
    nodeId?: string;
    fallbackWidth?: number;
    fallbackHeight?: number;
}): Promise<EditImageResultResolved> {
    const apiUrl = String(params.apiUrl || '').trim();
    if (!apiUrl) throw new Error('改图未返回有效图片地址');

    let width = params.fallbackWidth;
    let height = params.fallbackHeight;

    if (isGlobalOssUploadEnabled()) {
        try {
            const resolved = await resolveGenImageCompletion([apiUrl], params.taskId, {
                nodeId: params.nodeId,
            });
            if (resolved.usedOss && resolved.ossPack) {
                const ossPatch = buildHistoryItemPatchFromGlobalOss(resolved.ossPack, {
                    width: resolved.ossPack.imageWidth ?? width,
                    height: resolved.ossPack.imageHeight ?? height,
                });
                const displayUrl = resolved.primaryDisplayUrl || resolved.displayUrls[0] || apiUrl;
                const remoteUrl = resolved.remoteUrls[0] || displayUrl;
                return {
                    displayUrl,
                    layerContent: remoteUrl,
                    width: resolved.ossPack.imageWidth ?? width,
                    height: resolved.ossPack.imageHeight ?? height,
                    historyExtras: ossPatch,
                    previewSettingsPatch: resolved.ossPack.ossSettings,
                };
            }
        } catch (e) {
            console.warn('[resolveEditImageResult] OSS 回传失败，回退本地缓存:', e);
        }
    }

    const stored = await contentStore.storeImageUrlAsRef(apiUrl);
    return {
        displayUrl: apiUrl,
        layerContent: stored,
        width,
        height,
        historyExtras: {
            url: apiUrl,
            originalUrl: apiUrl.startsWith('http') ? apiUrl : undefined,
        },
    };
}

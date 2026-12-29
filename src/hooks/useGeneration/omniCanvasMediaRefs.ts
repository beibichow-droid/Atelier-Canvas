import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { isLikelyAudioReferenceUrl } from '../../utils/connectedReferenceStripUtils';

export type OmniCanvasMediaRefMeta = { type?: string };

export type OmniCanvasMediaRefs = {
    imageUrlsRaw: string[];
    videoUrlsRaw: string[];
    audioUrlsRaw: string[];
};

/**
 * 全能参考条：专用端口 + 参考图顺序 + meta 补漏。
 * 首尾帧模式不收条（走 veo_start / veo_end）。
 * 不读节点、不上传、不走 generate()。
 */
export function collectOmniCanvasMediaRefs(params: {
    framesMode?: boolean;
    refImages: string[];
    refMetaByRawUrl?: Map<string, OmniCanvasMediaRefMeta>;
    videoPortRef?: string | null;
    audioPortRef?: string | null;
}): OmniCanvasMediaRefs {
    const imageUrlsRaw: string[] = [];
    const videoUrlsRaw: string[] = [];
    const audioUrlsRaw: string[] = [];
    if (params.framesMode) return { imageUrlsRaw, videoUrlsRaw, audioUrlsRaw };

    const seen = new Set<string>();
    const pushUnique = (list: string[], u: string) => {
        const t = String(u || '').trim();
        if (!t || seen.has(t)) return;
        seen.add(t);
        list.push(t);
    };

    if (params.videoPortRef) pushUnique(videoUrlsRaw, params.videoPortRef);
    if (params.audioPortRef) pushUnique(audioUrlsRaw, params.audioPortRef);

    for (const u of params.refImages) {
        if (seen.has(u)) continue;
        const meta = params.refMetaByRawUrl?.get(u);
        if (meta?.type === 'video' || isLikelyVideoRefUrl(u)) pushUnique(videoUrlsRaw, u);
        else if (meta?.type === 'audio' || isLikelyAudioReferenceUrl(u)) pushUnique(audioUrlsRaw, u);
        else pushUnique(imageUrlsRaw, u);
    }
    if (params.refMetaByRawUrl) {
        for (const [rawUrl, meta] of params.refMetaByRawUrl) {
            if (seen.has(rawUrl)) continue;
            if (meta.type === 'video') pushUnique(videoUrlsRaw, rawUrl);
            else if (meta.type === 'audio') pushUnique(audioUrlsRaw, rawUrl);
            else if (meta.type === 'image') pushUnique(imageUrlsRaw, rawUrl);
        }
    }
    return { imageUrlsRaw, videoUrlsRaw, audioUrlsRaw };
}

/** 首尾帧端口优先；帧模式才用参考条第 1 / 2 张兜底。不读节点。 */
export function resolveOmniFrameUrls(params: {
    framesMode: boolean;
    refImages: string[];
    startPort?: string | null;
    endPort?: string | null;
}): { startFrameRaw: string; endFrameRaw: string } {
    const startFrameRaw =
        params.startPort || (params.framesMode ? params.refImages[0] || '' : '') || '';
    const endFrameRaw =
        params.endPort ||
        (params.framesMode && params.refImages.length > 1 ? params.refImages[1] : '') ||
        '';
    return { startFrameRaw, endFrameRaw };
}

import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../types';
import { queryJimengCliMedia, resolveJimengCliMediaUrl } from '../utils/jimengCliUrl';

/** Reuse the history refresh button; querying never submits a new paid task. */
export async function refreshJimengCliHistory(
    item: HistoryItem,
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>,
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>,
    connections: Connection[],
): Promise<void> {
    if (!item.remoteTaskId) throw new Error('即梦任务缺少 submit_id');
    const kind = item.type === 'video' ? 'video' : 'image';
    const result = await queryJimengCliMedia(item.remoteTaskId, kind);
    const jimengStatus = { message: result.message || (result.status === 'failed' ? '生成失败' : result.status === 'succeeded' ? '生成完成' : '任务已提交，等待云端处理'), checkedAt: Date.now() };
    setHistory((prev) => prev.map((h) => h.id === item.id ? { ...h, jimengStatus } : h));
    if (result.status === 'failed') {
        setHistory((prev) => prev.map((h) => h.id === item.id ? { ...h, status: 'failed', errorMsg: result.error } : h));
        setNodes((prev) => prev.map((n) => n.id === item.sourceNodeId && n.settings?.jimengSubmitId === item.remoteTaskId
            ? { ...n, isGenerating: false, errorMsg: result.error, settings: { ...n.settings, isGenerating: false, jimengPending: false } } : n));
        return;
    }
    if (result.status !== 'succeeded' || !result.urls?.length) {
        setNodes((prev) => prev.map((n) => n.id === item.sourceNodeId && n.settings?.jimengSubmitId === item.remoteTaskId
            ? { ...n, settings: { ...n.settings, progressMessage: jimengStatus.message } } : n));
        return;
    }

    const urls = result.urls.map(resolveJimengCliMediaUrl);
    const { resolveGenImageCompletion, tryResolveGenResultForGlobalOss, buildHistoryItemPatchFromGlobalOss,
        pickGenVideoPlaybackUrl, pickOssVideoImagePosterUrl } = await import('../utils/globalOssMaterial');
    const { downloadUrlToLocal } = await import('../utils/helpers');
    const { assetStore } = await import('../utils/assetStore');
    let historyPatch: Partial<HistoryItem>, nodePatch: Partial<CanvasNode>;
    let resultSettings: CanvasNode['settings'];
    let previewContent = '';
    if (kind === 'image') {
        const resolved = await resolveGenImageCompletion(urls, item.id, { nodeId: item.sourceNodeId, model: item.apiConfig?.modelId });
        const assetIds = urls.map((_, i) => i ? `${item.id}_${i}` : item.id);
        if (!resolved.usedOss) {
            for (let i = 0; i < urls.length; i++) await downloadUrlToLocal(urls[i], assetIds[i]);
        }
        historyPatch = resolved.ossPack ? buildHistoryItemPatchFromGlobalOss(resolved.ossPack, {
            type: 'image', mjImages: resolved.remoteUrls, mjThumbnails: resolved.displayUrls,
        }) : {
            url: resolved.primaryDisplayUrl, _assetId: item.id,
            mjImages: resolved.displayUrls, _mjAssetIds: assetIds,
        };
        nodePatch = { content: resolved.primaryDisplayUrl, _contentAssetId: resolved.contentAssetId };
        previewContent = resolved.primaryDisplayUrl;
        resultSettings = { ...(resolved.ossPack?.ossSettings || {}), generatedImages: resolved.generatedImages };
    } else {
        const remote = urls[0];
        const pack = await tryResolveGenResultForGlobalOss([remote], item.id, true);
        let local: string | null = null;
        if (!pack) { await downloadUrlToLocal(remote, item.id, `jimeng_cli_${item.id}.mp4`); local = await assetStore.getAssetUrl(item.id); }
        const playback = pickGenVideoPlaybackUrl(pack, remote, local);
        previewContent = playback;
        const poster = pack ? pickOssVideoImagePosterUrl(pack.displayUrls?.[0]) : '';
        historyPatch = pack ? buildHistoryItemPatchFromGlobalOss(pack, { type: 'video' }) : { url: playback, _assetId: item.id };
        nodePatch = { content: poster || (pack ? '' : playback), _contentAssetId: pack ? undefined : item.id, videoPosterUrl: poster || undefined };
        resultSettings = { ...(pack?.ossSettings || {}), ...(pack ? { _ossRemoteUrl: playback, videoPosterUrl: poster } : {}) };
    }
    setHistory((prev) => prev.map((h) => h.id === item.id ? { ...h, ...historyPatch, status: 'completed', progress: 100, errorMsg: undefined } : h));
    setNodes((prev) => {
        const source = prev.find((n) => n.id === item.sourceNodeId);
        // Do not overwrite a newer generation, including when refresh finishes after the user switches tasks.
        if (!source || source.settings?.jimengSubmitId !== item.remoteTaskId) return prev;
        const previews = new Set(connections.filter((c) => c.from === source.id).map((c) => c.to));
        return prev.map((n) => {
            if (n.id === source.id) return { ...n, ...nodePatch, isGenerating: false, errorMsg: undefined,
                ...(kind === 'video' && n.type === 'topaz-upscale' ? { previewType: 'video' as const, selectedPreviewVideo: previewContent } : {}),
                settings: { ...n.settings, ...resultSettings, isGenerating: false, progress: 100, error: null, jimengPending: false,
                    ...(kind === 'video' && n.type === 'topaz-upscale' ? {
                        _localVideoPlaybackUrl: resultSettings?._globalOssUrlOnly ? undefined : previewContent,
                        generatedImages: [{ id: `${item.id}_v0`, fullUrl: previewContent, url: nodePatch.videoPosterUrl || previewContent, thumbUrl: nodePatch.videoPosterUrl || previewContent, createdAt: Date.now() }],
                    } : {}),
                } };
            if (previews.has(n.id) && n.type === 'preview') return { ...n, ...nodePatch, content: previewContent, previewType: kind,
                settings: { ...n.settings, ...resultSettings, previewSourceModel: item.apiConfig?.modelId } };
            return n;
        });
    });
}

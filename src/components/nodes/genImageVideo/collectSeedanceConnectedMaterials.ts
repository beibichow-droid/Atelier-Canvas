import type { CanvasNode, Connection } from '../../../types';
import type { SeedanceMaterialItem } from './types/genImageVideoNodeTypes';
import { createCanvasNodeIndex } from '../../../app/nodeServices/canvasNodeIndex';
import { getCanvasIncomingConnections } from '../../../app/nodeServices/canvasConnectionIndex';
import { isVideoUrl } from '../../../utils/image';
import { getGenImageVideoOutputUrlAndAssetId } from '../../../utils/genNodeOutputUrl';
import { resolveCanvasSourceAssetIdForSeedance, resolveSeedanceUpstreamVideoUrl } from './utils/seedanceMaterialUtils';
import { registerDisplayUrlAssetId } from '../../../utils/helpers';
import { resolveInputImageConnectedAttachment } from '../../../utils/connectedReferenceStripUtils';
import { getCanvasGenNodeThumbSyncUrl } from '../../../utils/canvasNodeThumbUrl';
/** Connection-order material projection. Reuses document indexes; owns no task or canvas writes. */
export function collectSeedanceConnectedMaterials(nodeId: string, nodes: CanvasNode[], connections: Connection[]): SeedanceMaterialItem[] {
    const nodeIndex = createCanvasNodeIndex(nodes);
    const incoming = getCanvasIncomingConnections(connections, nodeId).filter((c) => !c.inputType || c.inputType === 'default');
    const isAudioUrl = (url: string) => {
        if (!url)
            return false;
        if (url.startsWith("data:audio/"))
            return true;
        const lower = url.toLowerCase();
        return (lower.includes(".mp3") ||
            lower.includes(".wav") ||
            lower.includes(".ogg") ||
            lower.includes(".m4a") ||
            lower.includes(".aac"));
    };
    const items: SeedanceMaterialItem[] = [];
    const seenSourceIds = new Set<string>();
    let imageIdx = 0, videoIdx = 0, audioIdx = 0;
    incoming.forEach((conn, idx) => {
        const fromId = conn.from;
        if (!fromId || seenSourceIds.has(fromId))
            return;
        const source = nodeIndex.firstById.get(fromId);
        if (!source)
            return;
        if (source.type === "camera-movement" ||
            source.type === "professional-camera")
            return;
        if (source.type === "text-node" ||
            source.type === "custom-agent" ||
            source.type === "novel-input")
            return;
        seenSourceIds.add(fromId);
        let url: string | undefined;
        let type: "image" | "video" | "audio" = "image";
        if (source.type === "preview") {
            if (source.previewType === "video") {
                const videoUrl = resolveSeedanceUpstreamVideoUrl(source);
                if (videoUrl) {
                    url = videoUrl;
                }
                else if (source.selectedPreviewImage) {
                    url = source.selectedPreviewImage as string;
                }
                else if ((source.previewMjImages as string[])?.[0]) {
                    url = (source.previewMjImages as string[])[0];
                }
                else if (source.content) {
                    url = source.content;
                }
                type = "video";
            }
            else {
                if (source.selectedPreviewImage)
                    url = source.selectedPreviewImage as string;
                else if ((source.previewMjImages as string[])?.[0])
                    url = (source.previewMjImages as string[])[0];
                else if (source.content)
                    url = source.content;
                type = "image";
            }
        }
        else if (source.type === "canvas-node") {
            if (source.content)
                url = source.content;
            else if (source.settings?.canvasData)
                url = `canvas-node:${source.id}`;
        }
        else if (source.type === "rh-app") {
            const gen = source.settings?.generatedImages as Array<{
                fullUrl: string;
            }> | undefined;
            if (gen?.length)
                url = gen[0].fullUrl;
            else if (source.content)
                url = source.content;
            if (url && isVideoUrl(url))
                type = "video";
        }
        else if (source.type === "gen-video") {
            const videoUrl = resolveSeedanceUpstreamVideoUrl(source);
            if (videoUrl) {
                url = videoUrl;
                type = "video";
            }
            else {
                const out = getGenImageVideoOutputUrlAndAssetId(source);
                if (out?.url) {
                    url = out.url;
                    type = "video";
                }
                else {
                    const syncThumb = getCanvasGenNodeThumbSyncUrl(source);
                    if (syncThumb)
                        url = syncThumb;
                    type = "video";
                }
            }
        }
        else if (source.type === "gen-image") {
            const out = getGenImageVideoOutputUrlAndAssetId(source);
            if (out) {
                url = out.url;
                type = isVideoUrl(out.url) ? "video" : "image";
            }
            else {
                const syncThumb = getCanvasGenNodeThumbSyncUrl(source);
                if (syncThumb) {
                    url = syncThumb;
                }
            }
        }
        else if (source.type === "gen-music" || source.type === "gen-speech") {
            url = source.settings?.audioUrl as string | undefined;
            type = "audio";
        }
        else if (source.type === "video-input") {
            const vidAsset = String((source.settings as {
                seedanceVideoAssetUrl?: string;
            } | undefined)
                ?.seedanceVideoAssetUrl || "").trim();
            if (vidAsset) {
                url = vidAsset;
                type = "video";
            }
            else if (source.content) {
                url = source.content as string;
                type = "video";
            }
        }
        else if (source.type === "input-image") {
            const attachment = resolveInputImageConnectedAttachment(source);
            if (attachment) {
                url = attachment.url;
                type = attachment.type;
            }
        }
        else if (source.content) {
            const raw = source.content as string;
            const mediaType = source.settings?.mediaType as "image" | "video" | "audio" | undefined;
            if (mediaType)
                type = mediaType;
            else if (isVideoUrl(raw))
                type = "video";
            else if (isAudioUrl(raw))
                type = "audio";
            url = raw;
        }
        if (!url)
            return;
        // 兜底识别：部分视频链接无扩展名，按节点特征修正类型（gen-image 输出以 URL 为准，不信 settings.mediaType）
        if (type === "image" && source.type !== "gen-image") {
            const lower = String(url).toLowerCase();
            const hasVideoHint = lower.startsWith("data:video/") ||
                lower.includes(".mp4") ||
                lower.includes(".mov") ||
                lower.includes(".webm") ||
                lower.includes("/doc_video/") ||
                lower.includes("/video/");
            const nodeLooksVideo = source.type === "gen-video" ||
                source.type === "video-input" ||
                (source.type === "preview" && source.previewType === "video");
            if (hasVideoHint || nodeLooksVideo)
                type = "video";
        }
        if (source.type === "gen-image") {
            type = isVideoUrl(String(url)) ? "video" : "image";
        }
        const id = `seedance-conn-${conn.from}-${idx}`;
        let name: string;
        if (type === "image")
            name = `图片${++imageIdx}`;
        else if (type === "video")
            name = `视频${++videoIdx}`;
        else
            name = `音频${++audioIdx}`;
        const assetUrl = type === "image"
            ? (source.settings?.seedanceAssetUrl as string | undefined)
            : type === "video"
                ? String((source.settings as {
                    seedanceVideoAssetUrl?: string;
                } | undefined)?.seedanceVideoAssetUrl || "").trim() || undefined
                : undefined;
        const cacheAssetId = resolveCanvasSourceAssetIdForSeedance(source);
        if (url?.startsWith("blob:") && cacheAssetId) {
            registerDisplayUrlAssetId(url, cacheAssetId);
        }
        items.push({
            id,
            type,
            name,
            url,
            assetUrl,
            _cacheAssetId: cacheAssetId,
        });
    });
    return items;
}

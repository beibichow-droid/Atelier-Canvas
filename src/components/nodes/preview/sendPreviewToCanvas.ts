import type { CanvasNode } from '../../../types';
import type { PreviewAction } from './previewActionScope';
import { buildMosaicInputImageOssSettings, isOssPublicHttpUrl, OSS_REMOTE_URL_SETTING_KEY, OSS_THUMBNAIL_URL_SETTING_KEY } from '../../../utils/globalOssMaterial';

type Input = {
    node: Pick<CanvasNode, 'settings' | 'x' | 'y' | 'width' | 'previewType' | '_contentAssetId' | '_previewMjAssetIds'>;
    isMultiImage: boolean;
    referencedPreviewIndex: number;
    previewMjImages: string[];
    allPreviewImages: string[];
    primaryPreviewUrl: string | null;
    upstreamGen?: CanvasNode;
    generateId: () => string;
};

/** 解析点击时的预览素材；仅通过已绑定文档身份的能力追加节点。 */
export async function sendPreviewToCanvas(
    { node, isMultiImage, referencedPreviewIndex, previewMjImages, allPreviewImages, primaryPreviewUrl, upstreamGen, generateId }: Input,
    action: Pick<PreviewAction, 'valid' | 'append'>,
) {
    if (!action.valid()) return;
        const settings = (node.settings || {}) as Record<string, unknown>;
        const stitchedFull = settings._stitchedFullUrl as string | undefined;
        const stitchedPreview = settings._stitchedPreviewUrl as string | undefined;
        const isStoryboardMosaic = !!settings._isStoryboardMosaic && typeof stitchedFull === 'string';

        // 【宫格拼接后】底部按钮也发送一张完整拼接大图到画布
        if (isStoryboardMosaic && stitchedFull) {
            const worldX = node.x + node.width + 100;
            const worldY = node.y;

            if (settings._ossUrlOnlyMode && isOssPublicHttpUrl(stitchedFull)) {
                const ossOriginal = String(settings[OSS_REMOTE_URL_SETTING_KEY] || stitchedFull).trim();
                const ossDisplay = String(
                    settings[OSS_THUMBNAIL_URL_SETTING_KEY] || stitchedPreview || stitchedFull,
                ).trim();
                const newNode: CanvasNode = {
                    id: generateId(),
                    type: 'input-image',
                    x: worldX,
                    y: worldY,
                    width: 320,
                    height: 280,
                    content: ossDisplay,
                    prompt: '',
                    settings: buildMosaicInputImageOssSettings(ossOriginal, ossDisplay),
                };
                action.append(newNode);
                return;
            }

            let contentForNode: string = stitchedPreview || stitchedFull;
            let mosaicAssetId: string | undefined;
            let mosaicSettings: Record<string, unknown> = {
                mediaType: 'image',
                _mosaicRefFull: stitchedFull,
                _mosaicRefPreview: stitchedPreview,
            };
            try {
                const { contentStore } = await import('../../../utils/contentStore');
                const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
                const { isCanvasLocalCacheMode } = await import('../../../utils/canvasStorageMode');
                const contentId = contentStore.extractId(stitchedFull);
                mosaicAssetId = contentId || undefined;
                if (
                    isCanvasLocalCacheMode() &&
                    localCacheManager.isAvailable() &&
                    contentId &&
                    localCacheManager.hasAsset(contentId)
                ) {
                    const { ensureLocalPreviewDisplayUrl, LOCAL_CACHE_ASSET_SETTING_KEY } =
                        await import('../../../utils/historyLocalAssetResolve');
                    const { PREVIEW_CALLBACK_MAX_DIM } = await import('../../../utils/helpers');
                    const previewUrl = await ensureLocalPreviewDisplayUrl(contentId, {
                        maxDim: PREVIEW_CALLBACK_MAX_DIM,
                    });
                    if (previewUrl) {
                        contentForNode = previewUrl;
                        const meta = localCacheManager.getAssetManifestMeta(contentId);
                        const diskFileName =
                            (meta?.fileName || '').replace(/^.*[/\\]/, '').trim() || undefined;
                        mosaicSettings = {
                            ...mosaicSettings,
                            _assetId: contentId,
                            _contentAssetId: contentId,
                            [LOCAL_CACHE_ASSET_SETTING_KEY]: contentId,
                            _canvasDisplayPreviewUrl: previewUrl,
                            disableThumbnailCreationOnImport: true,
                            ...(diskFileName ? { _localDiskFileName: diskFileName } : {}),
                        };
                    } else if (stitchedPreview) {
                        contentForNode = stitchedPreview;
                    }
                }
            } catch (e) {
                console.warn('[PreviewNode] 本地拼接图 preview 解析失败，使用已有预览 URL:', e);
            }
            const newNode: CanvasNode = {
                id: generateId(),
                type: 'input-image',
                x: worldX,
                y: worldY,
                width: 320,
                height: 280,
                content: contentForNode,
                prompt: '',
                settings: mosaicSettings,
                ...(mosaicAssetId ? { _contentAssetId: mosaicAssetId } : {}),
            };
            action.append(newNode);
            return;
        }

        // 【关键】多图时使用引用选中的图片；无引用时用第一张。不要用 primaryPreviewUrl，否则总是首张/选中懒加载 URL。
        const sendIndex = isMultiImage ? Math.max(0, referencedPreviewIndex) : -1;
        const urlToSend =
            sendIndex >= 0
                ? previewMjImages[sendIndex] || allPreviewImages[sendIndex] || primaryPreviewUrl
                : primaryPreviewUrl;
        if (!urlToSend) return;

        const worldX = node.x + node.width + 100;
        const worldY = node.y;

        const mjAssetIds = node._previewMjAssetIds as string[] | undefined;
        const selectedIdx =
            isMultiImage && sendIndex >= 0
                ? sendIndex
                : isMultiImage && allPreviewImages.length > 0
                  ? allPreviewImages.findIndex((u) => u === urlToSend)
                : -1;
        const aid =
            (selectedIdx >= 0 && mjAssetIds?.[selectedIdx]
                ? mjAssetIds[selectedIdx]
                : undefined) || (node._contentAssetId as string | undefined);

        let mediaType: 'image' | 'video' | 'audio' = 'image';
        if (
            node.previewType === 'video' ||
            urlToSend.match(/\.(mp4|webm|ogg|mov)$/i) ||
            urlToSend.includes('video')
        ) {
            mediaType = 'video';
        } else if (
            urlToSend.match(/\.(mp3|wav|ogg|m4a|aac)$/i) ||
            urlToSend.includes('audio')
        ) {
            mediaType = 'audio';
        }

        if (mediaType === 'image') {
            const { resolveUrlForInputImageCanvas } = await import('../../../utils/inputImageCanvasDrop');
            const resolved = await resolveUrlForInputImageCanvas(urlToSend, {
                assetId: aid,
                sourceNode: upstreamGen || undefined,
            });
            if (!resolved) return;
            const st = { ...resolved.settings } as Record<string, unknown>;
            const localId = String(st._localCacheAssetId || st._assetId || aid || '').trim();
            const newNode: CanvasNode = {
                id: generateId(),
                type: 'input-image',
                x: worldX,
                y: worldY,
                width: 280,
                height: 280,
                content: resolved.content,
                prompt: '',
                settings: st,
                ...(localId ? { _contentAssetId: localId } : {}),
            };
            action.append(newNode);
            return;
        }

        if (upstreamGen?.type === 'gen-video') {
            const { buildGenNodeVideoDrop, defaultCanvasNodeSizeForMediaDrop } = await import(
                '../../../utils/inputImageCanvasDrop'
            );
            const drop = await buildGenNodeVideoDrop(upstreamGen, urlToSend);
            if (drop) {
                const { width, height } = defaultCanvasNodeSizeForMediaDrop(drop.mediaType);
                const st = { ...drop.settings } as Record<string, unknown>;
                const localId = String(st._localCacheAssetId || st._assetId || aid || '').trim();
                const newNode: CanvasNode = {
                    id: generateId(),
                    type: 'input-image',
                    x: worldX,
                    y: worldY,
                    width,
                    height,
                    content: drop.content,
                    prompt: '',
                    nodeName: drop.nodeName,
                    settings: st,
                    ...(drop.videoPosterUrl ? { videoPosterUrl: drop.videoPosterUrl } : {}),
                    ...(localId ? { _contentAssetId: localId } : {}),
                };
                action.append(newNode);
                return;
            }
        }

        let nodeContentUrl = urlToSend;
        let blobType = '';
        let localDiskAssetId = aid;
        try {
            const { isCanvasLocalCacheMode, isTauriAssetProtocolUrl } = await import(
                '../../../utils/canvasStorageMode'
            );
            if (aid && isCanvasLocalCacheMode()) {
                const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
                const { ensureLocalPreviewDisplayUrl, LOCAL_CACHE_ASSET_SETTING_KEY } = await import(
                    '../../../utils/historyLocalAssetResolve'
                );
                const { PREVIEW_CALLBACK_MAX_DIM } = await import('../../../utils/helpers');
                await localCacheManager.ensureRestored();
                if (mediaType === 'video') {
                    const convertSrc = await localCacheManager.getConvertFileSrcForAsset(aid);
                    const poster =
                        (await ensureLocalPreviewDisplayUrl(aid, {
                            maxDim: PREVIEW_CALLBACK_MAX_DIM,
                            allowVideoOriginal: false,
                        })) || undefined;
                    if (convertSrc && isTauriAssetProtocolUrl(convertSrc)) {
                        const newNode: CanvasNode = {
                            id: generateId(),
                            type: 'input-image',
                            x: worldX,
                            y: worldY,
                            width: 280,
                            height: 280,
                            content: convertSrc,
                            prompt: '',
                            settings: {
                                mediaType: 'video',
                                _assetId: aid,
                                _contentAssetId: aid,
                                [LOCAL_CACHE_ASSET_SETTING_KEY]: aid,
                                disableThumbnailCreationOnImport: true,
                            },
                            ...(poster ? { videoPosterUrl: poster } : {}),
                            _contentAssetId: aid,
                        };
                        action.append(newNode);
                        return;
                    }
                }
            }

            // 非本地 / 无 asset：保留可播 URL，禁止再 getAssetBlob 整图进堆作为 content
            if (
                isTauriAssetProtocolUrl(urlToSend) ||
                /^https?:\/\//i.test(urlToSend) ||
                urlToSend.startsWith('blob:')
            ) {
                nodeContentUrl = urlToSend;
            }
        } catch (err) {
            console.warn('[PreviewNode] 本地发送到画布解析失败:', err);
        }

        const newNode: CanvasNode = {
            id: generateId(),
            type: 'input-image',
            x: worldX,
            y: worldY,
            width: 280,
            height: 280,
            content: nodeContentUrl,
            prompt: '',
            settings: {
                mediaType,
                ...(nodeContentUrl.startsWith('blob:') ? { _blobUrl: nodeContentUrl } : {}),
                ...(localDiskAssetId
                    ? { _assetId: localDiskAssetId, _contentAssetId: localDiskAssetId }
                    : {}),
            },
            ...(localDiskAssetId ? { _contentAssetId: localDiskAssetId } : {}),
        };
        action.append(newNode);
}

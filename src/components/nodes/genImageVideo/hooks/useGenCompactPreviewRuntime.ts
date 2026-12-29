import {
    useState,
    useRef,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    type Dispatch,
    type MutableRefObject,
    type SetStateAction,
} from 'react';
import type { CanvasNode, GeneratedImageResult, HistoryItem } from '../../../../types';
import { useNodeRuntimeGenerating } from '../../../../stores/taskRuntimeStore';
import { setNodeGeneratingVisual } from '../../../../utils/canvasNodeGeneratingVisual';
import { isAuxDownstreamHistoryItem, isHistoryItemActivelyGenerating } from '../../../../utils/historyTaskLifecycle';
import { localCacheManager } from '../../../../hooks/useCacheDirectory';
import {
    isCanvasLocalCacheMode,
    isTauriAssetProtocolUrl,
    isTauriAssetUrlUnderCurrentCacheRoot,
    isTauriLocalPreviewDisplayUrl,
} from '../../../../utils/canvasStorageMode';
import { getCanvasGenNodeThumbSyncUrl } from '../../../../utils/canvasNodeThumbUrl';
import { thumbnailStore } from '../../../../utils/thumbnailStore';
import { contentStore } from '../../../../utils/contentStore';
import { getRememberedCanvasNodeMediaSrc, forgetRememberedCanvasNodeMediaSrc } from '../../../../utils/canvasNodeMediaMemory';
import { isSameCanvasMediaSrc } from '../../../../utils/canvasMediaReveal';
import { useLazyContents } from '../../../../hooks/useLazyContent';
import { stashUploadLightboxMotion } from '../../inputImage/UploadFullscreenView';
import {
    buildCompactGenNodeLightboxPayload,
    buildCompactGenGalleryLightboxPayload,
    compactLocalImageLightboxItem,
    buildCompactGenResultEntryLightboxSource,
    markCompactLightboxHandled,
    pickActiveCompactGenResultEntry,
    pickCompactOssOriginalUrl,
    pickCompactOssVideoPlaybackUrl,
    resolveCompactGenMainDisplayOriginalUrl,
    type CompactGenResultEntry,
} from '../../../../utils/compactGenVersions';
import {
    ensureOssCanvasThumbDisplayUrl,
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    getGenNodeOssVideoPlaybackUrl,
    hasOssServerThumbProcess,
    healFakeOssGenVideoPlaybackIfNeeded,
    isGenNodeCanvasThumbDisplayUrl,
    isGlobalOssUploadEnabled,
    isLikelyImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    isLikelyOssThumbnailPixelSize,
    isOssPublicHttpUrl,
    probeGenNodeOriginalImageDimensions,
    probeHttpImageDimensionsForLayout,
    resolveGlobalOssThumbnailToOriginalUrl,
    scheduleOssGenImageThumbHealIfNeeded,
    scheduleOssVideoPosterHealIfNeeded,
} from '../../../../utils/globalOssMaterial';
import { repairQiniuPublicUrl } from '../../../../utils/mediaHostingOss';
import { getVideoDisplayUrl, isTrustedSessionBlobUrl } from '../../../../utils/helpers';
import { applyCanvasNodeCompactMediaFitLive } from '../../../../utils/canvasNodeMediaFitLive';
import {
    formatCompactHeaderSizeLabel,
    isViduStyleVideoUrl,
    parsePreviewSizeLabel,
    pickCompactMultiThumbList,
    shouldSuppressGenNodeErrorForLatestHistory,
} from '../utils/compactPreviewUtils';

export type UseGenCompactPreviewRuntimeParams = {
    node: CanvasNode;
    isCompactImageWidget: boolean;
    isVideoNode: boolean;
    compactWidgetPromptOpen: boolean;
    generationHistory: HistoryItem[];
    isGenerationTimerActive?: boolean;
    generationTimers?: Record<string, number>;
    textFromUpstream: string;
    connectedTextNodes: CanvasNode[];
    connectedAgentNodes: CanvasNode[];
    currentModel: string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, patch: Partial<CanvasNode>) => void;
    setLightboxItem?: (item: unknown) => void;
    setLightboxOpen?: (open: boolean) => void;
    closeCompactWidgetPromptPanel: () => void;
};

export type GenCompactPreviewGenerationRefs = {
    compactGenerationStartMediaKeyRef: MutableRefObject<string>;
    compactReturnedMediaKeyRef: MutableRefObject<string>;
    compactStableMediaSrcRef: MutableRefObject<string | undefined>;
    compactSuppressMediaDisplayRef: MutableRefObject<boolean>;
    sawGlobalGeneratingForCompactRef: MutableRefObject<boolean>;
    compactGlobalWasGeneratingRef: MutableRefObject<boolean>;
    prevGlobalGeneratingForFadeRef: MutableRefObject<boolean>;
    prevGlobalGeneratingForLocalRef: MutableRefObject<boolean>;
    compactWasGeneratingRef: MutableRefObject<boolean>;
    compactProgressAnimStartRef: MutableRefObject<number>;
};

/** 本地缓存画布只播磁盘原片。封面 webp、远程 https、旧缓存根上的 convertFileSrc 都不能进 <video>。 */
function isLocalDiskVideoPlaybackUrl(url: string | null | undefined): url is string {
    const value = String(url || '').trim();
    if (!value) return false;
    if (/\.(jpe?g|png|webp|gif|bmp)(\?|#|$)/i.test(value)) return false;
    if (isTauriLocalPreviewDisplayUrl(value)) return false;
    if (value.startsWith('data:video/')) return true;
    if (value.startsWith('blob:')) return isTrustedSessionBlobUrl(value);
    if (!isTauriAssetProtocolUrl(value) || !isTauriAssetUrlUnderCurrentCacheRoot(value)) return false;
    return (
        /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(value) ||
        /(?:[/\\]|%5[cC])videos(?:[/\\]|%5[cC])/i.test(value)
    );
}

function collectCompactVideoAssetIds(node: CanvasNode): string[] {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const generatedItem = (
        settings.generatedImages as Array<{ assetId?: string; id?: string }> | undefined
    )?.[0];
    const mjAssetIds = Array.isArray(settings._mjAssetIds)
        ? (settings._mjAssetIds as unknown[])
        : [];
    const raw = [
        typeof settings._contentAssetId === 'string' ? settings._contentAssetId : '',
        typeof settings._localCacheAssetId === 'string' ? settings._localCacheAssetId : '',
        typeof settings._assetId === 'string' ? settings._assetId : '',
        typeof (node as { _contentAssetId?: string })._contentAssetId === 'string'
            ? (node as { _contentAssetId?: string })._contentAssetId
            : '',
        generatedItem?.assetId,
        String(mjAssetIds[0] || ''),
        generatedItem?.id,
    ];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const item of raw) {
        const id = String(item || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    return ids;
}

async function resolveLocalDiskVideoPlaybackUrl(node: CanvasNode): Promise<string> {
    await localCacheManager.ensureRestored();
    for (const id of collectCompactVideoAssetIds(node)) {
        try {
            const src = await localCacheManager.getConvertFileSrcForAsset(id);
            if (isLocalDiskVideoPlaybackUrl(src)) return src;
        } catch {
            /* 下一个 assetId */
        }
    }
    return '';
}

export function useGenCompactPreviewRuntime({
    node,
    isCompactImageWidget,
    isVideoNode,
    compactWidgetPromptOpen,
    generationHistory,
    isGenerationTimerActive = false,
    generationTimers,
    textFromUpstream,
    connectedTextNodes,
    connectedAgentNodes,
    currentModel,
    setNodes,
    updateNode,
    setLightboxItem,
    setLightboxOpen,
    closeCompactWidgetPromptPanel,
}: UseGenCompactPreviewRuntimeParams) {
        const nodeRuntimeGenerating = useNodeRuntimeGenerating(node.id);
        const [localGenerating, setLocalGenerating] = useState(false);
        const [compactVideoFrameReady, setCompactVideoFrameReady] = useState(false);
        /** 避免在 updateNode(isGenerating) 落地前一帧，因旧图仍在 hasCompactDisplayContent 而误清 localGenerating，导致进度条不显示 */
        const sawGlobalGeneratingForCompactRef = useRef(false);
        /** 本趟生成开跑前的预览媒体 key；与 compactReturnedMediaKeyRef 配合在结果到达时立即关遮罩 */
        const compactGenerationStartMediaKeyRef = useRef('');
        const compactReturnedMediaKeyRef = useRef('');
        const compactStableMediaSrcRef = useRef<string | undefined>(undefined);
        /** 再次生成仍保留上一帧作轻壳底；此旗仅用于切断过期播放链 */
        const compactSuppressMediaDisplayRef = useRef(false);
        const [, setCompactMediaClearEpoch] = useState(0);
        const nodePropRef = useRef(node);
        nodePropRef.current = node;

        const [compactVideoBlobUrl, setCompactVideoBlobUrl] = useState<string | null>(null);
        /** 本地缓存：content 为空时从 _contentAssetId 解析 blob 播放地址 */
        const [compactLocalVideoAssetUrl, setCompactLocalVideoAssetUrl] = useState('');
        const [compactSingleImagePreviewFailed, setCompactSingleImagePreviewFailed] = useState(false);
        const beginCompactPreviewClearForRegenerate = useCallback(() => {
        compactSuppressMediaDisplayRef.current = false;
        setCompactMediaClearEpoch((n) => n + 1);
        setCompactSingleImagePreviewFailed(false);
        setCompactVideoFrameReady(false);
        setCompactVideoBlobUrl(null);
        setCompactLocalVideoAssetUrl('');
        }, []);
        const [compactVideoIntrinsic, setCompactVideoIntrinsic] = useState<{ w: number; h: number } | null>(null);
        const compactProgressFillRef = useRef<HTMLDivElement | null>(null);
        const compactProgressThinBarRef = useRef<HTMLDivElement | null>(null);
        const compactProgressAnimStartRef = useRef(0);
        const setCompactSmoothProgressDOM = useCallback((p: number) => {
        const w = `${Math.min(100, Math.max(0, p))}%`;
        const a = compactProgressFillRef.current;
        const b = compactProgressThinBarRef.current;
        if (a) a.style.width = w;
        if (b) b.style.width = w;
        }, []);
        const [compactProgressFadeOut, setCompactProgressFadeOut] = useState(false);
        const compactWasGeneratingRef = useRef(false);

        const compactSinglePreviewAssetCandidates = useMemo(() => {
        if (!isCompactImageWidget) return [] as string[];
        // 本地缓存视频：也要收集 assetId，才能读盘上 ffmpeg preview 封面
        if (isVideoNode && !isCanvasLocalCacheMode()) return [] as string[];
        const settings = (node.settings || {}) as Record<string, unknown>;

        const generated =
            ((settings.generatedImages as Array<{ id?: string; assetId?: string }> | undefined) || []);
        const item = generated[0];

        const previewIds = Array.isArray(settings._mjPreviewAssetIds)
            ? (settings._mjPreviewAssetIds as unknown[]).map((x) => String(x || '')).filter(Boolean)
            : Array.isArray((node as { _previewMjAssetIds?: unknown[] })._previewMjAssetIds)
              ? ((node as { _previewMjAssetIds?: unknown[] })._previewMjAssetIds || [])
                    .map((x) => String(x || ''))
                    .filter(Boolean)
              : [];
        const raw = [
            typeof settings._contentAssetId === 'string' ? settings._contentAssetId.trim() : '',
            item?.assetId,
            item?.id,
            previewIds[0],
            typeof settings._assetId === 'string' ? settings._assetId.trim() : '',
            typeof settings._localCacheAssetId === 'string' ? settings._localCacheAssetId.trim() : '',
            typeof (node as { _contentAssetId?: string })._contentAssetId === 'string'
                ? String((node as { _contentAssetId?: string })._contentAssetId).trim()
                : '',
            item?.id && /_\d+$/.test(item.id) ? item.id.replace(/_(\d+)$/, '_mj_$1') : '',
            item?.assetId && /_\d+$/.test(item.assetId) ? item.assetId.replace(/_(\d+)$/, '_mj_$1') : '',
        ].filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        return Array.from(new Set(raw));
        }, [
        isCompactImageWidget,
        isVideoNode,
        node.id,
        node.type,
        node.content,
        node.prompt,
        node.settings,
        ]);
        const [compactSingleResolvedPreviewUrl, setCompactSingleResolvedPreviewUrl] = useState('');
        useEffect(() => {
        // 本地缓存视频：也要按 assetId 读盘上 preview（一次性 JS 抽帧落盘），对齐 19-特稳封面秒显
        const allowVideoLocalPreview = isVideoNode && isCanvasLocalCacheMode();
        if (
            !isCompactImageWidget ||
            (isVideoNode && !allowVideoLocalPreview) ||
            compactSinglePreviewAssetCandidates.length === 0
        ) {
            setCompactSingleResolvedPreviewUrl('');
            return;
        }
        setCompactSingleResolvedPreviewUrl('');
        let cancelled = false;
        let refreshTimer: ReturnType<typeof setTimeout> | null = null;
        const resolveFromDisk = async (id: string): Promise<string> => {
            if (allowVideoLocalPreview) {
                if (localCacheManager.isAvailable() && localCacheManager.hasThumbnail(id, 'preview')) {
                    const fromLocal = await localCacheManager.readThumbnail(id, 'preview');
                    if (fromLocal && isLikelyImageDisplayUrl(fromLocal) && !isLikelyVideoDisplayUrl(fromLocal)) {
                        return fromLocal;
                    }
                }
                return '';
            }
            try {
                const fromThumbStore = await thumbnailStore.getPreview(id);
                if (fromThumbStore) return fromThumbStore;
            } catch {
                /* ignore */
            }
            try {
                if (localCacheManager.isAvailable() && localCacheManager.hasThumbnail(id, 'preview')) {
                    const fromLocal = await localCacheManager.readThumbnail(id, 'preview');
                    if (fromLocal) return fromLocal;
                }
            } catch {
                /* ignore */
            }
            try {
                const { ensureLocalPreviewDisplayUrl } = await import(
                    '../../../../utils/historyLocalAssetResolve'
                );
                const ensured = await ensureLocalPreviewDisplayUrl(id, {
                    maxDim: 512,
                    allowVideoOriginal: false,
                });
                if (ensured && isLikelyImageDisplayUrl(ensured) && !isLikelyVideoDisplayUrl(ensured)) {
                    return ensured;
                }
            } catch {
                /* ignore */
            }
            return '';
        };
        (async () => {
            for (const id of compactSinglePreviewAssetCandidates) {
                const hit = await resolveFromDisk(id);
                if (hit) {
                    if (!cancelled) setCompactSingleResolvedPreviewUrl(hit);
                    // preview 可能刚被 jpg→webp 换路径：短延迟再读一次，避免粘住已删的 convertFileSrc
                    refreshTimer = setTimeout(() => {
                        if (cancelled) return;
                        void resolveFromDisk(id).then((again) => {
                            if (!cancelled && again) setCompactSingleResolvedPreviewUrl(again);
                        });
                    }, 1200);
                    return;
                }
            }
            if (!cancelled) setCompactSingleResolvedPreviewUrl('');
        })();
        return () => {
            cancelled = true;
            if (refreshTimer) clearTimeout(refreshTimer);
        };
        }, [isCompactImageWidget, isVideoNode, compactSinglePreviewAssetCandidates]);

        /**
         * OSS：content 误挂裸 images/ 时软修为 thumbnails/ 或服务端缩放 URL（窗口只显示缩略图）。
         * 标题栏尺寸由下方 heal 按 images/ 原图写入，不在此改分辨率。
         */
        useEffect(() => {
            if (!isCompactImageWidget || isVideoNode) return;
            if (!isGlobalOssUploadEnabled()) return;
            const settings = (node.settings || {}) as Record<string, unknown>;
            const contentUrl =
                typeof node.content === 'string' ? node.content.trim() : '';
            const contentIsBareOssOriginal =
                /^https?:\/\//i.test(contentUrl) &&
                /\/images\//i.test(contentUrl) &&
                !/\/thumbnails\//i.test(contentUrl) &&
                !hasOssServerThumbProcess(contentUrl);
            if (!contentIsBareOssOriginal) return;

            const generated = (settings.generatedImages as GeneratedImageResult[] | undefined) || [];
            const activeEntry = pickActiveCompactGenResultEntry(node, contentUrl);
            const thumbCandidate =
                String(settings._ossThumbnailUrl || '').trim() ||
                getGenNodeOssDisplayUrl(node) ||
                String(generated[0]?.thumbUrl || '').trim() ||
                String(activeEntry?.ossThumbnailUrl || '').trim() ||
                String(activeEntry?.thumbnailUrl || '').trim() ||
                String(settings._canvasDisplayPreviewUrl || '').trim() ||
                contentUrl;
            const repairedThumb = ensureOssCanvasThumbDisplayUrl(
                repairQiniuPublicUrl(thumbCandidate),
            );
            if (
                !repairedThumb ||
                repairedThumb === contentUrl ||
                (!/\/thumbnails\//i.test(repairedThumb) &&
                    !hasOssServerThumbProcess(repairedThumb))
            ) {
                return;
            }
            const nextGenerated =
                generated.length > 0
                    ? [
                          {
                              ...generated[0],
                              thumbUrl: repairedThumb,
                          },
                          ...generated.slice(1),
                      ]
                    : generated;
            updateNode(node.id, {
                content: repairedThumb,
                thumbnailUrl: repairedThumb,
                settings: {
                    _ossThumbnailUrl: repairedThumb,
                    generatedImageUrl: repairedThumb,
                    mjImages: [repairedThumb],
                    previewMjImages: [repairedThumb],
                    batchImages: [repairedThumb],
                    _canvasDisplayPreviewUrl: repairedThumb,
                    ...(nextGenerated.length > 0
                        ? { generatedImages: nextGenerated }
                        : {}),
                },
            });
        }, [
            isCompactImageWidget,
            isVideoNode,
            node.id,
            node.content,
            updateNode,
            (node.settings as Record<string, unknown> | undefined)?._ossThumbnailUrl,
            (node.settings as Record<string, unknown> | undefined)?._ossRemoteUrl,
            (node.settings as Record<string, unknown> | undefined)
                ?.activeGenerationVersionIndex,
            (node.settings as Record<string, unknown> | undefined)?.selectedMjImageIndex,
        ]);

        /**
         * OSS：只有 images/、没有真实 thumbnails/ 时后台补传缩略图并挂到节点预览。
         * （部分 CDN 忽略 imageView2，服务端缩放仍像原图）
         */
        useEffect(() => {
            if (!isCompactImageWidget || isVideoNode || !setNodes) return;
            scheduleOssGenImageThumbHealIfNeeded(node, setNodes);
        }, [
            isCompactImageWidget,
            isVideoNode,
            setNodes,
            node,
            node.id,
            node.content,
            (node.settings as Record<string, unknown> | undefined)?._ossThumbnailUrl,
            (node.settings as Record<string, unknown> | undefined)?._ossRemoteUrl,
            (node.settings as Record<string, unknown> | undefined)
                ?.activeGenerationVersionIndex,
        ]);

        /**
         * OSS 打开项目 / 回传后：节点继续显示 thumbnails/，但标题栏必须按 images/ 原图分辨率。
         * 旧项目常把 512×… 缩略图像素误写入 previewActualSize，这里统一纠偏。
         */
        useEffect(() => {
            if (!isCompactImageWidget || isVideoNode) return;
            if (!isGlobalOssUploadEnabled()) return;
            const settings = (node.settings || {}) as Record<string, unknown>;
            const contentUrl =
                typeof node.content === 'string' ? node.content.trim() : '';
            const ossThumb = String(settings._ossThumbnailUrl || '').trim();
            const ossRemote = String(settings._ossRemoteUrl || '').trim();
            const fromActual = parsePreviewSizeLabel(settings.previewActualSize);
            const sizeLooksThumb =
                !!fromActual &&
                isLikelyOssThumbnailPixelSize(fromActual.w, fromActual.h);
            const contentIsOssOriginal =
                /^https?:\/\//i.test(contentUrl) &&
                /\/images\//i.test(contentUrl) &&
                !/\/thumbnails\//i.test(contentUrl);
            const displayIsOssThumb =
                /\/thumbnails\//i.test(contentUrl) || /\/thumbnails\//i.test(ossThumb);
            // content 已是原图、或标题仍是 512×683 这类缩略图像素时，也要纠偏
            if (!displayIsOssThumb && !contentIsOssOriginal && !sizeLooksThumb) return;

            const liveDisplay = /\/thumbnails\//i.test(contentUrl)
                ? contentUrl
                : ossThumb || contentUrl;
            let cancelled = false;
            void (async () => {
                try {
                    const resolved = resolveCompactGenMainDisplayOriginalUrl(
                        node,
                        liveDisplay,
                    );
                    const entry =
                        resolved.entry ||
                        pickActiveCompactGenResultEntry(node, liveDisplay);
                    const thumbCandidates = [
                        liveDisplay,
                        ossThumb,
                        String(settings._canvasDisplayPreviewUrl || '').trim(),
                        String(entry?.ossThumbnailUrl || '').trim(),
                        String(entry?.thumbnailUrl || '').trim(),
                    ].filter(Boolean);

                    let original =
                        pickCompactOssOriginalUrl(
                            resolved.originalUrl,
                            entry?.ossRemoteUrl,
                            entry?.originalUrl,
                            getGenNodeOssOriginalUrl(node),
                            ossRemote,
                            contentIsOssOriginal ? contentUrl : '',
                            ...thumbCandidates,
                        ) || '';
                    if (!original && contentIsOssOriginal) {
                        original = contentUrl;
                    }
                    if (!original) {
                        for (const thumb of thumbCandidates) {
                            const mapped = resolveGlobalOssThumbnailToOriginalUrl(thumb);
                            if (mapped && !/\/thumbnails\//i.test(mapped)) {
                                original = mapped;
                                break;
                            }
                        }
                    }
                    if (
                        !original ||
                        !/^https?:\/\//i.test(original) ||
                        /\/thumbnails\//i.test(original)
                    ) {
                        return;
                    }

                    const dims = await probeHttpImageDimensionsForLayout(
                        undefined,
                        repairQiniuPublicUrl(original),
                    );
                    if (
                        cancelled ||
                        !dims ||
                        dims.width <= 0 ||
                        dims.height <= 0 ||
                        isLikelyOssThumbnailPixelSize(dims.width, dims.height)
                    ) {
                        return;
                    }

                    const sizeLabel = `${dims.width}×${dims.height}`;
                    const cur = parsePreviewSizeLabel(
                        (nodePropRef.current.settings as Record<string, unknown> | undefined)
                            ?.previewActualSize,
                    );
                    // 已与原图像素一致则不再写，避免 previewActualSize 依赖导致循环
                    if (cur && cur.w === dims.width && cur.h === dims.height) {
                        return;
                    }
                    updateNode(node.id, {
                        settings: {
                            previewActualSize: sizeLabel,
                            previewSize: sizeLabel,
                        },
                    });
                } catch {
                    /* 尺寸纠偏非致命 */
                }
            })();
            return () => {
                cancelled = true;
            };
        }, [
            isCompactImageWidget,
            isVideoNode,
            node,
            node.id,
            node.content,
            updateNode,
            (node.settings as Record<string, unknown> | undefined)?._ossRemoteUrl,
            (node.settings as Record<string, unknown> | undefined)?._ossThumbnailUrl,
            (node.settings as Record<string, unknown> | undefined)
                ?.activeGenerationVersionIndex,
            (node.settings as Record<string, unknown> | undefined)?.selectedMjImageIndex,
            (node.settings as Record<string, unknown> | undefined)?.previewActualSize,
        ]);

        const compactNodeLatestMediaSrc = useMemo(() => {
        if (!isCompactImageWidget) return undefined;
        const settings = (node.settings || {}) as Record<string, unknown>;
        const generated = settings.generatedImages as
            | Array<{ thumbUrl?: string; fullUrl?: string; url?: string }>
            | undefined;
        const generatedItem = generated?.[0];
        const ossDisplay = !isVideoNode ? getGenNodeOssDisplayUrl(node) : '';
        const ossThumbSetting =
            typeof settings._ossThumbnailUrl === 'string'
                ? settings._ossThumbnailUrl.trim()
                : '';
        const ossOriginal = getGenNodeOssOriginalUrl(node);
        const raw = (node.content ?? settings.generatedImageUrl) as unknown;
        const directContent = typeof raw === 'string' ? raw.trim() : '';
        const fullUrlHint =
            (generatedItem as { _remoteFullUrl?: string } | undefined)?._remoteFullUrl ||
            generatedItem?.fullUrl ||
            generatedItem?.url ||
            ossOriginal ||
            undefined;
        if (isVideoNode) {
            const candidates = [
                ossOriginal,
                generatedItem?.fullUrl,
                generatedItem?.url,
                directContent,
                generatedItem?.thumbUrl,
            ];
            return candidates
                .find((u): u is string => {
                    if (typeof u !== 'string' || !u.trim()) return false;
                    const t = u.trim();
                    if (isLikelyVideoDisplayUrl(t)) return true;
                    return !isLikelyImageDisplayUrl(t);
                })
                ?.trim();
        }
        // 画布只认轻量预览：thumbnails/ 或服务端 512 缩放；裸 images/ 永不上屏。
        const thumbCandidates = [
            ossDisplay,
            ossThumbSetting,
            generatedItem?.thumbUrl,
            directContent,
            ossOriginal,
        ]
            .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
            .map((u) => ensureOssCanvasThumbDisplayUrl(u.trim()))
            .filter((u) => u.length > 0)
            .filter(
                (u) =>
                    /\/thumbnails\//i.test(u) ||
                    hasOssServerThumbProcess(u) ||
                    isGenNodeCanvasThumbDisplayUrl(u, { fullUrlHint }),
            )
            .filter(
                (u) =>
                    !/\/images\//i.test(u) ||
                    /\/thumbnails\//i.test(u) ||
                    hasOssServerThumbProcess(u),
            );
        // thumbnails/ 优先于 images/?process
        const preferThumbFolder = thumbCandidates.find((u) => /\/thumbnails\//i.test(u));
        return preferThumbFolder || thumbCandidates[0];
        }, [isCompactImageWidget, isVideoNode, node]);

        const compactGenImgRaw = isCompactImageWidget
        ? (() => {
              const settings = (node.settings || {}) as Record<string, unknown>;
              const generated = (settings.generatedImages as
                  | Array<{ thumbUrl?: string; fullUrl?: string; url?: string }>
                  | undefined) || [];
              const generatedItem = generated[0];
              const fullUrlHint =
                  (generatedItem as { _remoteFullUrl?: string } | undefined)?._remoteFullUrl ||
                  generatedItem?.fullUrl ||
                  generatedItem?.url ||
                  getGenNodeOssOriginalUrl(node) ||
                  undefined;
              const resolvedPreview = compactSingleResolvedPreviewUrl.trim();
              const latestThumb = compactNodeLatestMediaSrc?.trim() || '';
              const raw = (node.content ?? settings.generatedImageUrl) as unknown;
              const directContent = typeof raw === 'string' ? raw.trim() : '';
              const ossThumbSetting =
                  typeof settings._ossThumbnailUrl === 'string'
                      ? settings._ossThumbnailUrl.trim()
                      : '';
              const canvasPreview =
                  typeof settings._canvasDisplayPreviewUrl === 'string'
                      ? String(settings._canvasDisplayPreviewUrl).trim()
                      : '';
              const nodeThumb =
                  typeof (node as { thumbnailUrl?: string }).thumbnailUrl === 'string'
                      ? String((node as { thumbnailUrl?: string }).thumbnailUrl).trim()
                      : '';
              /**
               * 【点击闪修复】轻壳记忆的最近成功展示 URL（canvasNodeMediaMemory，仅记录 load 成功的缩略图）：
               * 完整节点首帧与轻壳同一 URL，直接命中浏览器解码缓存，避免「轻壳 → 完整节点」切换时
               * `<img>` 重挂 + 本地缓存异步解析未就绪造成的空白一瞬。仅作同步链取不到时的兜底，
               * 不抢最新结果的优先级；多版本切换仍由 compactSelectionMediaKey / 异步解析收敛。
               * 必须属于当前主图 URL，否则本地缓存点开旧结果会继续显示最新一张。
               */
              const rememberedBridge = (() => {
                  const remembered = getRememberedCanvasNodeMediaSrc(node.id).trim();
                  if (!remembered) return '';
                  if (isLikelyVideoDisplayUrl(remembered)) return '';
                  if (!isLikelyImageDisplayUrl(remembered)) return '';
                  const currentUrls = [
                      directContent,
                      ossThumbSetting,
                      generatedItem?.thumbUrl,
                      canvasPreview,
                      nodeThumb,
                  ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
                  if (currentUrls.some((u) => u === remembered || isSameCanvasMediaSrc(u, remembered))) {
                      return remembered;
                  }
                  return '';
              })();

              if (isVideoNode) {
                  const ossThumb = ossThumbSetting;
                  const rootPoster =
                      typeof (node as { videoPosterUrl?: string }).videoPosterUrl === 'string'
                          ? String((node as { videoPosterUrl?: string }).videoPosterUrl).trim()
                          : '';
                  const settingsPoster =
                      typeof settings.videoPosterUrl === 'string'
                          ? String(settings.videoPosterUrl).trim()
                          : '';
                  // 本地缓存：盘上 preview / videoPoster 优先；对齐 19-特稳「抽帧落盘后立刻当封面」
                  if (isCanvasLocalCacheMode()) {
                      const syncThumb = getCanvasGenNodeThumbSyncUrl(node);
                      if (
                          syncThumb &&
                          isLikelyImageDisplayUrl(syncThumb) &&
                          !isLikelyVideoDisplayUrl(syncThumb)
                      ) {
                          return syncThumb;
                      }
                      if (resolvedPreview) return resolvedPreview;
                  }
                  for (const u of [
                      generatedItem?.thumbUrl,
                      ossThumb,
                      rootPoster,
                      settingsPoster,
                      canvasPreview,
                      directContent,
                  ]) {
                      const s = typeof u === 'string' ? u.trim() : '';
                      if (s && isLikelyImageDisplayUrl(s) && !isLikelyVideoDisplayUrl(s)) return s;
                  }
                  if (resolvedPreview) return resolvedPreview;
                  // 本地缓存：无封面时不要回退 mp4（避免轻壳挂视频顶堆）；OSS 仍可回退播放链
                  if (isCanvasLocalCacheMode()) return rememberedBridge || undefined;
                  const playback = latestThumb || directContent;
                  if (playback && isLikelyVideoDisplayUrl(playback)) return playback;
                  if (playback && !isLikelyImageDisplayUrl(playback)) return playback;
                  return rememberedBridge || undefined;
              }

              if (rememberedBridge) return rememberedBridge;

              const asCanvasThumb = (u: string | undefined | null): string | undefined => {
                  const raw = String(u || '').trim();
                  if (!raw) return undefined;
                  const ensured = ensureOssCanvasThumbDisplayUrl(repairQiniuPublicUrl(raw));
                  if (!ensured) return undefined;
                  if (/\/thumbnails\//i.test(ensured) || hasOssServerThumbProcess(ensured)) {
                      return ensured;
                  }
                  if (
                      isGenNodeCanvasThumbDisplayUrl(ensured, { fullUrlHint }) &&
                      !/\/images\//i.test(ensured)
                  ) {
                      return ensured;
                  }
                  return undefined;
              };

              if (latestThumb) {
                  const t = asCanvasThumb(latestThumb);
                  if (t) return t;
              }
              {
                  const t = asCanvasThumb(ossThumbSetting);
                  if (t) return t;
              }
              if (resolvedPreview) return resolvedPreview;
              if (isCanvasLocalCacheMode()) {
                  const localThumb = getCanvasGenNodeThumbSyncUrl(node);
                  if (localThumb) return localThumb;
              }
              {
                  const t = asCanvasThumb(directContent);
                  if (t) return t;
              }

              const batchReferenceThumb = (() => {
                  const hasOutput =
                      Boolean(directContent) ||
                      Boolean(generatedItem?.thumbUrl || generatedItem?.fullUrl || generatedItem?.url) ||
                      Boolean(ossThumbSetting) ||
                      Boolean(canvasPreview);
                  if (hasOutput) return '';
                  const thumb = typeof settings._batchReferenceThumb === 'string'
                      ? settings._batchReferenceThumb.trim()
                      : '';
                  if (!thumb || !isLikelyImageDisplayUrl(thumb) || isLikelyVideoDisplayUrl(thumb)) return '';
                  return thumb;
              })();
              if (batchReferenceThumb) {
                  return asCanvasThumb(batchReferenceThumb) || batchReferenceThumb;
              }

              const multiFallback = pickCompactMultiThumbList(settings)
                  .map((u) => asCanvasThumb(u))
                  .find((u): u is string => Boolean(u));
              if (multiFallback) return multiFallback;

              // OSS：仅接受可生成 512 展示链的原图；七牛裸 images/ 返回空并后台补 thumbnails/。
              if (isGlobalOssUploadEnabled()) {
                  const fromOriginal = asCanvasThumb(getGenNodeOssOriginalUrl(node));
                  if (fromOriginal) return fromOriginal;
                  const ossDisp = getGenNodeOssDisplayUrl(node);
                  if (ossDisp && isOssPublicHttpUrl(ossDisp)) return ossDisp;
                  const localThumb = getCanvasGenNodeThumbSyncUrl(node);
                  if (localThumb) return localThumb;
                  if (ossDisp) return ossDisp;
                  return undefined;
              }

              // 本地缓存：禁止回退原图（渐进解码黑块 + 拖动掉帧）
              if (isCanvasLocalCacheMode()) {
                  return rememberedBridge || undefined;
              }
              const fallbackOriginal = [
                  generatedItem?.fullUrl,
                  generatedItem?.url,
                  getGenNodeOssOriginalUrl(node),
              ]
                  .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
                  .map((u) => u.trim())
                  .find((u) => !isGenNodeCanvasThumbDisplayUrl(u, { fullUrlHint }));
              return fallbackOriginal || rememberedBridge || undefined;
          })()
        : undefined;
        /**
         * 全局 OSS：content 已是 HTTPS 缩略图（thumbnails/），直连 <img>，避免 useLazyContents 转圈。
         * 本地 convertFileSrc preview（asset.localhost/.../thumbnails/）同样直连，禁止再走懒加载读原图。
         * 裸 images/ 原图禁止进入节点展示。
         */
        const compactGenImgIsOssHttp =
        typeof compactGenImgRaw === 'string' &&
        (isTauriLocalPreviewDisplayUrl(compactGenImgRaw.trim()) ||
            (/^https?:\/\//i.test(compactGenImgRaw.trim()) &&
                (/\/thumbnails\//i.test(compactGenImgRaw) ||
                    hasOssServerThumbProcess(compactGenImgRaw) ||
                    (isOssPublicHttpUrl(compactGenImgRaw.trim()) &&
                        !/\/images\//i.test(compactGenImgRaw)))));
        // qiaodomayi：生成中不卸旧成片，留给毛玻璃轻壳 + 任务遮罩
        const compactMediaDisplaySuppressed = false;
        // 部分模型 node.content 可能为 content_ref，需懒加载为 blob/data 才能在 <img> 中显示
        // 视频 blob/mp4 不走 useLazyContents（会被当成图片 preview 解析失败）
        const compactGenImgLazyInput =
        compactMediaDisplaySuppressed
            ? []
            : compactGenImgRaw && !compactGenImgIsOssHttp
              ? isVideoNode && isLikelyVideoDisplayUrl(compactGenImgRaw)
                  ? []
                  : [compactGenImgRaw]
              : [];
        const compactGenImgResolved = useLazyContents(compactGenImgLazyInput, {
            usePreview: true,
            preferConstantDisplay: !compactMediaDisplaySuppressed,
        }
        );
        const compactGenImgResolvedContent = compactGenImgResolved[0]?.content;
        const compactGenImgLazyLoading = Boolean(
        compactGenImgRaw && !compactGenImgIsOssHttp && compactGenImgResolved[0]?.isLoading,
        );
        const compactGenImgResolvedSrc = compactGenImgIsOssHttp
        ? compactGenImgRaw
        : compactGenImgResolvedContent ?? compactGenImgRaw;
        const compactRenderableGenImgSrc =
        typeof compactGenImgResolvedSrc === 'string' && !contentStore.isContentRef(compactGenImgResolvedSrc)
            ? compactGenImgResolvedSrc
            : undefined;
        useEffect(() => {
        const next = typeof compactRenderableGenImgSrc === 'string' ? compactRenderableGenImgSrc.trim() : '';
        if (next.length > 0) {
            if (
                isGlobalOssUploadEnabled() &&
                !isVideoNode &&
                /\/images\//i.test(next) &&
                !/\/thumbnails\//i.test(next) &&
                !hasOssServerThumbProcess(next)
            ) {
                compactStableMediaSrcRef.current = undefined;
                return;
            }
            compactStableMediaSrcRef.current = compactRenderableGenImgSrc;
            return;
        }
        if (!compactGenImgRaw) {
            compactStableMediaSrcRef.current = undefined;
        }
        }, [compactRenderableGenImgSrc, compactGenImgRaw, isVideoNode]);

        // 多结果切换主图后立刻丢掉粘滞预览，避免点击节点时仍闪回上一张
        const compactSelectionMediaKey = [
            typeof node.content === 'string' ? node.content.trim() : '',
            String((node.settings as Record<string, unknown> | undefined)?.activeGenerationVersionIndex ?? ''),
            String((node.settings as Record<string, unknown> | undefined)?._ossThumbnailUrl ?? ''),
            String((node.settings as Record<string, unknown> | undefined)?._ossRemoteUrl ?? ''),
            String((node.settings as Record<string, unknown> | undefined)?._contentAssetId ?? ''),
            String((node.settings as Record<string, unknown> | undefined)?._localCacheAssetId ?? ''),
            String((node.settings as Record<string, unknown> | undefined)?._canvasDisplayPreviewUrl ?? ''),
            String((node as { thumbnailUrl?: string }).thumbnailUrl ?? ''),
            String(
                ((node.settings as Record<string, unknown> | undefined)?.generatedImages as
                    | Array<{ thumbUrl?: string }>
                    | undefined)?.[0]?.thumbUrl ?? '',
            ),
        ].join('\0');
        const compactSelectionMediaKeyRef = useRef(compactSelectionMediaKey);
        const compactSelectionChanged =
            compactSelectionMediaKeyRef.current !== compactSelectionMediaKey;
        if (compactSelectionChanged) {
            compactSelectionMediaKeyRef.current = compactSelectionMediaKey;
            compactStableMediaSrcRef.current = undefined;
            const remembered = getRememberedCanvasNodeMediaSrc(node.id);
            const nextMain = [
                typeof node.content === 'string' ? node.content : '',
                String((node.settings as Record<string, unknown> | undefined)?._ossThumbnailUrl ?? ''),
                String((node.settings as Record<string, unknown> | undefined)?._canvasDisplayPreviewUrl ?? ''),
            ]
                .map((value) => String(value || '').trim())
                .find(Boolean);
            if (remembered && nextMain && !isSameCanvasMediaSrc(remembered, nextMain)) {
                forgetRememberedCanvasNodeMediaSrc(node.id);
            }
        }
        useEffect(() => {
            if (!compactSelectionChanged) return;
            setCompactSingleImagePreviewFailed(false);
        }, [compactSelectionChanged, compactSelectionMediaKey]);

        const stickyCompactSrc =
            !compactSelectionChanged ? compactStableMediaSrcRef.current : undefined;
        const stickyIsBareOssOriginal =
            typeof stickyCompactSrc === 'string' &&
            /\/images\//i.test(stickyCompactSrc) &&
            !/\/thumbnails\//i.test(stickyCompactSrc) &&
            !hasOssServerThumbProcess(stickyCompactSrc);
        if (stickyIsBareOssOriginal && isGlobalOssUploadEnabled() && !isVideoNode) {
            compactStableMediaSrcRef.current = undefined;
        }
        /** GIF / SVG 结果（GPT Image 2.6 等）：缩略图会抽成静态首帧，节点直接挂原文件才能播放动画 / 保持矢量 */
        const compactAnimatedOriginalSrc = useMemo(() => {
            if (!isCompactImageWidget || isVideoNode) return '';
            const settings = (node.settings || {}) as Record<string, unknown>;
            const generatedItem = (settings.generatedImages as
                | Array<{ fullUrl?: string; url?: string; _remoteFullUrl?: string }>
                | undefined)?.[0];
            const isAnimatedOrVector = (u: string) =>
                /^data:image\/(gif|svg\+xml)[;,]/i.test(u) ||
                (/^(https?:|blob:)/i.test(u) && /\.(gif|svg)(\?|#|$)/i.test(u)) ||
                (/^https?:\/\/asset\.localhost\//i.test(u) && /\.(gif|svg)(\?|#|$)/i.test(u));
            return [
                getGenNodeOssOriginalUrl(node),
                generatedItem?._remoteFullUrl,
                generatedItem?.fullUrl,
                generatedItem?.url,
                typeof settings._ossRemoteUrl === 'string' ? settings._ossRemoteUrl : '',
                typeof node.content === 'string' ? node.content : '',
            ]
                .map((u) => String(u || '').trim())
                .find((u) => u && isAnimatedOrVector(u)) || '';
        }, [isCompactImageWidget, isVideoNode, node]);
        const compactGenImgSrc = compactMediaDisplaySuppressed
            ? undefined
            : compactAnimatedOriginalSrc ||
              compactRenderableGenImgSrc ||
              (stickyIsBareOssOriginal && isGlobalOssUploadEnabled() && !isVideoNode
                  ? undefined
                  : stickyCompactSrc);
        /** 紧凑绘画节点单图模式：检测到遗留多图字段时裁剪为一张，避免点击节点弹出多图宫格 */
        // 灯箱兜底用：节点当前可见 URL（在 useCallback 中通过 ref 读取最新值，避免重建 callback）
        const compactGenImgSrcRef = useRef<string | undefined>(compactGenImgSrc);
        compactGenImgSrcRef.current = compactGenImgSrc;
        /** 全局 OSS 视频：node.content 可能是 poster，播放须用 _ossRemoteUrl / generatedImages.fullUrl */
        const compactGenVideoPlaybackSrc = useMemo(() => {
        if (!isCompactImageWidget || !isVideoNode) return compactGenImgSrc;
        // 再次生成抑制期：禁止回退到旧播放链（含尚未落地 clearPatch 的一帧）
        if (compactMediaDisplaySuppressed) return undefined;
        const settings = (node.settings || {}) as Record<string, unknown>;
        const rejectCoverAsPlayback = (u: string): boolean => {
            const s = u.trim();
            if (!s) return true;
            // 软截帧 / 图片封面绝不能进 <video src>
            if (isLikelyImageDisplayUrl(s)) return true;
            if (/(?:\?|&)vframe\/jpg\b/i.test(s)) return true;
            if (/(?:\?|&)x-oss-process=video\/snapshot\b/i.test(s)) return true;
            return false;
        };
        const cachedPlayback =
            typeof settings._localVideoPlaybackUrl === 'string'
                ? settings._localVideoPlaybackUrl.trim()
                : '';
        const generatedPlayback = (
            settings.generatedImages as Array<{ fullUrl?: string; url?: string }> | undefined
        )?.[0];
        const generatedVideoUrl = [generatedPlayback?.fullUrl, generatedPlayback?.url]
            .find(
                (u) =>
                    typeof u === 'string' &&
                    u.trim() &&
                    isLikelyVideoDisplayUrl(u.trim()) &&
                    !rejectCoverAsPlayback(u.trim()),
            )
            ?.trim();
        const contentPlayback = typeof node.content === 'string' ? node.content.trim() : '';
        const isSharedPreviewNode = Boolean(settings._isSharedPreviewNode);
        // 本地缓存：只认当前缓存根上的原片；分享预览沙盒例外，直接播公开 HTTPS 原片。
        if (isCanvasLocalCacheMode() && !isSharedPreviewNode) {
            const diskPlayback = [
                compactLocalVideoAssetUrl.trim(),
                cachedPlayback,
                generatedVideoUrl,
                contentPlayback,
            ].find((url) => isLocalDiskVideoPlaybackUrl(url));
            return diskPlayback;
        }
        // 回传时已写入的盘路径：选中立即播，勿等 async convertFileSrc
        if (cachedPlayback && isLikelyVideoDisplayUrl(cachedPlayback) && !rejectCoverAsPlayback(cachedPlayback)) {
            return cachedPlayback;
        }
        const localAssetPlayback = compactLocalVideoAssetUrl.trim();
        if (localAssetPlayback && isLikelyVideoDisplayUrl(localAssetPlayback) && !rejectCoverAsPlayback(localAssetPlayback)) {
            return localAssetPlayback;
        }
        const ossPlayback =
            getGenNodeOssVideoPlaybackUrl(node) ||
            getGenNodeOssOriginalUrl(node);
        if (ossPlayback && !rejectCoverAsPlayback(ossPlayback)) {
            return repairQiniuPublicUrl(ossPlayback);
        }
        const generatedItem = (
            settings.generatedImages as Array<{ fullUrl?: string; url?: string }> | undefined
        )?.[0];
        const fromGenerated = [
            generatedItem?.fullUrl,
            generatedItem?.url,
        ]
            .find(
                (u) =>
                    typeof u === 'string' &&
                    u.trim() &&
                    isLikelyVideoDisplayUrl(u.trim()) &&
                    !rejectCoverAsPlayback(u.trim()),
            )
            ?.trim();
        if (fromGenerated) return fromGenerated;
        const content = typeof node.content === 'string' ? node.content.trim() : '';
        // content 在 OSS 下多为封面，禁止回落为播放源
        if (
            content &&
            isLikelyVideoDisplayUrl(content) &&
            !rejectCoverAsPlayback(content) &&
            !isLikelyImageDisplayUrl(content)
        ) {
            return content;
        }
        return typeof compactGenImgSrc === 'string' &&
            isLikelyVideoDisplayUrl(compactGenImgSrc) &&
            !rejectCoverAsPlayback(compactGenImgSrc)
            ? compactGenImgSrc
            : undefined;
        }, [
            isCompactImageWidget,
            isVideoNode,
            compactMediaDisplaySuppressed,
            node,
            compactGenImgSrc,
            compactLocalVideoAssetUrl,
        ]);

        useEffect(() => {
        const isSharedPreviewNode = Boolean((node.settings as Record<string, unknown> | undefined)?._isSharedPreviewNode);
        if (!isCompactImageWidget || !isVideoNode || !isCanvasLocalCacheMode() || isSharedPreviewNode) {
            setCompactLocalVideoAssetUrl('');
            return;
        }
        const rememberedDisk = [
            typeof (node.settings as Record<string, unknown> | undefined)?._localVideoPlaybackUrl === 'string'
                ? String((node.settings as Record<string, unknown>)._localVideoPlaybackUrl).trim()
                : '',
            typeof node.content === 'string' ? node.content.trim() : '',
        ].find((url) => isLocalDiskVideoPlaybackUrl(url));
        if (rememberedDisk) setCompactLocalVideoAssetUrl(rememberedDisk);
        let cancelled = false;
        void (async () => {
            // 落盘可能比节点回传晚一拍；远程链先上屏时也要换成磁盘原片。
            for (let attempt = 0; attempt < 12; attempt++) {
                if (cancelled) return;
                const convertSrc = await resolveLocalDiskVideoPlaybackUrl(nodePropRef.current);
                if (isLocalDiskVideoPlaybackUrl(convertSrc)) {
                    if (cancelled) return;
                    setCompactLocalVideoAssetUrl(convertSrc);
                    const latest = (nodePropRef.current.settings || {}) as Record<string, unknown>;
                    const cached =
                        typeof latest._localVideoPlaybackUrl === 'string'
                            ? latest._localVideoPlaybackUrl.trim()
                            : '';
                    if (cached !== convertSrc) {
                        try {
                            updateNode(nodePropRef.current.id, {
                                settings: { _localVideoPlaybackUrl: convertSrc },
                            });
                        } catch {
                            /* ignore */
                        }
                    }
                    return;
                }
                await new Promise((r) => setTimeout(r, attempt < 3 ? 80 : 200));
            }
        })();
        return () => {
            cancelled = true;
        };
        }, [
        isCompactImageWidget,
        isVideoNode,
        node.id,
        node.content,
        (node.settings as Record<string, unknown> | undefined)?._contentAssetId,
        (node.settings as Record<string, unknown> | undefined)?._localCacheAssetId,
        (node.settings as Record<string, unknown> | undefined)?._assetId,
        (node.settings as Record<string, unknown> | undefined)?._localVideoPlaybackUrl,
        (node.settings as Record<string, unknown> | undefined)?.generatedImages,
        (node as { _contentAssetId?: string })._contentAssetId,
        updateNode,
        ]);

        const compactCurrentResultKey = useMemo(() => {
        if (!isCompactImageWidget) return '';
        const src = isVideoNode
            ? (compactNodeLatestMediaSrc || compactGenVideoPlaybackSrc)
            : (compactNodeLatestMediaSrc || compactGenImgSrc);
        return typeof src === 'string' ? src.trim() : '';
        }, [
        isCompactImageWidget,
        isVideoNode,
        compactNodeLatestMediaSrc,
        compactGenVideoPlaybackSrc,
        compactGenImgSrc,
        ]);

        useEffect(() => {
        setCompactSingleImagePreviewFailed(false);
        }, [compactGenImgSrc, compactGenVideoPlaybackSrc, node.id]);

        useEffect(() => {
        setCompactVideoFrameReady(false);
        }, [compactGenVideoPlaybackSrc, node.id]);

        /** MJ 复合图已占位（等切四图）：有预览内容时不再盖生成动画 */
        const mjCompositePlaceholderReady = useMemo(() => {
            if (!isCompactImageWidget) return false;
            const settings = (node.settings || {}) as Record<string, unknown>;
            if (settings.mjNeedsSplit !== true) return false;
            if (String(node.content || '').trim()) return true;
            const gens = settings.generatedImages;
            return Array.isArray(gens) && gens.length > 0;
        }, [isCompactImageWidget, node.content, node.settings]);

        /** 历史列表通常最新在前：只认该节点最新一条是否仍为 generating */
        const hasGeneratingHistoryForNodeRaw = useMemo(() => {
        // 复合图已上屏占位：切四图期间历史仍可能是 generating，但节点不要继续转圈
        if (mjCompositePlaceholderReady) return false;
        if (nodeRuntimeGenerating) return true;
        for (const h of generationHistory) {
            if (h.sourceNodeId !== node.id) continue;
            if (isAuxDownstreamHistoryItem(h) && String(h.targetPreviewId || '') !== node.id) continue;
            return isHistoryItemActivelyGenerating(h);
        }
        return false;
        }, [generationHistory, node.id, nodeRuntimeGenerating, mjCompositePlaceholderReady]);

        /** 复合图占位就绪：立刻摘本地生成壳与 DOM 秒表（切四图继续后台进行） */
        useEffect(() => {
            if (!mjCompositePlaceholderReady) return;
            setLocalGenerating(false);
            setNodeGeneratingVisual(node.id, false);
            const settings = (node.settings || {}) as Record<string, unknown>;
            if (!node.isGenerating && settings.isGenerating !== true) return;
            updateNode(node.id, {
                isGenerating: false,
                settings: {
                    ...settings,
                    isGenerating: false,
                    progress:
                        typeof settings.progress === 'number'
                            ? Math.max(Number(settings.progress), 99)
                            : 99,
                    mjNeedsSplit: true,
                    error: null,
                },
            });
        }, [
            mjCompositePlaceholderReady,
            node.id,
            node.isGenerating,
            node.settings,
            updateNode,
        ]);

        /**
         * 修复「历史已 completed、节点仍转圈」分裂态：
         * 该节点最新历史已终态时，强制收起本地生成壳与 DOM 秒表，并尽量回填展示图。
         */
        useEffect(() => {
            if (!isCompactImageWidget) return;
            if (hasGeneratingHistoryForNodeRaw || nodeRuntimeGenerating) return;
            let latest: HistoryItem | undefined;
            for (const h of generationHistory) {
                if (h.sourceNodeId !== node.id) continue;
                latest = h;
                break;
            }
            if (!latest || latest.status === 'generating') return;

            setLocalGenerating(false);
            setNodeGeneratingVisual(node.id, false);

            const settings = (node.settings || {}) as Record<string, unknown>;
            const historyDisplay =
                String(
                    latest.thumbnailUrl ||
                        latest._ossThumbnailUrl ||
                        latest.url ||
                        '',
                ).trim();
            const historyAsset = String(latest._assetId || '').trim();
            const nodeAsset = String(
                settings._assetId || settings._contentAssetId || node._contentAssetId || '',
            ).trim();
            const content = String(node.content || '').trim();
            const nodeEmpty = !content;
            const contentIsRemoteNonOss =
                /^https?:\/\//i.test(content) &&
                !isOssPublicHttpUrl(content) &&
                !isTauriLocalPreviewDisplayUrl(content);
            const historyDisplayUsable =
                Boolean(historyDisplay) &&
                (isTauriLocalPreviewDisplayUrl(historyDisplay) ||
                    historyDisplay.startsWith('blob:') ||
                    historyDisplay.startsWith('data:') ||
                    (isOssPublicHttpUrl(historyDisplay) &&
                        (/\/thumbnails\//i.test(historyDisplay) ||
                            hasOssServerThumbProcess(historyDisplay))));
            const stillMarkedGenerating =
                !!node.isGenerating || settings.isGenerating === true;
            const completed = latest.status === 'completed';
            // 最新一条已成功，节点却还挂着上一次的失败：成片回传被丢时只剩历史是对的
            const staleError =
                completed &&
                Boolean(
                    String(node.errorMsg || '').trim() ||
                        (typeof settings.error === 'string' && settings.error.trim()) ||
                        (typeof settings.errorMsg === 'string' && settings.errorMsg.trim()),
                );
            // 视频节点：content 只是封面，播放必须另写 _ossRemoteUrl / generatedImages，否则点开是图
            const historyPlayback = isVideoNode && completed
                ? [latest._ossRemoteUrl, latest.originalUrl, latest.url]
                      .map((u) => String(u || '').trim())
                      .find(
                          (u) =>
                              /^https?:\/\//i.test(u) &&
                              isLikelyVideoDisplayUrl(u) &&
                              !isLikelyImageDisplayUrl(u),
                      ) || ''
                : '';
            const nodePlayback = isVideoNode
                ? String(
                      getGenNodeOssVideoPlaybackUrl(node) ||
                          (settings.generatedImages as Array<{ fullUrl?: string }> | undefined)?.[0]?.fullUrl ||
                          '',
                  ).trim()
                : '';
            const needPlayback = Boolean(historyPlayback && historyPlayback !== nodePlayback);
            const needAsset = Boolean(historyAsset && historyAsset !== nodeAsset);
            const needContent = Boolean(
                historyDisplayUsable &&
                    historyDisplay !== content &&
                    (nodeEmpty || contentIsRemoteNonOss || staleError || needPlayback),
            );
            if (!stillMarkedGenerating && !needAsset && !needContent && !staleError && !needPlayback) return;
            if (staleError || needPlayback) forgetRememberedCanvasNodeMediaSrc(node.id);

            updateNode(node.id, {
                isGenerating: false,
                ...(staleError ? { errorMsg: undefined } : {}),
                ...(needContent
                    ? { content: historyDisplay, _contentAssetId: historyAsset || undefined }
                    : {}),
                ...(needPlayback && latest.videoPosterUrl ? { videoPosterUrl: latest.videoPosterUrl } : {}),
                settings: {
                    ...settings,
                    isGenerating: false,
                    ...(staleError ? { error: null, errorMsg: undefined } : {}),
                    ...(needPlayback
                        ? {
                              _ossRemoteUrl: historyPlayback,
                              _localVideoPlaybackUrl: undefined,
                              generatedImages: [
                                  {
                                      id: latest.id,
                                      thumbUrl: latest.videoPosterUrl || latest.thumbnailUrl || '',
                                      fullUrl: historyPlayback,
                                      createdAt: Date.now(),
                                  },
                              ],
                              ...(latest.videoPosterUrl ? { videoPosterUrl: latest.videoPosterUrl } : {}),
                          }
                        : {}),
                    progress:
                        typeof latest.progress === 'number'
                            ? latest.progress
                            : latest.status === 'completed'
                              ? 100
                              : 0,
                    ...(needAsset || needContent
                        ? {
                              _assetId: historyAsset || settings._assetId,
                              _contentAssetId: historyAsset || settings._contentAssetId,
                              _localCacheAssetId: historyAsset || settings._localCacheAssetId,
                              ...(contentIsRemoteNonOss
                                  ? {
                                        _globalOssUrlOnly: false,
                                        _ossUrlOnlyMode: false,
                                        _ossRemoteUrl: undefined,
                                    }
                                  : {}),
                          }
                        : {}),
                    ...(needContent && isOssPublicHttpUrl(historyDisplay)
                        ? {
                              _ossThumbnailUrl:
                                  latest._ossThumbnailUrl ||
                                  settings._ossThumbnailUrl ||
                                  historyDisplay,
                          }
                        : {}),
                },
            });
        }, [
            isCompactImageWidget,
            isVideoNode,
            hasGeneratingHistoryForNodeRaw,
            nodeRuntimeGenerating,
            generationHistory,
            node.id,
            node.content,
            node.errorMsg,
            node.isGenerating,
            node.settings,
            updateNode,
        ]);

        const compactResultMatchesReturnedKey =
        compactCurrentResultKey.length > 0 &&
        compactCurrentResultKey === compactReturnedMediaKeyRef.current;

        const compactResultArrivedForCurrentRun =
        compactResultMatchesReturnedKey ||
        (sawGlobalGeneratingForCompactRef.current &&
            compactCurrentResultKey.length > 0 &&
            compactCurrentResultKey !== compactGenerationStartMediaKeyRef.current);

        /** 成片已上屏：立刻摘生产动画，避免遮罩拿结果图/mp4 当装饰底继续转、悬停再被 scale 放大 */
        const mediaResultOnScreen =
            !!isCompactImageWidget &&
            compactCurrentResultKey.length > 0 &&
            compactResultArrivedForCurrentRun;

        const compactPersistedResultReady = useMemo(() => {
        if (!isCompactImageWidget) return false;
        if (compactCurrentResultKey.length === 0) return false;
        // 再次点击生成时 localgenerating 已置位，但 node.isGenerating 可能尚未提交；
        // 若此处仍视为 settled，会立刻清遮罩/秒表（仅有旧图时最常见）。
        if (localGenerating) return false;
        // history / 秒表信号仍活跃：禁止当 settled（拖动画布时节点标记易闪断）
        if (hasGeneratingHistoryForNodeRaw || isGenerationTimerActive) return false;
        const settings = (node.settings || {}) as Record<string, unknown>;
        return !node.isGenerating && !settings.isGenerating;
        }, [
            isCompactImageWidget,
            compactCurrentResultKey,
            localGenerating,
            node.isGenerating,
            node.settings,
            hasGeneratingHistoryForNodeRaw,
            isGenerationTimerActive,
        ]);

        // 本趟结果回写才算 settled；有旧图 + 任务仍在跑时绝不能 settled
        const compactResultSettled =
            !hasGeneratingHistoryForNodeRaw &&
            !isGenerationTimerActive &&
            !localGenerating &&
            (compactResultArrivedForCurrentRun || compactPersistedResultReady);

        const hasGeneratingHistoryForNode = compactResultSettled
        ? false
        : hasGeneratingHistoryForNodeRaw;

        // 勿仅用 settings.progress∈(0,100) 判断生成中：残留进度会导致未生成时也盖住紧凑预览（误显慢速进度条）
        const isCompactGeneratingAny =
        !!isCompactImageWidget &&
        !mjCompositePlaceholderReady &&
        !mediaResultOnScreen &&
        !compactResultSettled &&
        !!(
            localGenerating ||
            nodeRuntimeGenerating ||
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating ||
            hasGeneratingHistoryForNode ||
            isGenerationTimerActive ||
            (typeof generationTimers?.[node.id] === 'number' && (generationTimers?.[node.id] as number) > 0)
        );
        const hasCompactDisplayContent =
        !!isCompactImageWidget &&
        (isVideoNode
            ? !!(compactGenVideoPlaybackSrc || compactGenImgSrc)
            : !!compactGenImgSrc && !compactSingleImagePreviewFailed);

        const compactVideoPreloadSrc = useMemo(() => {
        if (!isCompactImageWidget || !isVideoNode || compactGenImgLazyLoading) return undefined;
        const raw = compactGenVideoPlaybackSrc;
        if (!raw || typeof raw !== 'string' || contentStore.isContentRef(raw)) return undefined;
        return getVideoDisplayUrl(raw) || raw;
        }, [isCompactImageWidget, isVideoNode, compactGenVideoPlaybackSrc, compactGenImgLazyLoading]);

        const showCompactVideoMediaPending =
        !!isCompactImageWidget &&
        isVideoNode &&
        !isCompactGeneratingAny &&
        !!compactGenImgRaw &&
        (compactGenImgLazyLoading || (!!compactVideoPreloadSrc && !compactVideoFrameReady));

        /** 历史列表通常最新在前：只采纳「该节点最新一条关联记录」的失败信息，避免旧失败盖住新成功 */
        const latestNodeHistoryStatus = useMemo(() => {
        for (const h of generationHistory) {
            if (h.sourceNodeId !== node.id) continue;
            return h.status;
        }
        return undefined;
        }, [generationHistory, node.id]);
        const latestFailedHistoryErrorForNode = useMemo(() => {
        if (shouldSuppressGenNodeErrorForLatestHistory(latestNodeHistoryStatus)) {
            return undefined;
        }
        return latestNodeHistoryStatus === 'failed'
            ? (generationHistory.find((h) => h.sourceNodeId === node.id)?.errorMsg || '').trim() ||
              undefined
            : undefined;
        }, [generationHistory, latestNodeHistoryStatus, node.id]);

        const compactGenErrorDisplay = useMemo(() => {
        if (shouldSuppressGenNodeErrorForLatestHistory(latestNodeHistoryStatus)) {
            return '';
        }
        const settings = (node.settings || {}) as Record<string, unknown>;
        const parts: string[] = [];
        if (node.errorMsg?.trim()) parts.push(node.errorMsg.trim());
        const se = settings.error;
        if (se != null && se !== '')
            parts.push(typeof se === 'string' ? se : JSON.stringify(se));
        const sem = settings.errorMsg;
        if (typeof sem === 'string' && sem.trim()) parts.push(sem.trim());

        if (latestFailedHistoryErrorForNode) {
            parts.push(latestFailedHistoryErrorForNode);
        }
        const uniq = [...new Set(parts)];
        return uniq.join('\n');
        }, [
        node.errorMsg,
        node.settings,
        node.type,
        node.content,
        latestFailedHistoryErrorForNode,
        latestNodeHistoryStatus,
        isCompactImageWidget,
        hasCompactDisplayContent,
        ]);

        const isGenNodeBusyGlobal =
        !compactResultSettled &&
        !!(
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating ||
            hasGeneratingHistoryForNode ||
            isGenerationTimerActive ||
            (isCompactImageWidget && localGenerating) ||
            (typeof generationTimers?.[node.id] === 'number' && (generationTimers[node.id] as number) > 0)
        );

        const showGenNodeErrorBanner = !!compactGenErrorDisplay && !isGenNodeBusyGlobal;

        /** 本趟生成是否曾进入 global isGenerating（在 handleStartGenerate 重置） */
        const prevGlobalGeneratingForFadeRef = useRef(false);
        useEffect(() => {
        if (!isCompactImageWidget) return;
        if (compactResultSettled) return;
        const stillGenerating = !!(
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating ||
            hasGeneratingHistoryForNodeRaw ||
            isGenerationTimerActive
        );
        if (stillGenerating) {
            prevGlobalGeneratingForFadeRef.current = true;
            compactWasGeneratingRef.current = true;
        }
        if (isCompactGeneratingAny || localGenerating || stillGenerating || hasGeneratingHistoryForNodeRaw) return;
        const wasGenerating = prevGlobalGeneratingForFadeRef.current;
        // 仅在一次生成从「进行中 → 已结束」且节点上已有图时淡出；空节点不走此分支
        if (!wasGenerating || !hasCompactDisplayContent || !compactWasGeneratingRef.current) return;
        prevGlobalGeneratingForFadeRef.current = false;
        compactWasGeneratingRef.current = false;
        setCompactProgressFadeOut(true);
        }, [
        isCompactImageWidget,
        isCompactGeneratingAny,
        localGenerating,
        hasCompactDisplayContent,
        node.isGenerating,
        node.settings,
        hasGeneratingHistoryForNodeRaw,
        compactResultSettled,
        ]);

        /** 打组 executeGroup 不经 handleStartGenerate：用 history/global 同步 localGenerating 与进度淡出态 */
        useEffect(() => {
        if (!isCompactImageWidget) return;
        const globalBusy = !!(
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating ||
            hasGeneratingHistoryForNodeRaw ||
            isGenerationTimerActive
        );
        if (!globalBusy) {
            return;
        }
        if (!sawGlobalGeneratingForCompactRef.current) {
            compactGenerationStartMediaKeyRef.current = compactCurrentResultKey;
            compactReturnedMediaKeyRef.current = '';
            beginCompactPreviewClearForRegenerate();
        }
        setCompactProgressFadeOut(false);
        compactWasGeneratingRef.current = true;
        prevGlobalGeneratingForFadeRef.current = true;
        sawGlobalGeneratingForCompactRef.current = true;
        compactGlobalWasGeneratingRef.current = true;
        if (!localGenerating) setLocalGenerating(true);
        }, [
        isCompactImageWidget,
        node.isGenerating,
        node.type,
        node.content,
        node.settings,
        hasGeneratingHistoryForNodeRaw,
        localGenerating,
        compactCurrentResultKey,
        node.id,
        updateNode,
        beginCompactPreviewClearForRegenerate,
        isGenerationTimerActive,
        ]);

        /** 成片已上屏：立刻摘本地生成壳与 DOM 秒表（历史可能仍标 generating） */
        useEffect(() => {
            if (!mediaResultOnScreen) return;
            setLocalGenerating(false);
            setNodeGeneratingVisual(node.id, false);
            const settings = (node.settings || {}) as Record<string, unknown>;
            if (!node.isGenerating && settings.isGenerating !== true) return;
            updateNode(node.id, {
                isGenerating: false,
                settings: {
                    ...settings,
                    isGenerating: false,
                    progress:
                        typeof settings.progress === 'number'
                            ? Math.max(Number(settings.progress), 100)
                            : 100,
                    error: null,
                },
            });
        }, [
            mediaResultOnScreen,
            node.id,
            node.isGenerating,
            node.settings,
            updateNode,
        ]);

        /** 结果已写入节点预览或项目管理打开已有成片：立即关遮罩/DOM 生成态 */
        useEffect(() => {
        if (!isCompactImageWidget || !compactResultSettled) return;
        // 双保险：任务/历史仍活跃时绝不摘生成壳（避免秒表被 visual=false 误杀）
        if (
            hasGeneratingHistoryForNodeRaw ||
            isGenerationTimerActive ||
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating === true
        ) {
            return;
        }

        const settings = (node.settings || {}) as Record<string, unknown>;

        compactReturnedMediaKeyRef.current = compactCurrentResultKey;
        compactSuppressMediaDisplayRef.current = false;
        setNodeGeneratingVisual(node.id, false);
        setLocalGenerating(false);
        setCompactProgressFadeOut(false);
        setCompactSmoothProgressDOM(0);
        sawGlobalGeneratingForCompactRef.current = false;
        compactGlobalWasGeneratingRef.current = false;
        compactWasGeneratingRef.current = false;
        prevGlobalGeneratingForFadeRef.current = false;
        prevGlobalGeneratingForLocalRef.current = false;

        const mergedSettings = {
            ...settings,
            isGenerating: false,
            progress: 100,
            error: null,
        };

        if (node.isGenerating || settings.isGenerating === true) {
            updateNode(node.id, {
                isGenerating: false,
                nodeName: node.nodeName || (node.type === 'gen-video' ? '生成视频' : '生成图片'),
                settings: mergedSettings,
            });
        }
        }, [
        isCompactImageWidget,
        compactResultSettled,
        compactCurrentResultKey,
        node.id,
        node.type,
        node.isGenerating,
        node.settings,
        updateNode,
        setCompactSmoothProgressDOM,
        hasGeneratingHistoryForNodeRaw,
        isGenerationTimerActive,
        ]);

        /** 仅在「从生成中 → 已结束」时清理 DOM/本地态，避免点击后 isGenerating 尚未提交就被误清 */
        const wasGeneratingUiRef = useRef(false);
        useEffect(() => {
        const generatingNow = isGenNodeBusyGlobal;
        const wasGenerating = wasGeneratingUiRef.current;
        wasGeneratingUiRef.current = generatingNow;
        if (generatingNow) return;
        if (!wasGenerating) return;
        setNodeGeneratingVisual(node.id, false);
        if (isCompactImageWidget) {
            setLocalGenerating(false);
            sawGlobalGeneratingForCompactRef.current = false;
        }
        }, [isGenNodeBusyGlobal, isCompactImageWidget, node.id]);

        const compactGlobalWasGeneratingRef = useRef(false);
        const prevGlobalGeneratingForLocalRef = useRef(false);
        useEffect(() => {
        if (!isCompactImageWidget) return;
        const stillGenerating = !!(
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating ||
            hasGeneratingHistoryForNodeRaw ||
            isGenerationTimerActive
        );
        if (stillGenerating) {
            compactGlobalWasGeneratingRef.current = true;
            sawGlobalGeneratingForCompactRef.current = true;
            prevGlobalGeneratingForLocalRef.current = true;
        }
        }, [isCompactImageWidget, node.isGenerating, node.settings, hasGeneratingHistoryForNodeRaw, isGenerationTimerActive]);

        useEffect(() => {
        if (!isCompactImageWidget || !localGenerating) return;
        if (compactResultSettled) return;
        const stillGenerating = !!(
            node.isGenerating ||
            (node.settings as Record<string, unknown>)?.isGenerating ||
            hasGeneratingHistoryForNodeRaw ||
            isGenerationTimerActive
        );
        if (stillGenerating) return;
        const wasGlobalGenerating = prevGlobalGeneratingForLocalRef.current;
        const hasErr = !!node.errorMsg || !!(node.settings as Record<string, unknown>)?.error;
        if (hasErr) {
            setLocalGenerating(false);
            sawGlobalGeneratingForCompactRef.current = false;
            compactGlobalWasGeneratingRef.current = false;
            return;
        }
        // 须经历过 global isGenerating=true→false，避免有旧图时点击后误清 localGenerating
        if (!wasGlobalGenerating || !compactGlobalWasGeneratingRef.current) return;
        setLocalGenerating(false);
        sawGlobalGeneratingForCompactRef.current = false;
        compactGlobalWasGeneratingRef.current = false;
        }, [isCompactImageWidget, localGenerating, node.isGenerating, node.errorMsg, node.settings]);

        const handleCompactProgressFadeEnd = useCallback((e: React.TransitionEvent) => {
        if (e.propertyName !== 'opacity') return;
        setCompactProgressFadeOut(false);
        setCompactSmoothProgressDOM(0);
        }, [setCompactSmoothProgressDOM]);

        /** 进度层与 CSS 即时遮罩同帧对齐，避免首帧旧图透出 */
        useLayoutEffect(() => {
        if (!isCompactImageWidget) return;
        if (!isCompactGeneratingAny && !compactProgressFadeOut) return;
        setCompactSmoothProgressDOM(0);
        }, [
        isCompactImageWidget,
        isCompactGeneratingAny,
        compactProgressFadeOut,
        setCompactSmoothProgressDOM,
        ]);

        /** 与预览节点一致：命令式改框后延迟合并 state，避免立刻整表 setNodes */
        const syncCompactGenVideoNodeToIntrinsicSize = useCallback(
        (vw: number, vh: number) => {
            if (!isCompactImageWidget || !isVideoNode) return;
            if (vw <= 0 || vh <= 0) return;
            setCompactVideoIntrinsic({ w: vw, h: vh });
            applyCanvasNodeCompactMediaFitLive({
                nodeId: node.id,
                mw: vw,
                mh: vh,
                setNodes,
                currentWidth: node.width,
                currentHeight: node.height,
                hasCustomSize: (node.settings as Record<string, unknown>)?.hasCustomSize === true,
            });
        },
        [isCompactImageWidget, isVideoNode, node.id, node.width, node.height, node.settings?.hasCustomSize, setNodes]
        );

        const handleCompactVideoLoadedMetadata = useCallback(
        (e: React.SyntheticEvent<HTMLVideoElement>) => {
            if (!isCompactImageWidget || !isVideoNode) return;
            const video = e.currentTarget;
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            if (vw <= 0 || vh <= 0) return;
            syncCompactGenVideoNodeToIntrinsicSize(vw, vh);
            // 播放/选中挂载 <video> 后写回真实分辨率，供顶栏在点击节点时显示
            if (!isLikelyOssThumbnailPixelSize(vw, vh)) {
                const sizeLabel = `${vw}×${vh}`;
                const settings = (node.settings || {}) as Record<string, unknown>;
                const cur =
                    parsePreviewSizeLabel(settings.previewActualSize) ??
                    parsePreviewSizeLabel(settings.previewSize);
                const curLooksThumb =
                    !!cur && isLikelyOssThumbnailPixelSize(cur.w, cur.h);
                if (!cur || curLooksThumb || cur.w !== vw || cur.h !== vh) {
                    updateNode(node.id, {
                        settings: {
                            previewActualSize: sizeLabel,
                            previewSize: sizeLabel,
                        },
                    });
                }
            }
            // SD API / 本地 blob：loadeddata 可能晚于 metadata，避免遮罩一直盖住首帧
            setCompactVideoFrameReady(true);
            try {
                if (video.currentTime < 0.001 && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
                    video.currentTime = 0.001;
                }
            } catch {
                /* 部分浏览器禁止在 loadedmetadata 前 seek */
            }
        },
        [
            isCompactImageWidget,
            isVideoNode,
            syncCompactGenVideoNodeToIntrinsicSize,
            node.id,
            node.settings,
            updateNode,
        ]
        );

        const handleCompactVideoCanPlay = useCallback(() => {
        if (!isCompactImageWidget || !isVideoNode) return;
        setCompactVideoFrameReady(true);
        }, [isCompactImageWidget, isVideoNode]);

        const handleCompactVideoLoadedData = useCallback(() => {
        setCompactVideoFrameReady(true);
        }, []);

        const compactVideoRecoveringRef = useRef(false);
        const handleCompactVideoPlaybackError = useCallback(() => {
            if (!isVideoNode || !isCanvasLocalCacheMode() || compactVideoRecoveringRef.current) return;
            compactVideoRecoveringRef.current = true;
            void (async () => {
                try {
                    const current = nodePropRef.current;
                    for (const id of collectCompactVideoAssetIds(current)) {
                        localCacheManager.invalidateConvertFileSrcCache(id);
                    }
                    const fresh = await resolveLocalDiskVideoPlaybackUrl(current);
                    if (!isLocalDiskVideoPlaybackUrl(fresh)) return;
                    setCompactLocalVideoAssetUrl(fresh);
                    const latest = (nodePropRef.current.settings || {}) as Record<string, unknown>;
                    const cached =
                        typeof latest._localVideoPlaybackUrl === 'string'
                            ? latest._localVideoPlaybackUrl.trim()
                            : '';
                    if (cached !== fresh) {
                        updateNode(nodePropRef.current.id, {
                            settings: { _localVideoPlaybackUrl: fresh },
                        });
                    }
                } catch {
                    /* 封面仍在，播放失败留给下一次重新加载 */
                } finally {
                    compactVideoRecoveringRef.current = false;
                }
            })();
        }, [isVideoNode, updateNode]);

        /** 离屏拉 metadata：部分 CDN/代理下画布内 video 的 loadedmetadata 不稳定，与预览节点「拿到尺寸就收紧」对齐 */
        useEffect(() => {
        if (!isCompactImageWidget || !isVideoNode || !compactGenVideoPlaybackSrc) return;
        if (compactWidgetPromptOpen) return;
        const settings = (node.settings || {}) as Record<string, unknown>;
        const savedSize =
            parsePreviewSizeLabel(settings.previewActualSize) ??
            parsePreviewSizeLabel(settings.previewSize);
        // 回传已有真实尺寸时，布局由下方 effect 同步；不再为每个结果额外创建隐藏解码器。
        if (savedSize && !isLikelyOssThumbnailPixelSize(savedSize.w, savedSize.h)) return;
        // 本地缓存：convertFileSrc(mp4) 的 preload=metadata 常会把整段视频顶进 WebView 缓冲（数百 MB/条），
        // 尺寸已由 ffmpeg 封面写入 previewActualSize；禁止离屏 <video> 预拉。
        if (isCanvasLocalCacheMode()) {
            if (savedSize) {
                syncCompactGenVideoNodeToIntrinsicSize(savedSize.w, savedSize.h);
                setCompactVideoFrameReady(true);
            }
            return;
        }
        const url = getVideoDisplayUrl(compactGenVideoPlaybackSrc) || compactGenVideoPlaybackSrc;
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.muted = true;
        v.playsInline = true;
        let released = false;
        const releaseProbe = () => {
            if (released) return;
            released = true;
            v.removeEventListener('loadedmetadata', onMeta);
            v.removeEventListener('loadeddata', onReady);
            v.removeEventListener('canplay', onReady);
            v.removeEventListener('error', onErr);
            v.removeAttribute('src');
            v.load();
        };
        const onMeta = () => {
            if (v.videoWidth > 0 && v.videoHeight > 0) {
                const vw = v.videoWidth;
                const vh = v.videoHeight;
                syncCompactGenVideoNodeToIntrinsicSize(vw, vh);
                setCompactVideoFrameReady(true);
                if (!isLikelyOssThumbnailPixelSize(vw, vh)) {
                    const sizeLabel = `${vw}×${vh}`;
                    const cur =
                        parsePreviewSizeLabel(settings.previewActualSize) ??
                        parsePreviewSizeLabel(settings.previewSize);
                    const curLooksThumb =
                        !!cur && isLikelyOssThumbnailPixelSize(cur.w, cur.h);
                    if (!cur || curLooksThumb || cur.w !== vw || cur.h !== vh) {
                        updateNode(node.id, {
                            settings: {
                                previewActualSize: sizeLabel,
                                previewSize: sizeLabel,
                            },
                        });
                    }
                }
            }
            releaseProbe();
        };
        const onReady = () => setCompactVideoFrameReady(true);
        const onErr = () => releaseProbe();
        v.addEventListener('loadedmetadata', onMeta);
        v.addEventListener('loadeddata', onReady);
        v.addEventListener('canplay', onReady);
        v.addEventListener('error', onErr);
        v.src = url;
        return releaseProbe;
        }, [
            isCompactImageWidget,
            isVideoNode,
            compactGenVideoPlaybackSrc,
            compactWidgetPromptOpen,
            syncCompactGenVideoNodeToIntrinsicSize,
            node.id,
            node.settings?.previewActualSize,
            node.settings?.previewSize,
            updateNode,
        ]);

        /** 标题栏已有分辨率但 metadata 晚到：用解析尺寸包边（与预览节点一致） */
        useEffect(() => {
        if (!isCompactImageWidget || !isVideoNode || !compactGenVideoPlaybackSrc) return;
        if (compactWidgetPromptOpen) return;
        if ((node.settings as Record<string, unknown>)?.hasCustomSize) return;
        const parsed =
            parsePreviewSizeLabel((node.settings as Record<string, unknown>)?.previewActualSize) ??
            parsePreviewSizeLabel((node.settings as Record<string, unknown>)?.previewSize);
        if (!parsed) return;
        setCompactVideoIntrinsic(parsed);
        applyCanvasNodeCompactMediaFitLive({
            nodeId: node.id,
            mw: parsed.w,
            mh: parsed.h,
            setNodes,
            currentWidth: node.width,
            currentHeight: node.height,
            hasCustomSize: false,
        });
        }, [
        isCompactImageWidget,
        isVideoNode,
        compactGenVideoPlaybackSrc,
        compactWidgetPromptOpen,
        node.id,
        node.width,
        node.height,
        (node.settings as Record<string, unknown>)?.hasCustomSize,
        (node.settings as Record<string, unknown>)?.previewSize,
        (node.settings as Record<string, unknown>)?.previewActualSize,
        setNodes,
        ]);

        /** 单图绘画节点：生成流程写入的 previewActualSize 用于包边，避免仅按缩略图 natural 尺寸显示 */
        useEffect(() => {
        if (!isCompactImageWidget || isVideoNode) return;
        if ((node.settings as Record<string, unknown>)?.hasCustomSize) return;
        const parsed =
            parsePreviewSizeLabel((node.settings as Record<string, unknown>)?.previewActualSize) ??
            parsePreviewSizeLabel((node.settings as Record<string, unknown>)?.previewSize);
        if (!parsed) return;
        applyCanvasNodeCompactMediaFitLive({
            nodeId: node.id,
            mw: parsed.w,
            mh: parsed.h,
            setNodes,
            currentWidth: node.width,
            currentHeight: node.height,
            hasCustomSize: false,
        });
        }, [
        isCompactImageWidget,
        isVideoNode,
        compactGenImgSrc,
        node.id,
        node.width,
        node.height,
        (node.settings as Record<string, unknown>)?.hasCustomSize,
        (node.settings as Record<string, unknown>)?.previewSize,
        (node.settings as Record<string, unknown>)?.previewActualSize,
        setNodes,
        ]);

        useEffect(() => {
        if (!isVideoNode || !isCompactImageWidget) {
            setCompactVideoIntrinsic(null);
            return;
        }
        if (!compactGenVideoPlaybackSrc) {
            setCompactVideoIntrinsic(null);
        }
        }, [isVideoNode, isCompactImageWidget, compactGenVideoPlaybackSrc]);

        useEffect(() => {
        if (!isCompactImageWidget || !isVideoNode) {
            setCompactVideoBlobUrl(null);
            return;
        }
        const raw = compactGenVideoPlaybackSrc;
        if (!raw || !isViduStyleVideoUrl(raw)) {
            setCompactVideoBlobUrl(null);
            return;
        }
        setCompactVideoBlobUrl(raw);
        return () => setCompactVideoBlobUrl(null);
        }, [isCompactImageWidget, isVideoNode, compactGenVideoPlaybackSrc]);

        // qiaodomayiGenerationOverlay is CSS-driven. The progress probes are
        // hidden compatibility nodes, so a per-node RAF loop only wrote
        // invisible widths and competed with canvas interaction frames.

        useEffect(() => {
        if (!isCompactImageWidget) return;
        if (isVideoNode) return;
        if (!isGlobalOssUploadEnabled()) return;
        const settings = (node.settings as Record<string, unknown>) || {};
        const fromActual = parsePreviewSizeLabel(settings.previewActualSize);
        const fromPreview = parsePreviewSizeLabel(settings.previewSize);
        const fromSettings = fromActual ?? fromPreview;
        const settingsLooksLikeThumb =
            fromSettings &&
            fromSettings.w > 0 &&
            fromSettings.h > 0 &&
            isLikelyOssThumbnailPixelSize(fromSettings.w, fromSettings.h);
        const contentUrl =
            typeof node.content === 'string' ? node.content.trim() : '';
        const ossThumb = String(settings._ossThumbnailUrl || '').trim();
        const ossRemote = String(settings._ossRemoteUrl || '').trim();
        const displayIsOssThumb =
            /\/thumbnails\//i.test(contentUrl) || /\/thumbnails\//i.test(ossThumb);
        const contentIsOssOriginal =
            /^https?:\/\//i.test(contentUrl) &&
            /\/images\//i.test(contentUrl) &&
            !/\/thumbnails\//i.test(contentUrl);
        const hasOssOriginalRemote =
            isOssPublicHttpUrl(ossRemote) &&
            /\/images\//i.test(ossRemote) &&
            !/\/thumbnails\//i.test(ossRemote);
        // 展示链是 thumbnails/ 且已有 images/：禁止信任已写入的 512×…（常被误当成原图分辨率）
        const sizeUntrustedForOssThumb =
            (displayIsOssThumb || contentIsOssOriginal) &&
            (hasOssOriginalRemote || contentIsOssOriginal) &&
            (!!fromSettings
                ? isLikelyOssThumbnailPixelSize(fromSettings.w, fromSettings.h) ||
                  fromSettings.w === 512 ||
                  fromSettings.h === 512
                : true);
        if (
            fromSettings &&
            fromSettings.w > 0 &&
            fromSettings.h > 0 &&
            !settingsLooksLikeThumb &&
            !sizeUntrustedForOssThumb
        ) {
            return;
        }
        const selectedIndex = Math.max(0, Number(settings.selectedMjImageIndex ?? 0));
        const displayThumb = getGenNodeOssDisplayUrl(node, selectedIndex);
        const original =
            getGenNodeOssOriginalUrl(node, selectedIndex) ||
            (hasOssOriginalRemote ? ossRemote : '') ||
            (contentIsOssOriginal ? contentUrl : '') ||
            resolveGlobalOssThumbnailToOriginalUrl(displayThumb || contentUrl || ossThumb) ||
            '';
        if (!displayThumb && !original) return;
        let cancelled = false;
        void (async () => {
            const dims = await probeHttpImageDimensionsForLayout(
                displayThumb,
                original || undefined,
            );
            if (cancelled || !dims || dims.width <= 0 || dims.height <= 0) return;
            if (
                sizeUntrustedForOssThumb &&
                isLikelyOssThumbnailPixelSize(dims.width, dims.height)
            ) {
                // 仍测到缩略图像素则不要写回，等真正原图
                return;
            }
            const sizeLabel = `${dims.width}×${dims.height}`;
            const cur = parsePreviewSizeLabel(
                (nodePropRef.current.settings as Record<string, unknown> | undefined)
                    ?.previewActualSize,
            );
            if (!cur || cur.w !== dims.width || cur.h !== dims.height) {
                updateNode(node.id, {
                    settings: {
                        previewActualSize: sizeLabel,
                        previewSize: sizeLabel,
                    },
                });
            }
            applyCanvasNodeCompactMediaFitLive({
                nodeId: node.id,
                mw: dims.width,
                mh: dims.height,
                setNodes,
                currentWidth: node.width,
                currentHeight: node.height,
                hasCustomSize: settings.hasCustomSize === true,
            });
        })();
        return () => {
            cancelled = true;
        };
        }, [
        isCompactImageWidget,
        isVideoNode,
        node.id,
        node.width,
        node.height,
        node.content,
        updateNode,
        (node.settings as Record<string, unknown>)?.hasCustomSize,
        (node.settings as Record<string, unknown>)?._ossRemoteUrl,
        (node.settings as Record<string, unknown>)?._ossThumbnailUrl,
        (node.settings as Record<string, unknown>)?.previewActualSize,
        (node.settings as Record<string, unknown>)?.previewSize,
        (node.settings as Record<string, unknown>)?.selectedMjImageIndex,
        (node.settings as Record<string, unknown>)?.activeGenerationVersionIndex,
        setNodes,
        ]);

        useEffect(() => {
        if (!isCompactImageWidget) return;
        if (isVideoNode) return;
        const src = compactGenImgSrc;
        if (!src || typeof src !== 'string') return;
        const settings = (node.settings as Record<string, unknown>) || {};
        const fromActual = parsePreviewSizeLabel(settings.previewActualSize);
        const fromPreview = parsePreviewSizeLabel(settings.previewSize);
        const fromSettings = fromActual ?? fromPreview;
        const settingsLooksLikeThumb =
            fromSettings &&
            fromSettings.w > 0 &&
            fromSettings.h > 0 &&
            isLikelyOssThumbnailPixelSize(fromSettings.w, fromSettings.h);
        const contentUrl =
            typeof node.content === 'string' ? node.content.trim() : '';
        const ossThumb = String(settings._ossThumbnailUrl || '').trim();
        const ossRemote = String(settings._ossRemoteUrl || '').trim();
        const displayIsOssThumb =
            /\/thumbnails\//i.test(contentUrl) ||
            /\/thumbnails\//i.test(ossThumb) ||
            /\/thumbnails\//i.test(src);
        const hasOssOriginalRemote =
            isOssPublicHttpUrl(ossRemote) &&
            /\/images\//i.test(ossRemote) &&
            !/\/thumbnails\//i.test(ossRemote);
        const sizeUntrustedForOssThumb =
            displayIsOssThumb &&
            hasOssOriginalRemote &&
            (!!fromSettings
                ? isLikelyOssThumbnailPixelSize(fromSettings.w, fromSettings.h) ||
                  fromSettings.w === 512 ||
                  fromSettings.h === 512
                : true);
        // 已挂 images/ 原图预览时也要重测，避免标题仍停在缩略图分辨率
        const displayingOssOriginal =
            /^https?:\/\//i.test(src) &&
            /\/images\//i.test(src) &&
            !/\/thumbnails\//i.test(src);
        if (
            fromSettings &&
            fromSettings.w > 0 &&
            fromSettings.h > 0 &&
            !settingsLooksLikeThumb &&
            !sizeUntrustedForOssThumb &&
            !displayingOssOriginal
        ) {
            return;
        }

        let cancelled = false;
        const probeSrc = src;
        const probeActiveIndex = Math.max(
            0,
            Number(settings.activeGenerationVersionIndex ?? 0),
        );
        const probeContent = contentUrl;
        void (async () => {
            const selectedIndex = Math.max(
                0,
                Number(settings.selectedMjImageIndex ?? 0)
            );
            const generated = (settings.generatedImages as
                | Array<{ fullUrl?: string }>
                | undefined) || [];
            const remoteHint =
                (displayingOssOriginal ? probeSrc : '') ||
                generated[selectedIndex]?.fullUrl ||
                (hasOssOriginalRemote ? ossRemote : '') ||
                '';
            let dimensions = await probeGenNodeOriginalImageDimensions(node, {
                imageIndex: selectedIndex,
                displaySrc: probeSrc,
                remoteUrlHint: remoteHint,
            });
            if (cancelled) return;
            if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
                if (isGlobalOssUploadEnabled() && /^https?:\/\//i.test(probeSrc)) {
                    const ossOrig =
                        remoteHint ||
                        getGenNodeOssOriginalUrl(node, selectedIndex) ||
                        resolveGlobalOssThumbnailToOriginalUrl(probeSrc) ||
                        '';
                    dimensions =
                        (await probeHttpImageDimensionsForLayout(
                            /\/thumbnails\//i.test(probeSrc) ? probeSrc : undefined,
                            ossOrig || (displayingOssOriginal ? probeSrc : undefined),
                        )) || null;
                }
            }
            if (cancelled || !dimensions || dimensions.width <= 0 || dimensions.height <= 0) return;
            // 异步返回时若用户已切换多结果主图，丢弃本次尺寸写回
            const latestSettings = (nodePropRef.current.settings || {}) as Record<string, unknown>;
            const latestActive = Math.max(0, Number(latestSettings.activeGenerationVersionIndex ?? 0));
            const latestContent =
                typeof nodePropRef.current.content === 'string'
                    ? nodePropRef.current.content.trim()
                    : '';
            if (latestActive !== probeActiveIndex || latestContent !== probeContent) return;
            const sizeLabel = `${dimensions.width}×${dimensions.height}`;
            const latestActual = parsePreviewSizeLabel(latestSettings.previewActualSize);
            const latestPreview = parsePreviewSizeLabel(latestSettings.previewSize);
            const latestFromSettings = latestActual ?? latestPreview;
            const latestLooksLikeThumb =
                latestFromSettings &&
                latestFromSettings.w > 0 &&
                latestFromSettings.h > 0 &&
                (isLikelyOssThumbnailPixelSize(latestFromSettings.w, latestFromSettings.h) ||
                    latestFromSettings.w === 512 ||
                    latestFromSettings.h === 512);
            const stillNeedsPatch =
                latestLooksLikeThumb ||
                !latestFromSettings ||
                latestFromSettings.w !== dimensions.width ||
                latestFromSettings.h !== dimensions.height;
            if (stillNeedsPatch) {
                // 只补丁尺寸字段，禁止 ...(node.settings) 整包回写：
                // 否则异步测尺寸完成时会把用户刚选的 generationVersions / OSS 主图覆盖回旧图。
                updateNode(node.id, {
                    settings: {
                        previewActualSize: sizeLabel,
                        previewSize: sizeLabel,
                    },
                });
            }
            applyCanvasNodeCompactMediaFitLive({
                nodeId: node.id,
                mw: dimensions!.width,
                mh: dimensions!.height,
                setNodes,
                currentWidth: nodePropRef.current.width,
                currentHeight: nodePropRef.current.height,
                hasCustomSize: latestSettings.hasCustomSize === true,
            });
        })();
        return () => {
            cancelled = true;
        };
        }, [
        isCompactImageWidget,
        isVideoNode,
        compactGenImgSrc,
        node.id,
        node.width,
        node.height,
        (node.settings as Record<string, unknown>)?.hasCustomSize,
        (node.settings as Record<string, unknown>)?.previewActualSize,
        (node.settings as Record<string, unknown>)?.previewSize,
        (node.settings as Record<string, unknown>)?._compactOriginalRelPath,
        (node.settings as Record<string, unknown>)?._contentAssetId,
        (node.settings as Record<string, unknown>)?.activeGenerationVersionIndex,
        (node.settings as Record<string, unknown>)?._ossThumbnailUrl,
        (node as unknown as { _contentAssetId?: string })._contentAssetId,
        (node as unknown as { _selectedImageAssetId?: string })._selectedImageAssetId,
        (node.settings as Record<string, unknown>)?.generatedImages,
        (node.settings as Record<string, unknown>)?._mjAssetIds,
        (node.settings as Record<string, unknown>)?.selectedMjImageIndex,
        updateNode,
        setNodes,
        ]);

        const compactLocalPath = (node.settings as Record<string, unknown> | undefined)?.[
        '_compactOriginalRelPath'
        ] as string | undefined;

        /** 成图像素和节点框比例不一致时收紧外框，避免 object-contain 上下留黑边 */
        const handleCompactImageIntrinsicSize = useCallback((width: number, height: number) => {
            if (!isCompactImageWidget || isVideoNode) return;
            if (!(width > 0) || !(height > 0)) return;
            const latest = nodePropRef.current;
            const settings = (latest.settings || {}) as Record<string, unknown>;
            if (settings.hasCustomSize === true) return;
            const content = typeof latest.content === 'string' ? latest.content.trim() : '';
            const generated = settings.generatedImages;
            const hasResult = Boolean(content) || (Array.isArray(generated) && generated.length > 0);
            if (!hasResult) return;
            const declared =
                parsePreviewSizeLabel(settings.previewActualSize) ??
                parsePreviewSizeLabel(settings.previewSize);
            const imageAspect = width / height;
            const frameW = declared?.w || latest.width || 0;
            const frameH = declared?.h || latest.height || 0;
            const frameAspect = frameW > 0 && frameH > 0 ? frameW / frameH : 0;
            if (
                frameAspect > 0 &&
                Math.abs(frameAspect - imageAspect) / Math.max(frameAspect, imageAspect) < 0.04
            ) {
                return;
            }
            applyCanvasNodeCompactMediaFitLive({
                nodeId: latest.id,
                mw: width,
                mh: height,
                setNodes,
                currentWidth: latest.width,
                currentHeight: latest.height,
                hasCustomSize: false,
                actualSizeLabel: { w: width, h: height },
            });
        }, [isCompactImageWidget, isVideoNode, setNodes]);

        const handleCompactSingleImageError = useCallback(async () => {
        const src = compactGenImgSrc;
        if (!src) {
            setCompactSingleImagePreviewFailed(true);
            return;
        }
        // 本地缓存：asset.localhost preview 换路径后旧 convertFileSrc 会 500；按 assetId 重解析并回写节点
        if (isCanvasLocalCacheMode()) {
            const assetId = compactSinglePreviewAssetCandidates.find((id) => String(id || '').trim());
            if (assetId) {
                try {
                    const { recoverLocalPreviewDisplayUrlAfterError } = await import(
                        '../../../../utils/historyLocalAssetResolve'
                    );
                    const { isTauriAssetProtocolUrl } = await import(
                        '../../../../utils/canvasStorageMode'
                    );
                    const fresh =
                        (await recoverLocalPreviewDisplayUrlAfterError(assetId, src, {
                            maxDim: 512,
                            allowVideoOriginal: false,
                        })) || '';
                    const usable =
                        !!fresh &&
                        fresh !== src &&
                        (isTauriAssetProtocolUrl(fresh) ||
                            fresh.startsWith('blob:') ||
                            fresh.startsWith('data:image'));
                    if (usable) {
                        compactStableMediaSrcRef.current = undefined;
                        setCompactSingleResolvedPreviewUrl(fresh);
                        updateNode(node.id, {
                            content: fresh,
                            thumbnailUrl: fresh,
                            settings: {
                                _canvasDisplayPreviewUrl: fresh,
                            },
                        });
                        setCompactSingleImagePreviewFailed(false);
                        return;
                    }
                } catch {
                    /* fall through */
                }
            }
            if (/asset\.localhost/i.test(src) || src.startsWith('asset:')) {
                setCompactSingleImagePreviewFailed(true);
                return;
            }
        }
        if (!src.startsWith('blob:') || !compactLocalPath) {
            setCompactSingleImagePreviewFailed(true);
            return;
        }
        try {
            const {
                getFullBlobForDisplayUrl,
                resizeBlobForDisplay,
                registerDisplayUrlLocalFullPath,
                PREVIEW_CALLBACK_MAX_DIM,
                PREVIEW_CALLBACK_QUALITY,
            } = await import('../../../../utils/helpers');
            const full = await getFullBlobForDisplayUrl(src, null, compactLocalPath);
            if (!full) {
                setCompactSingleImagePreviewFailed(true);
                return;
            }
            const thumb = await resizeBlobForDisplay(
                full,
                PREVIEW_CALLBACK_MAX_DIM,
                PREVIEW_CALLBACK_QUALITY
            );
            const next = URL.createObjectURL(thumb);
            registerDisplayUrlLocalFullPath(next, compactLocalPath);
            updateNode(node.id, { content: next });
        } catch {
            setCompactSingleImagePreviewFailed(true);
        }
        }, [
            compactGenImgSrc,
            compactLocalPath,
            compactSinglePreviewAssetCandidates,
            node.id,
            updateNode,
        ]);

        // 失败态已卸载图片元素；恢复显示会用原地址重新挂载，并重新走现有 OSS / 本地缓存修复链。
        const retryCompactSingleImagePreview = useCallback(() => {
            setCompactSingleImagePreviewFailed(false);
        }, []);

        /** 含本节点提示词，或上游文字/Agent（及分镜 JSON 等）合并后的 textFromUpstream */
        const hasUpstreamAggregatedText = textFromUpstream.trim().length > 0;
        /** 紧凑模式顶栏分辨率 */
        const compactPreviewHeaderSizeLabel = (() => {
        if (isCompactGeneratingAny) return '';
        const settings = node.settings as Record<string, unknown> | undefined;
        const actualRaw = settings?.previewActualSize;
        const previewRaw = settings?.previewSize;
        const actualParsed = parsePreviewSizeLabel(actualRaw);
        const previewParsed = parsePreviewSizeLabel(previewRaw);
        // 仅隐藏明显缩略图像素（长边≤560）；512×683 等由 OSS 原图纠偏 effect 负责改写
        const actualLooksThumb =
            actualParsed && isLikelyOssThumbnailPixelSize(actualParsed.w, actualParsed.h);
        const previewLooksThumb =
            previewParsed && isLikelyOssThumbnailPixelSize(previewParsed.w, previewParsed.h);
        const raw =
            (typeof actualRaw === 'string' && actualRaw.trim() && !actualLooksThumb
                ? actualRaw
                : typeof previewRaw === 'string' && previewRaw.trim() && !previewLooksThumb
                  ? previewRaw
                  : '') || '';
        if (!raw.trim()) return '';
        return formatCompactHeaderSizeLabel(raw.trim());
        })();
        /** 单图紧凑预览：与视频一致用 aspect-ratio 包边，避免拉边框后出现左右黑条 */
        // 稳定引用：GenCompactPreviewSection 的 memo 用 `===` 比较该值；若每渲染新建对象会击穿 memo（每帧重渲染）。
        const compactSingleImageDims = useMemo(() => {
            if (isVideoNode) return null;
            const settings = (node.settings || {}) as Record<string, unknown>;
            return (
                parsePreviewSizeLabel(settings.previewActualSize) ??
                parsePreviewSizeLabel(settings.previewSize)
            );
        }, [isVideoNode, node.settings?.previewActualSize, node.settings?.previewSize]);
        const showCompactHeaderRightCluster =
        isCompactImageWidget &&
        !showCompactVideoMediaPending &&
        Boolean(compactPreviewHeaderSizeLabel);
        /** 紧凑顶栏槽位：固定占位，避免分辨率标签出现时预览区闪动 */
        const reserveCompactHeaderSlot =
        isCompactImageWidget && !showCompactVideoMediaPending;
        /** 直连文字或 Agent 时底部已有提示，不再重复显示居中大号开始按钮 */
        const hasDirectTextOrAgentUpstream =
        connectedTextNodes.length > 0 || connectedAgentNodes.length > 0;
        /** 上游已有可用文案时，在紧凑预览空态居中显示「开始绘图/开始视频」（与海报式入口一致） */
        const showCompactCenterStartCta =
        isCompactImageWidget &&
        hasUpstreamAggregatedText &&
        !isCompactGeneratingAny &&
        !hasDirectTextOrAgentUpstream;

        const compactGenVideoPosterSrc = useMemo(() => {
        if (!isCompactImageWidget || !isVideoNode) return undefined;
        // 再次生成抑制期：勿用节点字段 / 历史把旧封面挂回预览（轻度动画需灰底空态）
        if (compactMediaDisplaySuppressed) return undefined;
        if (typeof compactGenImgSrc === 'string' && isLikelyImageDisplayUrl(compactGenImgSrc)) {
            return compactGenImgSrc;
        }
        const st = (node.settings || {}) as Record<string, unknown>;
        const activeGeneratedItem = Array.isArray(st.generatedImages)
            ? (st.generatedImages as Array<{ thumbUrl?: string }>)[0]
            : undefined;
        for (const u of [
            node.videoPosterUrl,
            st.videoPosterUrl,
            st._ossThumbnailUrl,
            activeGeneratedItem?.thumbUrl,
            typeof node.content === 'string' ? node.content : '',
        ]) {
            const s = typeof u === 'string' ? u.trim() : '';
            if (s && isLikelyImageDisplayUrl(s) && !isLikelyVideoDisplayUrl(s)) return s;
        }
        // 节点缺封面时：立刻从内存历史里找同节点 / 同 remote 的封面
        for (const h of generationHistory) {
            if (h.type !== 'video') continue;
            if (h.sourceNodeId && h.sourceNodeId === node.id) {
                for (const u of [h.videoPosterUrl, h._ossThumbnailUrl, h.thumbnailUrl]) {
                    const s = typeof u === 'string' ? u.trim() : '';
                    if (s && isLikelyImageDisplayUrl(s) && !isLikelyVideoDisplayUrl(s)) return s;
                }
            }
        }
        return undefined;
        }, [
            isCompactImageWidget,
            isVideoNode,
            compactMediaDisplaySuppressed,
            compactGenImgSrc,
            node.videoPosterUrl,
            node.settings,
            node.content,
            node.id,
            generationHistory,
        ]);

        // 紧凑视频缺图片封面：从历史同步或 Rust 抽帧写回节点（打开旧项目）
        useEffect(() => {
            if (!isCompactImageWidget || !isVideoNode || !setNodes) return;
            if (node.isGenerating) return;
            if (typeof compactGenVideoPosterSrc === 'string' && compactGenVideoPosterSrc.trim()) {
                // 历史有封面但节点字段仍缺：写回节点，避免仅运行时显示、保存后又丢
                const st = (node.settings || {}) as Record<string, unknown>;
                const hasNodePoster =
                    [
                        node.videoPosterUrl,
                        st.videoPosterUrl,
                        st._ossThumbnailUrl,
                        typeof node.content === 'string' ? node.content : '',
                    ].some(
                        (u) =>
                            typeof u === 'string' &&
                            isLikelyImageDisplayUrl(u.trim()) &&
                            !isLikelyVideoDisplayUrl(u.trim()),
                    );
                if (!hasNodePoster && /^https?:\/\//i.test(compactGenVideoPosterSrc)) {
                    scheduleOssVideoPosterHealIfNeeded(node, setNodes, generationHistory);
                }
                return;
            }
            scheduleOssVideoPosterHealIfNeeded(node, setNodes, generationHistory);
        }, [
            isCompactImageWidget,
            isVideoNode,
            setNodes,
            node,
            compactGenVideoPosterSrc,
            generationHistory,
        ]);

        // videos/*.mp4 实为封面 JPEG → 重传真实视频或降级，避免时长一直 0.0s
        useEffect(() => {
            if (!isCompactImageWidget || !isVideoNode || node.isGenerating) return;
            if (!isGlobalOssUploadEnabled()) return;
            if (!compactGenVideoPlaybackSrc || !/^https?:\/\//i.test(compactGenVideoPlaybackSrc)) {
                return;
            }
            let cancelled = false;
            void (async () => {
                const healed = await healFakeOssGenVideoPlaybackIfNeeded(node, updateNode);
                if (cancelled || !healed) return;
            })();
            return () => {
                cancelled = true;
            };
        }, [
            isCompactImageWidget,
            isVideoNode,
            node,
            node.isGenerating,
            compactGenVideoPlaybackSrc,
            updateNode,
        ]);

        /** 视频封面 WebP 异步落盘后立即可显示，不必等 loadeddata */
        useEffect(() => {
        if (!isCompactImageWidget || !isVideoNode) return;
        if (typeof compactGenVideoPosterSrc === 'string' && compactGenVideoPosterSrc.trim()) {
            setCompactVideoFrameReady(true);
        }
        }, [isCompactImageWidget, isVideoNode, compactGenVideoPosterSrc]);

        const compactLightboxOpenSeqRef = useRef(0);

        const handleCompactPreviewDoubleClick = useCallback(
        async (e: React.MouseEvent) => {
            e.stopPropagation();
            e.preventDefault();

            const currentNode = nodePropRef.current;
            const st = (currentNode.settings || {}) as Record<string, unknown>;
            const videoPlaybackFallback =
                isVideoNode && typeof compactGenVideoPlaybackSrc === 'string'
                    ? compactGenVideoPlaybackSrc.trim()
                    : '';
            const displayFallbackUrl =
                videoPlaybackFallback || compactGenImgSrcRef.current?.trim() || '';
            const localCacheMode = isCanvasLocalCacheMode();
            const nodeUsesOssOnly =
                st._globalOssUrlOnly === true || st._ossUrlOnlyMode === true;
            const ossFromNode = localCacheMode && !nodeUsesOssOnly
                ? null
                : getGenNodeOssOriginalUrl(currentNode);
            const canOpenWithoutDisplay =
                (!localCacheMode && !!ossFromNode) ||
                (!localCacheMode && !!(typeof st._ossRemoteUrl === 'string' && String(st._ossRemoteUrl).trim())) ||
                !!(typeof currentNode.content === 'string' && String(currentNode.content).trim()) ||
                !!(localCacheMode && isVideoNode && (videoPlaybackFallback || String(st._contentAssetId || st._localCacheAssetId || '').trim()));

            if (!hasCompactDisplayContent && !canOpenWithoutDisplay) {
                return;
            }

            if (!setLightboxItem || !setLightboxOpen) {
                return;
            }

            (e as unknown as MouseEvent & { __handledByNode?: boolean }).__handledByNode = true;
            (e.nativeEvent as MouseEvent & { __handledByNode?: boolean }).__handledByNode = true;
            markCompactLightboxHandled('preview');
            closeCompactWidgetPromptPanel();
            if (!isVideoNode) stashUploadLightboxMotion(currentNode.id);

            const openSeq = ++compactLightboxOpenSeqRef.current;

            if (!isVideoNode) {
                const galleryPayload = await buildCompactGenGalleryLightboxPayload(currentNode, currentModel);
                if (openSeq !== compactLightboxOpenSeqRef.current) return;
                if (galleryPayload) {
                    setLightboxItem(galleryPayload);
                    setLightboxOpen(true);
                    return;
                }
            }

            const activeVersionIndex = Math.max(0, Number(st.activeGenerationVersionIndex ?? 0));
            const generationVersions = Array.isArray(st.generationVersions)
                ? (st.generationVersions as Array<{ id?: string; generatedImages?: Array<{ id?: string; assetId?: string }> }>)
                : [];
            const activeVersion = generationVersions[activeVersionIndex];
            const activeVersionImage = activeVersion?.generatedImages?.[0];
            const gi = (
                st.generatedImages as Array<{ id?: string; assetId?: string }> | undefined
            )?.[0];
            const selectedMjAssetId = Array.isArray(st._mjAssetIds)
                ? String((st._mjAssetIds as unknown[])[0] || '').trim()
                : '';
            const liveDisplayUrlEarly =
                (typeof compactGenImgSrcRef.current === 'string'
                    ? compactGenImgSrcRef.current.trim()
                    : '') ||
                displayFallbackUrl ||
                '';
            const activeEntry =
                pickActiveCompactGenResultEntry(currentNode, liveDisplayUrlEarly) ||
                resolveCompactGenMainDisplayOriginalUrl(currentNode, liveDisplayUrlEarly).entry;
            const compactAssetId =
                activeEntry?.assetId?.trim() ||
                gi?.assetId?.trim() ||
                (gi?.id && String(gi.id).trim()) ||
                selectedMjAssetId ||
                activeVersionImage?.assetId?.trim() ||
                (activeVersionImage?.id && String(activeVersionImage.id).trim()) ||
                (typeof st._localCacheAssetId === 'string' ? st._localCacheAssetId.trim() : '') ||
                (typeof st._contentAssetId === 'string' ? st._contentAssetId.trim() : '') ||
                (typeof st._assetId === 'string' ? st._assetId.trim() : '') ||
                (typeof currentNode._contentAssetId === 'string'
                    ? currentNode._contentAssetId.trim()
                    : '');
            const historyAssetId = (() => {
                for (const item of generationHistory) {
                    if (item.sourceNodeId !== currentNode.id) continue;
                    if (item.status !== 'completed') return '';
                    return String(item._assetId || '').trim();
                }
                return '';
            })();
            const lightboxAssetId = compactAssetId || historyAssetId;
            const resolvedForLightbox = resolveCompactGenMainDisplayOriginalUrl(
                currentNode,
                liveDisplayUrlEarly,
            );
            const lightboxOriginalCandidate =
                resolvedForLightbox.originalUrl ||
                pickCompactOssOriginalUrl(
                    resolvedForLightbox.entry?.ossRemoteUrl,
                    resolvedForLightbox.entry?.originalUrl,
                    liveDisplayUrlEarly,
                ) ||
                '';
            const realOssOriginal = Boolean(
                lightboxOriginalCandidate &&
                    isOssPublicHttpUrl(lightboxOriginalCandidate) &&
                    !/\/thumbnails\//i.test(lightboxOriginalCandidate) &&
                    !hasOssServerThumbProcess(lightboxOriginalCandidate),
            );
            // 公网 OSS 原图才走直连。fal 等远程链打不开时，与生产历史一样用本地 asset。
            const preferLocalAsset = Boolean(lightboxAssetId) && !realOssOriginal;
            // 本地视频：直接用 convertFileSrc / 播放地址开灯箱，避免走图片缓存路径
            if (lightboxAssetId && isVideoNode && ((localCacheMode && !nodeUsesOssOnly) || preferLocalAsset)) {
                try {
                    const { localCacheManager } = await import('../../../../hooks/useCacheDirectory');
                    await localCacheManager.ensureRestored();
                    const convertSrc =
                        (await localCacheManager.getConvertFileSrcForAsset(lightboxAssetId)) ||
                        videoPlaybackFallback ||
                        '';
                    if (convertSrc) {
                        if (openSeq !== compactLightboxOpenSeqRef.current) return;
                        setLightboxItem({
                            id: `${currentNode.id}_lightbox`,
                            url: convertSrc,
                            type: 'video',
                            originalUrl: convertSrc,
                            prompt: (currentNode.prompt || '').trim(),
                            modelName: currentModel,
                            time: '',
                            status: 'completed',
                            progress: 100,
                            preferDisplayUrls: false,
                            _assetId: lightboxAssetId,
                        });
                        setLightboxOpen(true);
                        return;
                    }
                } catch {
                    /* 走 buildCompactGenNodeLightboxPayload */
                }
            }
            if (lightboxAssetId && !isVideoNode && ((localCacheMode && !nodeUsesOssOnly) || preferLocalAsset)) {
                setLightboxItem({
                    ...compactLocalImageLightboxItem(currentNode, lightboxAssetId, currentModel, {
                        generatedImages: activeEntry?.generatedImages || [],
                        originalUrl: activeEntry?.originalUrl || lightboxOriginalCandidate || displayFallbackUrl,
                        thumbnailUrl: liveDisplayUrlEarly,
                    }),
                    fallbackAssetId: historyAssetId !== lightboxAssetId ? historyAssetId : undefined,
                });
                setLightboxOpen(true);
                return;
            }

            // OSS / 多结果：以「当前预览 src」对齐主图原图，禁止残留 _ossRemoteUrl 打开其它结果
            const liveDisplayUrl = liveDisplayUrlEarly;
            const isOssLightboxCase = realOssOriginal && (
                nodeUsesOssOnly ||
                !localCacheMode ||
                Boolean(
                    typeof st._ossRemoteUrl === 'string' &&
                        String(st._ossRemoteUrl).trim() &&
                        isOssPublicHttpUrl(String(st._ossRemoteUrl)),
                )
            );

            // OSS 视频：直接开 videos/ 播放链；禁止用封面 liveDisplay（常为 /images/）对齐覆盖
            if (isOssLightboxCase && isVideoNode) {
                const videoUrl =
                    pickCompactOssVideoPlaybackUrl(
                        getGenNodeOssVideoPlaybackUrl(currentNode),
                        typeof st._ossRemoteUrl === 'string' ? String(st._ossRemoteUrl).trim() : '',
                        videoPlaybackFallback,
                        getGenNodeOssOriginalUrl(currentNode),
                    ) ||
                    (videoPlaybackFallback &&
                    isLikelyVideoDisplayUrl(videoPlaybackFallback) &&
                    isOssPublicHttpUrl(videoPlaybackFallback)
                        ? videoPlaybackFallback
                        : '');
                if (videoUrl && !/\/thumbnails\//i.test(videoUrl)) {
                    if (openSeq !== compactLightboxOpenSeqRef.current) return;
                    const poster =
                        (typeof compactGenImgSrcRef.current === 'string' &&
                        isLikelyImageDisplayUrl(compactGenImgSrcRef.current)
                            ? compactGenImgSrcRef.current.trim()
                            : '') || undefined;
                    setLightboxItem({
                        id: `${currentNode.id}_lightbox`,
                        url: videoUrl,
                        type: 'video',
                        originalUrl: videoUrl,
                        prompt: (currentNode.prompt || '').trim(),
                        modelName: currentModel,
                        time: '',
                        status: 'completed',
                        progress: 100,
                        _ossRemoteUrl: videoUrl,
                        _globalOssUrlOnly: true,
                        ossUploaded: true,
                        preferDisplayUrls: true,
                        ...(poster ? { videoPosterUrl: poster } : {}),
                    });
                    setLightboxOpen(true);
                    return;
                }
            }

            if (isOssLightboxCase && !isVideoNode) {
                const resolved = resolveCompactGenMainDisplayOriginalUrl(
                    currentNode,
                    liveDisplayUrl,
                );
                const original =
                    resolved.originalUrl ||
                    pickCompactOssOriginalUrl(
                        resolved.entry?.ossRemoteUrl,
                        resolved.entry?.originalUrl,
                        liveDisplayUrl,
                    );
                if (
                    original &&
                    isOssPublicHttpUrl(original) &&
                    !/\/thumbnails\//i.test(original)
                ) {
                    if (openSeq !== compactLightboxOpenSeqRef.current) return;
                    // preferDisplayUrls：灯箱直连 images/ HTTPS，避免整图冷读进 JS blob 堆
                    setLightboxItem({
                        id: `${currentNode.id}_lightbox`,
                        url: original,
                        type: 'image',
                        originalUrl: original,
                        prompt: (currentNode.prompt || '').trim(),
                        modelName: currentModel,
                        time: '',
                        status: 'completed',
                        progress: 100,
                        _ossRemoteUrl: original,
                        _globalOssUrlOnly: true,
                        ossUploaded: true,
                        preferDisplayUrls: true,
                    });
                    setLightboxOpen(true);
                    return;
                }
            }

            const lightboxSource =
                realOssOriginal &&
                activeEntry &&
                (nodeUsesOssOnly ||
                    activeEntry.globalOssUrlOnly ||
                    Boolean(activeEntry.ossRemoteUrl) ||
                    !localCacheMode)
                    ? buildCompactGenResultEntryLightboxSource(currentNode, activeEntry)
                    : {
                          ...currentNode,
                          settings: {
                              ...(currentNode.settings || {}),
                              _globalOssUrlOnly: false,
                              _ossUrlOnlyMode: false,
                              ...(lightboxAssetId
                                  ? {
                                        _assetId: lightboxAssetId,
                                        _contentAssetId: lightboxAssetId,
                                    }
                                  : {}),
                          },
                      };
            // displayFallback 仅作 thumb→original 反查，禁止把缩略图当最终 url
            const payload = await buildCompactGenNodeLightboxPayload(lightboxSource, {
                modelName: currentModel,
                isVideoNode,
                displayFallbackUrl:
                    (liveDisplayUrl ||
                        activeEntry?.ossThumbnailUrl ||
                        activeEntry?.thumbnailUrl ||
                        activeEntry?.content ||
                        undefined) || undefined,
            });
            if (openSeq !== compactLightboxOpenSeqRef.current) {
                return;
            }

            let payloadUrl = String(payload.url || '').trim();
            let payloadOriginal = String(payload.originalUrl || '').trim();
            // OSS URL：若仍落到 thumbnails/ 或与主图不对齐，强制用 liveDisplay 反查结果覆盖
            // 视频：只接受可播链，禁止把封面 /images/ 对齐结果盖掉 videos/
            if (isOssLightboxCase && isVideoNode) {
                const alignedVideo = pickCompactOssVideoPlaybackUrl(
                    getGenNodeOssVideoPlaybackUrl(currentNode),
                    activeEntry?.ossRemoteUrl,
                    activeEntry?.originalUrl,
                    payloadUrl,
                    payloadOriginal,
                    videoPlaybackFallback,
                );
                if (alignedVideo && !/\/thumbnails\//i.test(alignedVideo)) {
                    payloadUrl = alignedVideo;
                    payloadOriginal = alignedVideo;
                    (payload as { url?: string }).url = alignedVideo;
                    (payload as { originalUrl?: string }).originalUrl = alignedVideo;
                    (payload as { _ossRemoteUrl?: string })._ossRemoteUrl = alignedVideo;
                    (payload as { _globalOssUrlOnly?: boolean })._globalOssUrlOnly = true;
                    (payload as { ossUploaded?: boolean }).ossUploaded = true;
                    (payload as { preferDisplayUrls?: boolean }).preferDisplayUrls = true;
                    (payload as { type?: string }).type = 'video';
                }
            } else if (isOssLightboxCase) {
                const aligned =
                    resolveCompactGenMainDisplayOriginalUrl(currentNode, liveDisplayUrl)
                        .originalUrl ||
                    pickCompactOssOriginalUrl(
                        activeEntry?.ossRemoteUrl,
                        activeEntry?.originalUrl,
                        liveDisplayUrl,
                        activeEntry?.ossThumbnailUrl,
                        activeEntry?.thumbnailUrl,
                    );
                if (
                    aligned &&
                    isOssPublicHttpUrl(aligned) &&
                    !/\/thumbnails\//i.test(aligned)
                ) {
                    payloadUrl = aligned;
                    payloadOriginal = aligned;
                    (payload as { url?: string }).url = aligned;
                    (payload as { originalUrl?: string }).originalUrl = aligned;
                    (payload as { _ossRemoteUrl?: string })._ossRemoteUrl = aligned;
                    (payload as { _globalOssUrlOnly?: boolean })._globalOssUrlOnly = true;
                    (payload as { ossUploaded?: boolean }).ossUploaded = true;
                    (payload as { preferDisplayUrls?: boolean }).preferDisplayUrls = true;
                } else if (
                    (payloadUrl && /\/thumbnails\//i.test(payloadUrl)) ||
                    (payloadOriginal && /\/thumbnails\//i.test(payloadOriginal))
                ) {
                    // 无原图时不要用错图；保持缩略图拦截由灯箱侧处理
                }
            }

            if (!realOssOriginal) {
                if (lightboxAssetId) {
                    payload._assetId = lightboxAssetId;
                }
                payload.preferDisplayUrls = false;
                payload._globalOssUrlOnly = false;
                const deadRemote = (url: string) =>
                    /^https?:\/\//i.test(url) && !isOssPublicHttpUrl(url);
                const live = String(liveDisplayUrl || '').trim();
                if (deadRemote(payloadUrl) && live && !deadRemote(live)) {
                    payloadUrl = live;
                    payloadOriginal = live;
                    payload.url = live;
                    payload.originalUrl = live;
                }
            }

            if (!payloadUrl && !payloadOriginal) {
                return;
            }

            setLightboxItem(payload);
            setLightboxOpen(true);
        },
        [
            hasCompactDisplayContent,
            compactSingleImagePreviewFailed,
            setLightboxItem,
            setLightboxOpen,
            isVideoNode,
            currentModel,
            closeCompactWidgetPromptPanel,
            compactGenVideoPlaybackSrc,
        ],
        );

        const handleCompactResultView = useCallback(
            async (entry: CompactGenResultEntry, card: HTMLElement) => {
                if (!setLightboxItem || !setLightboxOpen) return;
                markCompactLightboxHandled('expand');
                closeCompactWidgetPromptPanel();
                const image = card.querySelector('img');
                const rect = card.getBoundingClientRect();
                const src = image?.currentSrc || image?.src;
                const node = nodePropRef.current;
                const localImage = !isVideoNode && isCanvasLocalCacheMode() && !entry.globalOssUrlOnly
                    && !node.settings?._globalOssUrlOnly && !node.settings?._ossUrlOnlyMode;
                const payload = localImage && entry.assetId
                    ? compactLocalImageLightboxItem(node, entry.assetId, currentModel, entry)
                    : await buildCompactGenNodeLightboxPayload(buildCompactGenResultEntryLightboxSource(node, entry), {
                        modelName: currentModel,
                        isVideoNode,
                        displayFallbackUrl: entry.content || entry.thumbnailUrl || entry.originalUrl,
                    });
                if (src && rect.width > 0 && rect.height > 0) {
                    stashUploadLightboxMotion(nodePropRef.current.id, {
                        nodeId: nodePropRef.current.id,
                        src,
                        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
                        sourceElement: card,
                    });
                }
                setLightboxItem(payload);
                setLightboxOpen(true);
            },
            [closeCompactWidgetPromptPanel, currentModel, isVideoNode, setLightboxItem, setLightboxOpen],
        );
    const generationRefs: GenCompactPreviewGenerationRefs = {
        compactGenerationStartMediaKeyRef,
        compactReturnedMediaKeyRef,
        compactStableMediaSrcRef,
        compactSuppressMediaDisplayRef,
        sawGlobalGeneratingForCompactRef,
        compactGlobalWasGeneratingRef,
        prevGlobalGeneratingForFadeRef,
        prevGlobalGeneratingForLocalRef,
        compactWasGeneratingRef,
        compactProgressAnimStartRef,
    };

    return {
        localGenerating,
        setLocalGenerating,
        generationRefs,
        beginCompactPreviewClearForRegenerate,
        compactCurrentResultKey,
        compactVideoBlobUrl,
        compactSingleImagePreviewFailed,
        compactVideoIntrinsic,
        compactProgressFillRef,
        compactProgressThinBarRef,
        compactProgressFadeOut,
        setCompactProgressFadeOut,
        compactGenImgSrc,
        compactGenVideoPlaybackSrc,
        compactGenImgLazyLoading,
        compactVideoFrameReady,
        isCompactGeneratingAny,
        nodeRuntimeGenerating,
        hasCompactDisplayContent,
        showCompactVideoMediaPending,
        compactGenErrorDisplay,
        isGenNodeBusyGlobal,
        showGenNodeErrorBanner,
        compactPreviewHeaderSizeLabel,
        compactSingleImageDims,
        showCompactHeaderRightCluster,
        reserveCompactHeaderSlot,
        showCompactCenterStartCta,
        compactGenVideoPosterSrc,
        handleCompactProgressFadeEnd,
        handleCompactVideoLoadedMetadata,
        handleCompactVideoCanPlay,
        handleCompactVideoLoadedData,
        handleCompactVideoPlaybackError,
        handleCompactSingleImageError,
        handleCompactImageIntrinsicSize,
        retryCompactSingleImagePreview,
        handleCompactPreviewDoubleClick,
        handleCompactResultView,
    };
}

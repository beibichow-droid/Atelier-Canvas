import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type SetStateAction,
} from 'react';
import type { CanvasNode } from '../../../types';
import type { ColorAdjustParams } from '../../../utils/colorAdjustProcessor';
import type { LutColorState } from '../../../utils/lutProcessor';
import { contentStore } from '../../../utils/contentStore';
import { persistColorAdjustResultToLocalCache } from '../../../utils/colorAdjustLocalCache';
import { persistLutColorResultToLocalCache } from '../../../utils/lutColorLocalCache';
import {
    getGenNodeOssOriginalUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
} from '../../../utils/globalOssMaterial';
import { resolveGenMediaToolOriginalUrl } from './resolveGenMediaToolOriginalUrl';
import { buildPanoramaExportNode } from '../../../utils/panorama/buildPanoramaExportNode';
import { showAppToast } from '../../../utils/appToastBridge';
import { thumbnailStore } from '../../../utils/thumbnailStore';
import { useVideoLutPreview } from '../../../features/videoLut/useVideoLutPreview';
import type { Lut3DData } from '../../../utils/lut3dCore';

export type GenMediaGradeToolExcept = 'colorAdjust' | 'lut' | 'panorama';

type UseGenMediaGradeToolsParams = {
    node: CanvasNode;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    /** 当前预览显示 URL（缩略图亦可，仅作 fallback） */
    liveDisplayUrl: string;
    liveVideoUrl?: string;
    isVideoNode?: boolean;
    nodes?: CanvasNode[];
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    /** 打开工具时关闭其它互斥工具 + 提示词 */
    onOpenTool: (tool: GenMediaGradeToolExcept) => void;
};

/**
 * 绘画节点：调色编辑 / LUT / 360 全景。
 * 面板本身 lazy 挂载；此处只管理开关、原图解析与烘焙写回（避免 Inline 再堆重量逻辑）。
 */
export function useGenMediaGradeTools({
    node,
    updateNode,
    setNodes,
    generateId,
    liveDisplayUrl,
    liveVideoUrl = '',
    isVideoNode = false,
    nodes,
    setSelectedNodeId,
    onOpenTool,
}: UseGenMediaGradeToolsParams) {
    const [isColorAdjustPanelOpen, setIsColorAdjustPanelOpen] = useState(false);
    const [isLutColorPanelOpen, setIsLutColorPanelOpen] = useState(false);
    const [isPanoramaPanelOpen, setIsPanoramaPanelOpen] = useState(false);
    const [gradeSourceUrl, setGradeSourceUrl] = useState('');
    const [gradeSourceLoading, setGradeSourceLoading] = useState(false);
    const gradeBlobUrlRef = useRef<string | null>(null);

    const anyGradeToolOpen =
        isColorAdjustPanelOpen || isLutColorPanelOpen || isPanoramaPanelOpen;

    const colorAdjustOriginalSetting = String(
        (node.settings as Record<string, unknown> | undefined)?.colorAdjustOriginal || '',
    ).trim();
    const lutColorOriginalSetting = String(
        (node.settings as Record<string, unknown> | undefined)?.lutColorOriginal || '',
    ).trim();

    /** 平移时保持节点完整壳，避免面板被 low 质量卸载 */
    useEffect(() => {
        const sett = (node.settings || {}) as Record<string, unknown>;
        const isOn = Boolean(sett.gradeToolActive);
        if (anyGradeToolOpen && !isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    gradeToolActive: true,
                    suppressHoverUi: true,
                },
            });
        } else if (!anyGradeToolOpen && isOn) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    gradeToolActive: undefined,
                    suppressHoverUi: undefined,
                },
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [anyGradeToolOpen, node.id]);

    useEffect(() => {
        return () => {
            if (gradeBlobUrlRef.current) {
                try {
                    URL.revokeObjectURL(gradeBlobUrlRef.current);
                } catch {
                    /* ignore */
                }
                gradeBlobUrlRef.current = null;
            }
        };
    }, []);

    /** 任一调色/全景打开时解析原图（OSS 公网原图优先，禁止 thumbnails/） */
    useEffect(() => {
        if (!anyGradeToolOpen || isVideoNode) {
            setGradeSourceUrl('');
            setGradeSourceLoading(false);
            if (gradeBlobUrlRef.current) {
                try {
                    URL.revokeObjectURL(gradeBlobUrlRef.current);
                } catch {
                    /* ignore */
                }
                gradeBlobUrlRef.current = null;
            }
            return;
        }

        const preferStored =
            (isLutColorPanelOpen && lutColorOriginalSetting) ||
            colorAdjustOriginalSetting ||
            lutColorOriginalSetting ||
            '';
        const oss = getGenNodeOssOriginalUrl(node);
        const ossOk =
            typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)
                ? oss.trim()
                : '';
        const syncFallback = preferStored || ossOk || liveDisplayUrl || '';
        if (syncFallback) {
            setGradeSourceUrl(syncFallback);
            setGradeSourceLoading(!preferStored && !ossOk);
        } else {
            setGradeSourceLoading(true);
        }

        let cancelled = false;
        void (async () => {
            try {
                if (preferStored && !/\/thumbnails\//i.test(preferStored)) {
                    if (!cancelled) {
                        setGradeSourceUrl(preferStored);
                        setGradeSourceLoading(false);
                    }
                    return;
                }
                if (ossOk) {
                    if (!cancelled) {
                        setGradeSourceUrl(ossOk);
                        setGradeSourceLoading(false);
                    }
                    return;
                }
                const resolved = await resolveGenMediaToolOriginalUrl(node, liveDisplayUrl);
                if (cancelled) return;
                const next = String(resolved.url || '').trim();
                if (!next) return;
                if (next.startsWith('blob:') && next !== liveDisplayUrl) {
                    if (gradeBlobUrlRef.current && gradeBlobUrlRef.current !== next) {
                        try {
                            URL.revokeObjectURL(gradeBlobUrlRef.current);
                        } catch {
                            /* ignore */
                        }
                    }
                    gradeBlobUrlRef.current = next;
                }
                setGradeSourceUrl(next);
            } catch {
                if (!cancelled && syncFallback) setGradeSourceUrl(syncFallback);
            } finally {
                if (!cancelled) setGradeSourceLoading(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [
        anyGradeToolOpen,
        isVideoNode,
        isLutColorPanelOpen,
        node,
        liveDisplayUrl,
        colorAdjustOriginalSetting,
        lutColorOriginalSetting,
    ]);

    const closeAllGradeTools = useCallback(() => {
        setIsColorAdjustPanelOpen(false);
        setIsLutColorPanelOpen(false);
        setIsPanoramaPanelOpen(false);
    }, []);

    const toggleColorAdjust = useCallback(() => {
        if (!isColorAdjustPanelOpen) {
            onOpenTool('colorAdjust');
            setIsLutColorPanelOpen(false);
            setIsPanoramaPanelOpen(false);
            setIsColorAdjustPanelOpen(true);
        } else {
            setIsColorAdjustPanelOpen(false);
        }
    }, [isColorAdjustPanelOpen, onOpenTool]);

    const toggleLut = useCallback(() => {
        if (!isLutColorPanelOpen) {
            onOpenTool('lut');
            setIsColorAdjustPanelOpen(false);
            setIsPanoramaPanelOpen(false);
            setIsLutColorPanelOpen(true);
        } else {
            setIsLutColorPanelOpen(false);
        }
    }, [isLutColorPanelOpen, onOpenTool]);

    const togglePanorama = useCallback(() => {
        if (!isPanoramaPanelOpen) {
            onOpenTool('panorama');
            setIsColorAdjustPanelOpen(false);
            setIsLutColorPanelOpen(false);
            setIsPanoramaPanelOpen(true);
        } else {
            setIsPanoramaPanelOpen(false);
        }
    }, [isPanoramaPanelOpen, onOpenTool]);

    const resolveBakeOriginalUrl = useCallback(() => {
        const oss = getGenNodeOssOriginalUrl(node);
        if (typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)) {
            return oss.trim();
        }
        return (
            gradeSourceUrl ||
            colorAdjustOriginalSetting ||
            lutColorOriginalSetting ||
            liveDisplayUrl ||
            (typeof node.content === 'string' ? node.content.trim() : '') ||
            ''
        );
    }, [
        node,
        gradeSourceUrl,
        colorAdjustOriginalSetting,
        lutColorOriginalSetting,
        liveDisplayUrl,
    ]);

    const applyBakedContent = useCallback(
        async (opts: {
            resultDataUrl: string;
            patchSettings: Record<string, unknown>;
            persistedAssetId?: string;
            displayUrl?: string;
        }) => {
            let storedContent = opts.resultDataUrl;
            try {
                storedContent = await contentStore.storeImageUrlAsRef(opts.resultDataUrl);
            } catch {
                /* 回退 data URL */
            }

            const nextSettings: Record<string, unknown> = {
                ...(node.settings || {}),
                ...opts.patchSettings,
                mediaRevision: (Number(node.settings?.mediaRevision) || 0) + 1,
                // 烘焙后切本地结果，避免仍显示旧 OSS 缩略图
                [OSS_REMOTE_URL_SETTING_KEY]: undefined,
                [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
                generatedImages: undefined,
                previewMjImages: undefined,
                mjImages: undefined,
                batchImages: undefined,
            };

            if (opts.persistedAssetId) {
                nextSettings._localCacheAssetId = opts.persistedAssetId;
                nextSettings._assetId = opts.persistedAssetId;
                nextSettings._contentAssetId = opts.persistedAssetId;
                if (opts.displayUrl) nextSettings._blobUrl = opts.displayUrl;
            }

            updateNode(node.id, {
                content: storedContent,
                settings: nextSettings,
            });
        },
        [node.id, node.settings, updateNode],
    );

    const handleColorAdjustApply = useCallback(
        async (params: ColorAdjustParams, resultDataUrl: string) => {
            const persisted = await persistColorAdjustResultToLocalCache(node.id, resultDataUrl);
            const orig = resolveBakeOriginalUrl();
            await applyBakedContent({
                resultDataUrl,
                persistedAssetId: persisted?.assetId,
                displayUrl: persisted?.displayUrl,
                patchSettings: {
                    colorAdjust: undefined,
                    colorAdjustOriginal: orig || undefined,
                    colorAdjustHideCompare: true,
                    colorAdjustDraft: undefined,
                    colorAdjustLocalAssetId: persisted?.assetId,
                    lutColor: undefined,
                    lutColorOriginal: undefined,
                    lutColorDraft: undefined,
                    lutColorLocalAssetId: undefined,
                },
            });
            setIsColorAdjustPanelOpen(false);
        },
        [node.id, resolveBakeOriginalUrl, applyBakedContent],
    );

    const videoLut = useVideoLutPreview({
        enabled: isVideoNode && isLutColorPanelOpen,
        videoUrl: liveVideoUrl || liveDisplayUrl,
        sourceNode: node,
        nodes,
        generateId,
        setNodes,
        setSelectedNodeId,
        onApplied: () => setIsLutColorPanelOpen(false),
    });

    const handleLutApply = useCallback(
        async (state: LutColorState, resultDataUrl: string) => {
            const persisted = await persistLutColorResultToLocalCache(node.id, resultDataUrl);
            const displayThumbUrl = persisted?.displayUrl ?? resultDataUrl;
            try {
                await thumbnailStore.storeWithThumbnails(node.id, displayThumbUrl);
            } catch {
                /* ignore */
            }
            const orig = resolveBakeOriginalUrl();
            await applyBakedContent({
                resultDataUrl,
                persistedAssetId: persisted?.assetId,
                displayUrl: persisted?.displayUrl,
                patchSettings: {
                    lutColor: state,
                    lutColorOriginal: orig || undefined,
                    lutColorDraft: undefined,
                    lutColorLocalAssetId: persisted?.assetId,
                    colorAdjust: undefined,
                    colorAdjustOriginal: undefined,
                    colorAdjustHideCompare: undefined,
                    colorAdjustDraft: undefined,
                    colorAdjustLocalAssetId: undefined,
                },
            });
            setIsLutColorPanelOpen(false);
        },
        [node.id, resolveBakeOriginalUrl, applyBakedContent],
    );

    const handlePanoramaExport = useCallback(
        async (dataUrl: string, w: number, h: number) => {
            if (!setNodes) return;
            const baseName = node.nodeName || '绘画';
            const built = await buildPanoramaExportNode({
                dataUrl,
                pixelW: w,
                pixelH: h,
                nodeName: `${baseName}-全景截图`,
                baseX: node.x + node.width + 20,
                baseY: node.y,
                sourceNodeId: node.id,
                generateId,
            });
            setNodes((prev) => [...prev, built]);
            showAppToast('success', '已导出当前视角并创建图片节点', 5000);
        },
        [setNodes, node.nodeName, node.x, node.y, node.width, node.id, generateId],
    );

    const lutPreviewImageUrls = useMemo(() => {
        if (isVideoNode) return videoLut.urls;
        const extra =
            ((node.settings as Record<string, unknown> | undefined)?.lutPreviewUrls as
                | string[]
                | undefined)?.filter(Boolean) ?? [];
        if (extra.length) return extra.slice(0, 1);
        return gradeSourceUrl ? [gradeSourceUrl] : [];
    }, [isVideoNode, videoLut.urls, node.settings, gradeSourceUrl]);

    const handleLutApplyVideo = useCallback(
        (state: LutColorState, customLut: Lut3DData | null) => videoLut.apply(state, customLut),
        [videoLut.apply],
    );

    return {
        isColorAdjustPanelOpen,
        setIsColorAdjustPanelOpen,
        isLutColorPanelOpen,
        setIsLutColorPanelOpen,
        isPanoramaPanelOpen,
        setIsPanoramaPanelOpen,
        anyGradeToolOpen,
        gradeSourceUrl,
        gradeSourceLoading,
        lutPreviewImageUrls,
        lutVideoPreviewLoading: videoLut.loading,
        handleLutApplyVideo,
        closeAllGradeTools,
        toggleColorAdjust,
        toggleLut,
        togglePanorama,
        handleColorAdjustApply,
        handleLutApply,
        handlePanoramaExport,
        colorAdjustSavedParams:
            ((node.settings as Record<string, unknown> | undefined)?.colorAdjustDraft as
                | ColorAdjustParams
                | undefined) ??
            ((node.settings as Record<string, unknown> | undefined)?.colorAdjust as
                | ColorAdjustParams
                | undefined) ??
            {},
        lutSavedState:
            ((node.settings as Record<string, unknown> | undefined)?.lutColorDraft as
                | LutColorState
                | undefined) ??
            ((node.settings as Record<string, unknown> | undefined)?.lutColor as
                | LutColorState
                | undefined),
    };
}

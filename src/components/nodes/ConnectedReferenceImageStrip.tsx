/**
 * 连线 / 上传参考图缩略图条（与 GenImageVideoNodeInline 参考图条一致）
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
    pickReferenceStripHoverPreviewSrc,
    ReferenceStripHoverPreview,
    type ReferenceStripHoverPreviewData,
} from './ReferenceStripHoverPreview';
import type { CanvasNode, Connection } from '../../types';
import { assetStore } from '../../utils/assetStore';
import { createThumbnailForAi } from '../../utils/helpers';
import {
    canDisplayConnectedRefImmediately,
    isConnectedRefOssDirectDisplayUrl,
    mergeConnectedReferenceUrls,
    resolveConnectedReferenceLocalUrl,
    resolveConnectedRefAssetId,
    shouldPreferLocalConnectedAsset,
    buildReferenceImageSourceMap,
    resolveReferenceImageSourceNodeId,
    inferReferenceStripMediaType,
    resolveConnectedReferenceDeclaredType,
    resolveReferenceStripSyncDisplayUrl,
    pickConnectedReferenceThumbDisplayUrl,
    swapReferenceStripOrder,
    buildReferenceStripSlotKey,
} from '../../utils/connectedReferenceStripUtils';
import { referenceStripTypeLabel } from '../../utils/referenceStripAtTag';
import { contentStore } from '../../utils/contentStore';
import {
    pruneReferenceKeySet,
    pruneReferenceObjectUrlMap,
    pruneReferenceThumbRecord,
    releaseStaleReferenceObjectUrl,
} from '../../utils/referenceStripMemory';
import { ConnectedReferenceStripMediaThumb } from './ConnectedReferenceStripMediaThumb';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type ConnectedInputItem = { url: string; type: 'image' | 'video' | 'audio'; assetId?: string };
const EMPTY_CONNECTIONS: Connection[] = [];
const EMPTY_NODES: CanvasNode[] = [];

export interface ConnectedReferenceImageStripProps {
    scopeNodeId: string;
    nodeSettings: Record<string, unknown> | undefined;
    isDark: boolean;
    connections?: Connection[];
    nodes?: CanvasNode[];
    getConnectedInputImages?: (nodeId: string) => string[];
    getConnectedInputItems?: (nodeId: string) => ConnectedInputItem[];
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    /** settings 中额外上传的参考图 */
    settingsReferenceImagesKey?: string;
    /** 拖拽排序写入的 order 字段 */
    settingsOrderKey?: string;
    maxCount?: number;
    className?: string;
    leadingSlot?: React.ReactNode;
    /** 缩略图行右侧（如提示词放大钮） */
    trailingSlot?: React.ReactNode;
    /** 是否显示与绘画节点一致的虚线「+」槽 */
    showPlusSlot?: boolean;
    /** 自定义「+」槽（如画布点选按钮）；传入后覆盖默认虚线槽 */
    plusSlotContent?: React.ReactNode;
    /** 点击「+」；不传则仅作可连接更多参考的提示 */
    onPlusClick?: () => void;
    /** 「+」槽 title */
    plusSlotTitle?: string;
    /** 点击缩略图时在提示词中插入 @N（N 为 1-based 序号） */
    onInsertAtReference?: (index: number) => void;
    /** 悬停放大预览；改图底栏关闭，避免大图盖住原图节点 */
    showHoverPreview?: boolean;
}

export const ConnectedReferenceImageStrip: React.FC<ConnectedReferenceImageStripProps> = ({
    scopeNodeId,
    nodeSettings,
    isDark,
    connections = EMPTY_CONNECTIONS,
    nodes = EMPTY_NODES,
    getConnectedInputImages,
    getConnectedInputItems,
    setConnections,
    updateNode,
    settingsReferenceImagesKey = 'editImageReferenceImages',
    settingsOrderKey = 'editImageInputImageOrder',
    maxCount = 5,
    className = '',
    leadingSlot,
    trailingSlot,
    showPlusSlot = false,
    plusSlotContent,
    onPlusClick,
    plusSlotTitle = '可以继续连接更多图片节点，或点击上传参考图',
    onInsertAtReference,
    showHoverPreview = true,
}) => {
    useUiLanguage();
    const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);
    const [hoverPreview, setHoverPreview] = useState<ReferenceStripHoverPreviewData | null>(null);

    // 换位 drop 后偶发不触发槽位 onDragEnd，拖拽态会卡在灰显；窗口级兜底清掉
    useEffect(() => {
        if (draggedImageIndex == null) return;
        const clearDrag = () => setDraggedImageIndex(null);
        window.addEventListener('dragend', clearDrag, true);
        window.addEventListener('drop', clearDrag, true);
        return () => {
            window.removeEventListener('dragend', clearDrag, true);
            window.removeEventListener('drop', clearDrag, true);
        };
    }, [draggedImageIndex]);

    const fromConnections = useMemo(
        () => (getConnectedInputImages?.(scopeNodeId) || []).filter(Boolean),
        [getConnectedInputImages, scopeNodeId, connections, nodes],
    );

    const fromSettings = useMemo(
        () =>
            ((nodeSettings?.[settingsReferenceImagesKey] as string[] | undefined) || []).filter(
                (u) => String(u).trim(),
            ),
        [nodeSettings, settingsReferenceImagesKey],
    );

    const referenceImages = useMemo(
        () =>
            mergeConnectedReferenceUrls({
                fromConnections,
                fromSettings,
                order: (nodeSettings?.[settingsOrderKey] as string[] | undefined) || undefined,
            }).slice(0, maxCount),
        [fromConnections, fromSettings, nodeSettings, settingsOrderKey, maxCount],
    );

    const connectedImageItems = useMemo((): ConnectedInputItem[] => {
        return (getConnectedInputItems?.(scopeNodeId) ?? []).filter(
            (x) => x?.type === 'image' || x?.type === 'video' || x?.type === 'audio',
        );
    }, [getConnectedInputItems, scopeNodeId, connections, nodes]);

    const getAssetIdForRef = useCallback(
        (_index: number, rawUrl: string) => {
            const key = String(rawUrl || '').trim();
            return connectedImageItems.find((i) => String(i.url || '').trim() === key)?.assetId;
        },
        [connectedImageItems],
    );

    const imageSourceMap = useMemo(
        () => buildReferenceImageSourceMap(connections, nodes, scopeNodeId),
        [connections, nodes, scopeNodeId],
    );

    const isFromConnection = useCallback(
        (imgSrc: string) => fromConnections.includes(imgSrc),
        [fromConnections],
    );

    const [localConnectedImageUrls, setLocalConnectedImageUrls] = useState<Map<string, string>>(() => new Map());
    const [resolvingConnectedLocalKeys, setResolvingConnectedLocalKeys] = useState<Set<string>>(() => new Set());
    const localConnectedImageUrlsRef = useRef<Map<string, string>>(new Map());
    useEffect(() => {
        localConnectedImageUrlsRef.current = localConnectedImageUrls;
    }, [localConnectedImageUrls]);

    useEffect(() => {
        let cancelled = false;
        const activeUrls = new Set(referenceImages.map((u) => String(u).trim()).filter(Boolean));

        const pruneResolvingKeys = (keys: Iterable<string>) => {
            setResolvingConnectedLocalKeys((prev) => {
                const n = new Set(prev);
                for (const k of keys) n.delete(k);
                return n;
            });
        };

        const run = async () => {
            const tasks: { rawUrl: string; assetId: string }[] = [];
            referenceImages.forEach((rawUrl, idx) => {
                if (canDisplayConnectedRefImmediately(rawUrl)) return;
                const aid = resolveConnectedRefAssetId(rawUrl, getAssetIdForRef(idx, rawUrl));
                if (!shouldPreferLocalConnectedAsset(rawUrl, aid)) return;
                if (!aid && !contentStore.isContentRef(rawUrl)) return;
                if (localConnectedImageUrlsRef.current.has(rawUrl)) return;
                tasks.push({ rawUrl, assetId: aid || '' });
            });

            if (!cancelled) {
                setLocalConnectedImageUrls((prev) => {
                    const n = new Map<string, string>();
                    for (const [k, v] of prev) {
                        if (activeUrls.has(k)) n.set(k, v);
                    }
                    return n;
                });
                setResolvingConnectedLocalKeys((prev) => {
                    const n = new Set<string>();
                    for (const k of prev) {
                        if (activeUrls.has(k)) n.add(k);
                    }
                    for (const t of tasks) n.add(t.rawUrl);
                    return n;
                });
            }

            if (tasks.length === 0) return;

            for (const { rawUrl, assetId } of tasks) {
                if (cancelled) break;
                try {
                    const u = await resolveConnectedReferenceLocalUrl(rawUrl, assetId);
                    if (cancelled) break;
                    if (u) {
                        setLocalConnectedImageUrls((prev) => {
                            const n = new Map(prev);
                            n.set(rawUrl, u);
                            return n;
                        });
                    }
                } catch {
                    /* ignore */
                } finally {
                    if (!cancelled) pruneResolvingKeys([rawUrl]);
                }
            }
        };
        void run();
        return () => {
            cancelled = true;
        };
    }, [referenceImages, getAssetIdForRef]);

    const [resolvedThumbUrls, setResolvedThumbUrls] = useState<Map<string, string>>(() => new Map());
    const resolvedThumbUrlsRef = useRef<Map<string, string>>(new Map());
    const resolvingThumbUrlsRef = useRef<Set<string>>(new Set());
    const thumbBlobUrlsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        resolvedThumbUrlsRef.current = resolvedThumbUrls;
    }, [resolvedThumbUrls]);

    useEffect(() => {
        let cancelled = false;
        const activeRemoteUrls = new Set(referenceImages);
        setResolvedThumbUrls((prev) =>
            pruneReferenceObjectUrlMap(prev, activeRemoteUrls, thumbBlobUrlsRef.current),
        );

        const resolveConnectedThumbUrls = async () => {
            const nextEntries: Array<[string, string]> = [];
            for (let idx = 0; idx < referenceImages.length; idx++) {
                const remoteUrl = referenceImages[idx];
                if (!/^https?:\/\//i.test(remoteUrl)) continue;
                // OSS 缩略图直接展示；别在每次打开提示词时再读整张本地 Blob、造 URL、重做缩略图。
                if (isConnectedRefOssDirectDisplayUrl(remoteUrl)) continue;
                const aid = resolveConnectedRefAssetId(remoteUrl, getAssetIdForRef(idx, remoteUrl));
                if (shouldPreferLocalConnectedAsset(remoteUrl, aid)) continue;
                if (cancelled) return;
                if (resolvedThumbUrlsRef.current.has(remoteUrl)) continue;
                if (resolvingThumbUrlsRef.current.has(remoteUrl)) continue;
                resolvingThumbUrlsRef.current.add(remoteUrl);
                try {
                    await assetStore.init();
                    const blob = await assetStore.getAssetBlobByRemoteUrl(remoteUrl);
                    if (!blob) continue;
                    const localUrl = URL.createObjectURL(blob);
                    thumbBlobUrlsRef.current.add(localUrl);
                    if (cancelled || !activeRemoteUrls.has(remoteUrl)) {
                        releaseStaleReferenceObjectUrl(localUrl, thumbBlobUrlsRef.current);
                        continue;
                    }
                    nextEntries.push([remoteUrl, localUrl]);
                } catch {
                    /* ignore */
                } finally {
                    resolvingThumbUrlsRef.current.delete(remoteUrl);
                }
            }
            if (cancelled) {
                for (const [, localUrl] of nextEntries) {
                    releaseStaleReferenceObjectUrl(localUrl, thumbBlobUrlsRef.current);
                }
                return;
            }
            if (nextEntries.length === 0) return;
            setResolvedThumbUrls((prev) => {
                const next = new Map(prev);
                nextEntries.forEach(([remoteUrl, localUrl]) => {
                    if (activeRemoteUrls.has(remoteUrl)) next.set(remoteUrl, localUrl);
                    else releaseStaleReferenceObjectUrl(localUrl, thumbBlobUrlsRef.current);
                });
                return next;
            });
        };
        void resolveConnectedThumbUrls();
        return () => {
            cancelled = true;
        };
    }, [referenceImages, getAssetIdForRef]);

    useEffect(() => {
        return () => {
            thumbBlobUrlsRef.current.forEach((url) => {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    /* ignore */
                }
            });
            thumbBlobUrlsRef.current.clear();
            resolvingThumbUrlsRef.current.clear();
        };
    }, []);

    const stripSources = useMemo(() => {
        return referenceImages.map((imgSrc, idx) => {
            const refAssetId = resolveConnectedRefAssetId(imgSrc, getAssetIdForRef(idx, imgSrc));
            const preferLocalRef = shouldPreferLocalConnectedAsset(imgSrc, refAssetId);
            const localPreferredUrl = localConnectedImageUrls.get(imgSrc);
            const sourceNodeId = resolveReferenceImageSourceNodeId(imgSrc, {
                scopeNodeId,
                connections,
                nodes,
                imageSourceMap,
            });
            const sourceNode = sourceNodeId ? nodes.find((n) => n.id === sourceNodeId) : undefined;
            const syncDisplay = resolveReferenceStripSyncDisplayUrl(imgSrc, sourceNode);
            const canShowImmediately = canDisplayConnectedRefImmediately(imgSrc);
            const isResolvingLocalRef =
                preferLocalRef &&
                !canShowImmediately &&
                !localPreferredUrl &&
                !syncDisplay &&
                resolvingConnectedLocalKeys.has(imgSrc);
            const referenceThumbSrc = pickConnectedReferenceThumbDisplayUrl({
                      syncDisplay,
                      localPreferredUrl,
                      resolvedThumbUrl: resolvedThumbUrls.get(imgSrc),
                      rawUrl: imgSrc,
                      preferLocalRef,
                  });
            const declaredType = resolveConnectedReferenceDeclaredType(imgSrc, idx, connectedImageItems);
            const mediaType =
                declaredType ?? inferReferenceStripMediaType(imgSrc, declaredType, sourceNode);
            return {
                imgSrc,
                refAssetId,
                referenceThumbSrc,
                isResolvingLocalRef,
                isLinked: isFromConnection(imgSrc),
                mediaType,
                sourceNode,
            };
        });
    }, [
        referenceImages,
        getAssetIdForRef,
        localConnectedImageUrls,
        resolvingConnectedLocalKeys,
        resolvedThumbUrls,
        isFromConnection,
        scopeNodeId,
        connections,
        nodes,
        imageSourceMap,
        fromConnections,
        connectedImageItems,
    ]);

    const [stripThumbs, setStripThumbs] = useState<Record<string, string>>({});
    const stripThumbInflightRef = useRef<Set<string>>(new Set());
    const stripThumbReadyRef = useRef<Set<string>>(new Set());
    const stripThumbActiveKeysRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const activeKeys = new Set<string>();
        for (const row of stripSources) {
            if (row.referenceThumbSrc) activeKeys.add(row.referenceThumbSrc);
            if (row.imgSrc) activeKeys.add(row.imgSrc);
        }
        stripThumbActiveKeysRef.current = activeKeys;
        setStripThumbs((prev) => pruneReferenceThumbRecord(prev, activeKeys));
        pruneReferenceKeySet(stripThumbReadyRef.current, activeKeys);
        pruneReferenceKeySet(stripThumbInflightRef.current, activeKeys);

        for (const row of stripSources) {
            const u = row.referenceThumbSrc;
            if (!u || row.isResolvingLocalRef || row.mediaType === 'video' || row.mediaType === 'audio') continue;
            if (stripThumbReadyRef.current.has(u)) continue;
            if (stripThumbInflightRef.current.has(u)) continue;
            const isLikelyBlobOrHugeData =
                u.startsWith('blob:') || (u.startsWith('data:image') && u.length > 100_000);
            if (!isLikelyBlobOrHugeData) continue;
            stripThumbInflightRef.current.add(u);
            const src = u;
            createThumbnailForAi(src, 256)
                .then(({ url: small }) => {
                    stripThumbInflightRef.current.delete(src);
                    if (!stripThumbActiveKeysRef.current.has(src)) return;
                    stripThumbReadyRef.current.add(src);
                    setStripThumbs((prev) =>
                        !stripThumbActiveKeysRef.current.has(src) || prev[src]
                            ? prev
                            : { ...prev, [src]: small },
                    );
                })
                .catch(() => {
                    stripThumbInflightRef.current.delete(src);
                });
        }
        return () => {
            stripThumbActiveKeysRef.current = new Set();
        };
    }, [stripSources]);

    const pruneReferenceOrder = useCallback(
        (imgSrc: string) => {
            const order = ((nodeSettings?.[settingsOrderKey] as string[] | undefined) || []).filter(Boolean);
            if (!order.includes(imgSrc)) return;
            updateNode(scopeNodeId, {
                settings: {
                    ...nodeSettings,
                    [settingsOrderKey]: order.filter((u) => u !== imgSrc),
                },
            });
        },
        [scopeNodeId, nodeSettings, settingsOrderKey, updateNode],
    );

    const handleRemove = useCallback(
        (imgSrc: string, e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const trimmed = String(imgSrc || '').trim();
            const connIdx = fromConnections.findIndex((u) => String(u).trim() === trimmed);
            const sourceNodeId = resolveReferenceImageSourceNodeId(trimmed, {
                scopeNodeId,
                connections,
                nodes,
                imageSourceMap,
                fromConnectionUrls: fromConnections,
                connectionIndex: connIdx >= 0 ? connIdx : undefined,
            });
            if (sourceNodeId && setConnections) {
                setConnections((prev) =>
                    prev.flatMap((conn) => {
                        if (conn.to !== scopeNodeId) return [conn];
                        if (conn.fromGroupNodeIds?.includes(sourceNodeId)) {
                            const nextIds = conn.fromGroupNodeIds.filter((id) => id !== sourceNodeId);
                            if (nextIds.length === 0) return [];
                            return [
                                {
                                    ...conn,
                                    from: nextIds[0],
                                    fromGroupNodeIds: nextIds,
                                },
                            ];
                        }
                        if (conn.from === sourceNodeId) return [];
                        return [conn];
                    }),
                );
                pruneReferenceOrder(trimmed);
                const cur = ((nodeSettings?.[settingsReferenceImagesKey] as string[] | undefined) || []).filter(
                    Boolean,
                );
                if (cur.includes(trimmed)) {
                    updateNode(scopeNodeId, {
                        settings: {
                            ...nodeSettings,
                            [settingsReferenceImagesKey]: cur.filter((u) => u !== trimmed),
                        },
                    });
                }
                return;
            }
            const cur = ((nodeSettings?.[settingsReferenceImagesKey] as string[] | undefined) || []).filter(Boolean);
            if (cur.includes(trimmed)) {
                updateNode(scopeNodeId, {
                    settings: {
                        ...nodeSettings,
                        [settingsReferenceImagesKey]: cur.filter((u) => u !== trimmed),
                    },
                });
                pruneReferenceOrder(trimmed);
            }
        },
        [
            imageSourceMap,
            fromConnections,
            scopeNodeId,
            nodeSettings,
            settingsReferenceImagesKey,
            connections,
            nodes,
            setConnections,
            updateNode,
            pruneReferenceOrder,
        ],
    );

    const handleReorder = useCallback(
        (fromIdx: number, toIdx: number) => {
            const next = swapReferenceStripOrder(referenceImages, fromIdx, toIdx);
            if (!next) return;
            updateNode(scopeNodeId, {
                settings: { ...nodeSettings, [settingsOrderKey]: next },
            });
            setDraggedImageIndex(null);
        },
        [referenceImages, scopeNodeId, nodeSettings, settingsOrderKey, updateNode],
    );

    if (referenceImages.length === 0 && !leadingSlot && !trailingSlot && !showPlusSlot && !plusSlotContent) return null;

    const plusSlot = plusSlotContent ? (
        plusSlotContent
    ) : showPlusSlot ? (
        <div
            role={onPlusClick ? 'button' : undefined}
            tabIndex={onPlusClick ? 0 : undefined}
            className={`relative shrink-0 w-9 h-9 rounded border border-dashed flex items-center justify-center transition-colors ${
                onPlusClick ? 'cursor-pointer' : ''
            } ${
                isDark
                    ? 'border-zinc-700 bg-[#1f1f1f]/30 hover:border-zinc-600 hover:bg-zinc-800/50'
                    : 'border-zinc-300 bg-zinc-50 hover:border-zinc-400 hover:bg-zinc-100'
            }`}
            title={plusSlotTitle}
            onClick={
                onPlusClick
                    ? (e) => {
                          e.stopPropagation();
                          onPlusClick();
                      }
                    : undefined
            }
            onKeyDown={
                onPlusClick
                    ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              onPlusClick();
                          }
                      }
                    : undefined
            }
        >
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                <path
                    d="M10 5V15M5 10H15"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    className={isDark ? 'text-zinc-600' : 'text-zinc-400'}
                />
            </svg>
        </div>
    ) : null;

    return (
        <div
            className={`flex w-full items-start ${className}`}
            onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
            }}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <ReferenceStripHoverPreview
                preview={showHoverPreview && draggedImageIndex == null ? hoverPreview : null}
            />
            <div
                className={`flex flex-1 flex-wrap items-center gap-1.5 overflow-visible ${
                    leadingSlot || showPlusSlot || plusSlotContent ? 'pt-2.5 pl-2.5 pr-1' : 'px-2 pt-2'
                }`}
            >
                {leadingSlot}
                {stripSources.map((row, idx) => (
                <div
                    key={buildReferenceStripSlotKey({
                        idx,
                        sourceNodeId: row.sourceNode?.id,
                        assetId: row.refAssetId,
                    })}
                    data-image-reorder-thumb
                    className={`relative shrink-0 cursor-grab active:cursor-grabbing touch-none select-none ${
                        draggedImageIndex === idx
                            ? isDark
                                ? 'scale-[0.97] ring-2 ring-white/40'
                                : 'scale-[0.97] ring-2 ring-zinc-400/70'
                            : ''
                    }`}
                    title={row.isLinked ? tUi("画布连线参考图，长按拖拽可调换顺序") : tUi("上传的参考图，长按拖拽可调换顺序")}
                    draggable
                    onMouseEnter={(e) => {
                        if (!showHoverPreview || draggedImageIndex != null) return;
                        const fallback =
                            stripThumbs[row.referenceThumbSrc] ||
                            row.referenceThumbSrc ||
                            row.imgSrc;
                        const src = pickReferenceStripHoverPreviewSrc(e.currentTarget, fallback);
                        if (row.mediaType !== 'audio' && !src) return;
                        setHoverPreview({
                            src,
                            rect: e.currentTarget.getBoundingClientRect(),
                            mediaType: row.mediaType,
                            title:
                                row.sourceNode?.nodeName?.trim() ||
                                (row.mediaType === 'video' ? '视频' : row.mediaType === 'audio' ? '音频' : '图片'),
                        });
                    }}
                    onMouseLeave={() => {
                        setHoverPreview(null);
                    }}
                    onDragStart={(e) => {
                        if ((e.target as HTMLElement).closest('button')) {
                            e.preventDefault();
                            return;
                        }
                        e.dataTransfer.setData('text/plain', String(idx));
                        e.dataTransfer.effectAllowed = 'move';
                        e.stopPropagation();
                        setDraggedImageIndex(idx);
                        setHoverPreview(null);
                        const el = e.currentTarget;
                        requestAnimationFrame(() => {
                            el.style.opacity = '1';
                        });
                    }}
                    onDragEnd={(e) => {
                        e.stopPropagation();
                        e.currentTarget.style.opacity = '';
                        setDraggedImageIndex(null);
                    }}
                    onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = 'move';
                    }}
                    onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDraggedImageIndex(null);
                        const from = Number(e.dataTransfer.getData('text/plain'));
                        if (!Number.isNaN(from) && from !== idx) handleReorder(from, idx);
                    }}
                >
                    <div className="group/frame relative h-9 w-9 shrink-0">
                        <span
                            className={`pointer-events-none absolute left-0 top-0 z-[3] flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[8px] font-semibold leading-none shadow-sm ${
                                isDark
                                    ? 'border-zinc-500/80 bg-[#1f1f1f] text-white'
                                    : 'border-zinc-300 bg-zinc-100 text-zinc-800'
                            }`}
                        >
                            {idx + 1}
                        </span>
                        <button
                            type="button"
                            onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                            }}
                            onClick={(e) => handleRemove(row.imgSrc, e)}
                            className="absolute -right-1 -top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-black opacity-0 transition-opacity group-hover/frame:opacity-100"
                            title={tUi("移除参考图")}
                        >
                            <X className="h-3 w-3 text-white" strokeWidth={2} aria-hidden />
                        </button>
                        <div
                            className={`relative h-9 w-9 overflow-hidden rounded border ${
                                onInsertAtReference
                                    ? 'cursor-pointer'
                                    : ''
                            } ${isDark ? 'border-zinc-700 bg-[#1f1f1f]' : 'border-zinc-300 bg-zinc-100'}`}
                            title={
                                onInsertAtReference
                                    ? tUi("点击插入 {0} 标签", referenceStripTypeLabel(row.mediaType, idx + 1,
                                        stripSources.map((item, index) => ({ mediaType: item.mediaType, position1Based: index + 1 }))))
                                    : undefined
                            }
                            onClick={
                                onInsertAtReference
                                    ? (e) => {
                                          e.stopPropagation();
                                          onInsertAtReference(idx);
                                      }
                                    : undefined
                            }
                        >
                            <ConnectedReferenceStripMediaThumb
                                rawUrl={row.imgSrc}
                                displaySrc={
                                    stripThumbs[row.referenceThumbSrc] ||
                                    row.referenceThumbSrc ||
                                    row.imgSrc
                                }
                                mediaType={row.mediaType}
                                sourceNode={row.sourceNode}
                                className="h-full w-full object-cover"
                                alt={tUi("参考{0} {1}", row.mediaType === 'video' ? '视频' : row.mediaType === 'audio' ? '音频' : '图', idx + 1)}
                                isDark={isDark}
                                isLoading={row.isResolvingLocalRef}
                                blobRecoveryAssetIds={row.refAssetId ? [row.refAssetId] : undefined}
                            />
                        </div>
                    </div>
                </div>
            ))}
                {plusSlot}
            </div>
            {trailingSlot ? (
                <div className="ml-auto shrink-0 self-center pt-2 pr-1">{trailingSlot}</div>
            ) : null}
        </div>
    );
};

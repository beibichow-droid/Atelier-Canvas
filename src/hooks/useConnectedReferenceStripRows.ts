import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActiveReferenceStripRow } from '../components/nodes/genImageVideo/GenConnectedImagesStrip';
import type { ConnectedInputItem } from '../components/nodes/genImageVideo/types/genImageVideoNodeTypes';
import type { CanvasNode, Connection } from '../types';
import { assetStore } from '../utils/assetStore';
import { getCanvasNodeThumbSyncUrl, resolveCanvasNodeThumbAssetId } from '../utils/canvasNodeThumbUrl';
import {
    buildReferenceImageSourceMap,
    canDisplayConnectedRefImmediately,
    inferReferenceStripMediaType,
    isReferenceStripPosterImage,
    resolveConnectedRefAssetId,
    resolveConnectedReferenceDeclaredType,
    resolveConnectedReferenceLocalUrl,
    resolveReferenceImageSourceNodeId,
    resolveReferenceStripSyncDisplayUrl,
    pickConnectedReferenceThumbDisplayUrl,
    resolveReferenceStripVideoPlayUrl,
    resolveReferenceStripVideoPosterUrl,
    shouldPreferLocalConnectedAsset,
} from '../utils/connectedReferenceStripUtils';
import { contentStore } from '../utils/contentStore';
import { createThumbnailForAi } from '../utils/helpers';
import { parkProbeMediaElement } from '../utils/probeMediaElement';
import type { PromptReferenceDisplayItem } from '../utils/referenceStripAtTag';
import {
    pruneReferenceKeySet,
    pruneReferenceObjectUrlMap,
    pruneReferenceThumbRecord,
    releaseStaleReferenceObjectUrl,
} from '../utils/referenceStripMemory';

function createReferenceVideoFrameThumb(videoUrl: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const url = String(videoUrl || '').trim();
        if (!url) {
            reject(new Error('视频 URL 为空'));
            return;
        }

        const video = document.createElement('video');
        parkProbeMediaElement(video);
        let settled = false;
        let timeout = 0;
        const cleanup = () => {
            window.clearTimeout(timeout);
            video.onloadedmetadata = null;
            video.onseeked = null;
            video.onerror = null;
            try {
                video.removeAttribute('src');
                video.load();
                video.remove();
            } catch {
                /* ignore */
            }
        };
        const finish = (thumb?: string, err?: Error) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (thumb) resolve(thumb);
            else reject(err || new Error('视频帧生成失败'));
        };

        const capture = () => {
            try {
                const w = video.videoWidth || 160;
                const h = video.videoHeight || 90;
                const max = 256;
                const scale = Math.min(1, max / Math.max(w, h));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(w * scale));
                canvas.height = Math.max(1, Math.round(h * scale));
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error('canvas context unavailable');
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                finish(canvas.toDataURL('image/webp', 0.78));
            } catch (e) {
                finish(undefined, e instanceof Error ? e : new Error('视频帧生成失败'));
            }
        };

        timeout = window.setTimeout(() => finish(undefined, new Error('视频帧加载超时')), 8000);
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
            try {
                const seekTo = Math.min(0.1, Math.max(0, (video.duration || 0.1) * 0.05));
                video.currentTime = seekTo;
            } catch {
                capture();
            }
        };
        video.onseeked = () => capture();
        video.onerror = () => finish(undefined, new Error('视频加载失败'));
        video.src = url;
    });
}

export type UseConnectedReferenceStripRowsOptions = {
    nodeId: string;
    connectedImages: string[];
    connectedImageItems: ConnectedInputItem[];
    connections?: Connection[];
    nodes?: CanvasNode[];
};

export function useConnectedReferenceStripRows({
    nodeId,
    connectedImages,
    connectedImageItems,
    connections,
    nodes,
}: UseConnectedReferenceStripRowsOptions) {
    const getAssetIdForConnectedImage = useCallback(
        (_index: number, rawUrl: string) => {
            const key = String(rawUrl || '').trim();
            return connectedImageItems.find((i) => String(i.url || '').trim() === key)?.assetId;
        },
        [connectedImageItems],
    );

    const [localConnectedImageUrls, setLocalConnectedImageUrls] = useState<Map<string, string>>(() => new Map());
    const [resolvingConnectedLocalKeys, setResolvingConnectedLocalKeys] = useState<Set<string>>(() => new Set());
    const localConnectedImageUrlsRef = useRef<Map<string, string>>(new Map());

    useEffect(() => {
        localConnectedImageUrlsRef.current = localConnectedImageUrls;
    }, [localConnectedImageUrls]);

    useEffect(() => {
        let cancelled = false;
        const activeUrls = new Set(connectedImages);

        const pruneResolvingKeys = (keys: string[]) => {
            if (keys.length === 0) return;
            setResolvingConnectedLocalKeys((prev) => {
                const n = new Set(prev);
                keys.forEach((k) => n.delete(k));
                return n;
            });
        };

        const syncCachesToActiveUrls = () => {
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
                return n;
            });
        };

        const run = async () => {
            const tasks: { rawUrl: string; assetId: string }[] = [];
            connectedImages.forEach((rawUrl, idx) => {
                if (canDisplayConnectedRefImmediately(rawUrl)) return;
                const aid = resolveConnectedRefAssetId(rawUrl, getAssetIdForConnectedImage(idx, rawUrl));
                if (!shouldPreferLocalConnectedAsset(rawUrl, aid)) return;
                if (!aid && !contentStore.isContentRef(rawUrl)) return;
                if (localConnectedImageUrlsRef.current.has(rawUrl)) return;
                tasks.push({ rawUrl, assetId: aid || '' });
            });

            if (!cancelled) {
                syncCachesToActiveUrls();
                if (tasks.length > 0) {
                    setResolvingConnectedLocalKeys((prev) => {
                        const n = new Set(prev);
                        for (const t of tasks) n.add(t.rawUrl);
                        return n;
                    });
                }
            }

            if (tasks.length === 0) return;

            const CONCURRENCY = 4;
            for (let i = 0; i < tasks.length; i += CONCURRENCY) {
                if (cancelled) break;
                const batch = tasks.slice(i, i + CONCURRENCY);
                await Promise.all(
                    batch.map(async ({ rawUrl, assetId }) => {
                        if (cancelled) return;
                        try {
                            const u = await resolveConnectedReferenceLocalUrl(rawUrl, assetId || undefined);
                            if (cancelled || !u) return;
                            setLocalConnectedImageUrls((prev) => {
                                const n = new Map(prev);
                                n.set(rawUrl, u);
                                return n;
                            });
                        } catch {
                            /* ignore */
                        } finally {
                            if (!cancelled) {
                                pruneResolvingKeys([rawUrl]);
                            }
                        }
                    }),
                );
            }
        };
        void run();
        return () => {
            cancelled = true;
        };
    }, [connectedImages, getAssetIdForConnectedImage]);

    const [resolvedThumbUrls, setResolvedThumbUrls] = useState<Map<string, string>>(() => new Map());
    const resolvedThumbUrlsRef = useRef<Map<string, string>>(new Map());
    const resolvingThumbUrlsRef = useRef<Set<string>>(new Set());
    const thumbBlobUrlsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        resolvedThumbUrlsRef.current = resolvedThumbUrls;
    }, [resolvedThumbUrls]);

    useEffect(() => {
        let cancelled = false;
        const activeRemoteUrls = new Set(connectedImages);

        setResolvedThumbUrls((prev) =>
            pruneReferenceObjectUrlMap(prev, activeRemoteUrls, thumbBlobUrlsRef.current),
        );

        const resolveConnectedThumbUrls = async () => {
            const nextEntries: Array<[string, string]> = [];

            for (let idx = 0; idx < connectedImages.length; idx++) {
                const remoteUrl = connectedImages[idx];
                if (!/^https?:\/\//i.test(remoteUrl)) continue;
                const aid = resolveConnectedRefAssetId(remoteUrl, getAssetIdForConnectedImage(idx, remoteUrl));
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
                    // ignore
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
    }, [connectedImages, getAssetIdForConnectedImage]);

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

    const connectedReferenceStripSources = useMemo(() => {
        const srcMap = buildReferenceImageSourceMap(connections || [], nodes || [], nodeId);
        return connectedImages.map((imgSrc, idx) => {
            const sourceNodeId = resolveReferenceImageSourceNodeId(imgSrc, {
                scopeNodeId: nodeId,
                connections: connections || [],
                nodes: nodes || [],
                imageSourceMap: srcMap,
            });
            const sourceNode = sourceNodeId ? nodes?.find((n) => n.id === sourceNodeId) : undefined;
            const refAssetId = resolveConnectedRefAssetId(
                imgSrc,
                getAssetIdForConnectedImage(idx, imgSrc) ||
                    (sourceNode ? resolveCanvasNodeThumbAssetId(sourceNode) || undefined : undefined),
            );
            const preferLocalRef = shouldPreferLocalConnectedAsset(imgSrc, refAssetId);
            const localPreferredUrl = localConnectedImageUrls.get(imgSrc);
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
            const mediaType = declaredType ?? inferReferenceStripMediaType(imgSrc, declaredType, sourceNode);
            return {
                imgSrc,
                refAssetId,
                referenceThumbSrc,
                isResolvingLocalRef,
                mediaType,
                sourceNode,
            };
        });
    }, [
        connectedImages,
        getAssetIdForConnectedImage,
        localConnectedImageUrls,
        resolvingConnectedLocalKeys,
        resolvedThumbUrls,
        nodeId,
        connections,
        nodes,
        connectedImageItems,
    ]);

    const [genReferenceStripThumbs, setGenReferenceStripThumbs] = useState<Record<string, string>>({});
    const genStripThumbInflightRef = useRef<Set<string>>(new Set());
    const genStripThumbReadyRef = useRef<Set<string>>(new Set());
    const genStripActiveKeysRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        const activeKeys = new Set<string>();
        for (const row of connectedReferenceStripSources) {
            if (row.referenceThumbSrc) activeKeys.add(row.referenceThumbSrc);
            if (row.imgSrc) activeKeys.add(row.imgSrc);
        }
        genStripActiveKeysRef.current = activeKeys;
        setGenReferenceStripThumbs((prev) => pruneReferenceThumbRecord(prev, activeKeys));
        pruneReferenceKeySet(genStripThumbReadyRef.current, activeKeys);
        pruneReferenceKeySet(genStripThumbInflightRef.current, activeKeys);

        for (const row of connectedReferenceStripSources) {
            const u = row.referenceThumbSrc;
            if (!u || row.isResolvingLocalRef || row.mediaType === 'audio') continue;
            if (genStripThumbReadyRef.current.has(u)) continue;
            if (genStripThumbInflightRef.current.has(u)) continue;

            if (row.mediaType === 'video') {
                const poster =
                    resolveReferenceStripVideoPosterUrl(row.imgSrc, u, row.sourceNode) ||
                    (row.sourceNode && isReferenceStripPosterImage(getCanvasNodeThumbSyncUrl(row.sourceNode), 'video')
                        ? getCanvasNodeThumbSyncUrl(row.sourceNode)
                        : '');
                if (poster) {
                    genStripThumbReadyRef.current.add(u);
                    setGenReferenceStripThumbs((prev) => {
                        if (prev[u] && prev[row.imgSrc]) return prev;
                        return {
                            ...prev,
                            [u]: prev[u] || poster,
                            [row.imgSrc]: prev[row.imgSrc] || poster,
                        };
                    });
                    continue;
                }

                const playUrl = resolveReferenceStripVideoPlayUrl(row.imgSrc, u, row.sourceNode);
                if (!playUrl) continue;
                genStripThumbInflightRef.current.add(u);
                const src = u;
                createReferenceVideoFrameThumb(playUrl)
                    .then((small) => {
                        genStripThumbInflightRef.current.delete(src);
                        if (!genStripActiveKeysRef.current.has(src)) return;
                        genStripThumbReadyRef.current.add(src);
                        setGenReferenceStripThumbs((prev) => {
                            const keepAlias = genStripActiveKeysRef.current.has(row.imgSrc);
                            if (!genStripActiveKeysRef.current.has(src)) return prev;
                            if (prev[src] && (!keepAlias || prev[row.imgSrc])) return prev;
                            return {
                                ...prev,
                                [src]: prev[src] || small,
                                ...(keepAlias ? { [row.imgSrc]: prev[row.imgSrc] || small } : {}),
                            };
                        });
                    })
                    .catch(() => {
                        genStripThumbInflightRef.current.delete(src);
                    });
                continue;
            }

            const isLikelyBlobOrHugeData =
                u.startsWith('blob:') || (u.startsWith('data:image') && u.length > 100_000);
            if (!isLikelyBlobOrHugeData) continue;
            genStripThumbInflightRef.current.add(u);
            const src = u;
            createThumbnailForAi(src, 256)
                .then(({ url: small }) => {
                    genStripThumbInflightRef.current.delete(src);
                    if (!genStripActiveKeysRef.current.has(src)) return;
                    genStripThumbReadyRef.current.add(src);
                    setGenReferenceStripThumbs((prev) =>
                        !genStripActiveKeysRef.current.has(src) || prev[src]
                            ? prev
                            : { ...prev, [src]: small },
                    );
                })
                .catch(() => {
                    genStripThumbInflightRef.current.delete(src);
                });
        }
        return () => {
            genStripActiveKeysRef.current = new Set();
        };
    }, [connectedReferenceStripSources]);

    const activeReferenceStripRows = useMemo((): ActiveReferenceStripRow[] => {
        return connectedReferenceStripSources.map((row) => ({ ...row, seedanceMaterial: undefined }));
    }, [connectedReferenceStripSources]);

    const promptReferenceItems = useMemo((): PromptReferenceDisplayItem[] => {
        return activeReferenceStripRows.map((row, idx) => {
            const position1Based = idx + 1;
            const thumbKey = row.referenceThumbSrc || row.imgSrc;
            let thumbSrc: string | undefined;
            if (row.mediaType === 'audio') {
                thumbSrc = undefined;
            } else if (row.mediaType === 'video') {
                thumbSrc =
                    (thumbKey && genReferenceStripThumbs[thumbKey]) ||
                    genReferenceStripThumbs[row.imgSrc] ||
                    resolveReferenceStripVideoPosterUrl(row.imgSrc, thumbKey, row.sourceNode) ||
                    (row.sourceNode &&
                    isReferenceStripPosterImage(getCanvasNodeThumbSyncUrl(row.sourceNode), 'video')
                        ? getCanvasNodeThumbSyncUrl(row.sourceNode)
                        : undefined) ||
                    undefined;
            } else {
                const candidate =
                    (thumbKey && genReferenceStripThumbs[thumbKey]) ||
                    row.referenceThumbSrc ||
                    row.imgSrc ||
                    undefined;
                thumbSrc =
                    candidate && isReferenceStripPosterImage(candidate, row.mediaType)
                        ? candidate
                        : undefined;
            }
            const sourceName = row.sourceNode?.nodeName?.trim();
            const fallbackName =
                row.mediaType === 'video' ? '视频' : row.mediaType === 'audio' ? '音频' : '参考图';
            return {
                position1Based,
                mediaType: row.mediaType,
                nodeName: sourceName || fallbackName,
                thumbSrc,
            };
        });
    }, [activeReferenceStripRows, genReferenceStripThumbs]);

    return {
        activeReferenceStripRows,
        genReferenceStripThumbs,
        promptReferenceItems,
    };
}

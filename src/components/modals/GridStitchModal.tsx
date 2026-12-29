import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    readPreviewPuzzleSettings,
    resolvePuzzleRegions,
    swapPuzzleItems,
    syncPuzzlePieces,
    type PreviewPuzzleSettings,
    type PuzzleImageSize,
} from '../../utils/previewPuzzleLogic';
import { PuzzleToolbar } from '../nodes/preview/puzzle/PuzzleToolbar';
import { PuzzleStage } from '../nodes/preview/puzzle/PuzzleStage';
import { loadPuzzleImage, renderPuzzleMergeDataUrls } from '../nodes/preview/puzzle/renderPuzzleMerge';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function yieldToMain(): Promise<void> {
    return new Promise((resolve) => {
        if (typeof requestIdleCallback !== 'undefined') {
            requestIdleCallback(() => resolve(), { timeout: 32 });
        } else {
            requestAnimationFrame(() => setTimeout(resolve, 0));
        }
    });
}

function revokeObjectUrls(urls: string[]) {
    for (const objectUrl of urls) {
        try {
            URL.revokeObjectURL(objectUrl);
        } catch {
            /* ignore */
        }
    }
}

function withSyncedPieces(settings: PreviewPuzzleSettings, urls: string[]): PreviewPuzzleSettings {
    return { ...settings, pieces: syncPuzzlePieces(settings.pieces, urls) };
}

interface GridStitchModalProps {
    isOpen: boolean;
    isDark: boolean;
    images: string[];
    /** 与 images 一一对应的 assetId，用于读取原图；缺失时使用 URL 本身 */
    assetIds?: (string | undefined)[];
    /** 按索引解析拼接用原图（画布展示 URL 与拼接源可分离） */
    resolveSlotOriginal?: (index: number, displayUrl: string) => Promise<string | null>;
    rows: number;
    cols: number;
    /** 预览节点 settings，用于恢复上次拼图布局 */
    nodeSettings?: Record<string, unknown> | null;
    onSettingsChange?: (settings: PreviewPuzzleSettings) => void;
    onClose: () => void;
    /** 开始拼接（用于画布节点进度条） */
    onStitchStart?: () => void;
    /** 拼接进度 0–100 */
    onProgress?: (progress: number) => void;
    /** 拼接失败 */
    onStitchFailed?: () => void;
    /** 返回拼接后的原图与缩略图 dataURL */
    onStitched: (result: {
        fullDataUrl: string;
        previewDataUrl: string;
        width?: number;
        height?: number;
    }) => void | Promise<void>;
}

export const GridStitchModal: React.FC<GridStitchModalProps> = ({
    isOpen,
    isDark,
    images,
    assetIds,
    resolveSlotOriginal,
    rows,
    cols,
    nodeSettings,
    onSettingsChange,
    onClose,
    onStitchStart,
    onProgress,
    onStitchFailed,
    onStitched,
}) => {
    useUiLanguage();
    const [tiles, setTiles] = useState<string[]>([]);
    const [isStitching, setIsStitching] = useState(false);
    const [puzzle, setPuzzle] = useState<PreviewPuzzleSettings>(() =>
        withSyncedPieces(readPreviewPuzzleSettings(nodeSettings || { previewGridRows: rows, previewGridCols: cols }), images),
    );
    const [firstSize, setFirstSize] = useState<PuzzleImageSize | null>(null);
    const puzzleRef = useRef(puzzle);
    puzzleRef.current = puzzle;
    const imagesInitKey = images.join('\u0001');

    useEffect(() => {
        if (!isOpen) return;
        setTiles([...images]);
        setIsStitching(false);
        setPuzzle(
            withSyncedPieces(
                readPreviewPuzzleSettings(nodeSettings || { previewGridRows: rows, previewGridCols: cols }),
                images,
            ),
        );
        // nodeSettings 回写会改引用，不能放进依赖，否则会重置弹窗。
    }, [isOpen, imagesInitKey, rows, cols]);

    useEffect(() => {
        const src = tiles[0];
        if (!src) {
            setFirstSize(null);
            return;
        }
        const img = new Image();
        img.onload = () => setFirstSize({ naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight });
        img.onerror = () => setFirstSize(null);
        img.src = src;
    }, [tiles]);

    const flushSettings = useCallback(() => {
        onSettingsChange?.(puzzleRef.current);
    }, [onSettingsChange]);

    const regions = useMemo(() => resolvePuzzleRegions(puzzle, tiles.length), [puzzle, tiles.length]);

    const handleReorderTiles = (fromIdx: number, toIdx: number) => {
        setTiles((prev) => swapPuzzleItems(prev, fromIdx, toIdx));
        setPuzzle((prev) => ({ ...prev, pieces: swapPuzzleItems(prev.pieces, fromIdx, toIdx) }));
    };

    const resolveOriginalUrl = useCallback(async (index: number, fallbackUrl: string): Promise<string> => {
        const aid = assetIds?.[index];
        let url = String(fallbackUrl || '').trim();
        if (!url) return url;

        const toObjectUrl = async (remote: string): Promise<string> => {
            if (remote.startsWith('blob:') || remote.startsWith('data:')) return remote;
            const res = await fetch(remote);
            if (!res.ok) return remote;
            const blob = await res.blob();
            return URL.createObjectURL(blob);
        };

        try {
            if (resolveSlotOriginal) {
                const preset = await resolveSlotOriginal(index, url);
                if (preset) return toObjectUrl(preset);
            }

            const [{ contentStore }, { getFullBlobForDisplayUrl, getAssetIdForDisplayBlobUrl }, ossMaterial, assetResolve] =
                await Promise.all([
                    import('../../utils/contentStore'),
                    import('../../utils/helpers'),
                    import('../../utils/globalOssMaterial'),
                    import('../../utils/historyLocalAssetResolve'),
                ]);
            const {
                isOssPublicHttpUrl,
                resolveGlobalOssThumbnailToOriginalUrl,
                normalizeOssPublicHttpUrl,
            } = ossMaterial;
            const { readPreviewWindowAssetOriginalUrl } = assetResolve;

            if (contentStore.isContentRef(url)) {
                await contentStore.init();
                const loaded = await contentStore.get(contentStore.extractId(url));
                if (loaded) url = loaded;
            }

            if (isOssPublicHttpUrl(url)) {
                const original =
                    resolveGlobalOssThumbnailToOriginalUrl(url) ||
                    normalizeOssPublicHttpUrl(url) ||
                    url;
                if (original) url = original;
            }

            const assetIdHint = aid || (url.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(url) : undefined);
            if (assetIdHint) {
                const fromStore = await readPreviewWindowAssetOriginalUrl(assetIdHint, url);
                if (fromStore) return toObjectUrl(fromStore);
            }

            if (url.startsWith('blob:')) {
                const fullBlob = await getFullBlobForDisplayUrl(url, assetIdHint || null, null);
                if (fullBlob) {
                    return URL.createObjectURL(fullBlob);
                }
            }

            if (aid) {
                const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(aid)) {
                    const result = await localCacheManager.readAsset(aid);
                    if (result?.blob) {
                        return URL.createObjectURL(result.blob);
                    }
                }
                const { assetStore } = await import('../../utils/assetStore');
                const blob = await assetStore.getAssetBlob(aid);
                if (blob) {
                    return URL.createObjectURL(blob);
                }
            }

            if (!url.startsWith('data:') && !url.startsWith('blob:')) {
                return toObjectUrl(url);
            }
        } catch {
            // 忽略错误，使用原始 URL
        }
        return url;
    }, [assetIds, resolveSlotOriginal]);

    const resolveAndLoadTiles = useCallback(
        async (
            tileUrls: string[],
        ): Promise<{ images: HTMLImageElement[]; objectUrlsToRevoke: string[] }> => {
            const objectUrlsToRevoke: string[] = [];
            const resolvedUrls = await Promise.all(
                tileUrls.map(async (url, index) => {
                    const resolved = await resolveOriginalUrl(index, url);
                    if (resolved.startsWith('blob:') && resolved !== url) {
                        objectUrlsToRevoke.push(resolved);
                    }
                    return resolved;
                }),
            );
            await yieldToMain();
            const images = await Promise.all(resolvedUrls.map((src) => loadPuzzleImage(src)));
            return { images, objectUrlsToRevoke };
        },
        [resolveOriginalUrl],
    );

    const reportProgress = useCallback(
        (value: number) => {
            onProgress?.(Math.max(0, Math.min(100, value)));
        },
        [onProgress],
    );

    const handleConfirm = useCallback(async () => {
        if (!tiles.length) return;
        flushSettings();
        setIsStitching(true);
        onStitchStart?.();
        reportProgress(3);
        await yieldToMain();
        try {
            const limited =
                puzzle.layoutMode === 'horizontal' || puzzle.layoutMode === 'vertical'
                    ? tiles
                    : tiles.slice(0, Math.max(1, regions.length));
            reportProgress(12);
            const { images: loadedImages, objectUrlsToRevoke } = await resolveAndLoadTiles(limited);
            reportProgress(58);
            try {
                reportProgress(82);
                const { fullDataUrl, previewDataUrl, width, height } = await renderPuzzleMergeDataUrls(loadedImages, {
                    ...puzzle,
                    pieces: syncPuzzlePieces(puzzle.pieces, limited),
                });
                reportProgress(92);
                setIsStitching(false);
                onClose();
                void Promise.resolve(onStitched({ fullDataUrl, previewDataUrl, width, height })).catch((err) => {
                    console.error('[GridStitchModal] 拼接结果写回失败:', err);
                });
            } finally {
                revokeObjectUrls(objectUrlsToRevoke);
            }
        } catch (e) {
            console.error('[GridStitchModal] 拼接失败:', e);
            setIsStitching(false);
            onStitchFailed?.();
        }
    }, [
        tiles,
        puzzle,
        regions,
        resolveAndLoadTiles,
        onStitchStart,
        onStitchFailed,
        reportProgress,
        onStitched,
        onClose,
        flushSettings,
    ]);

    if (!isOpen) return null;

    const hint =
        puzzle.layoutMode === 'horizontal'
            ? '横拼：拖分隔条调比例，滚轮缩放，拖移已放大的格子'
            : puzzle.layoutMode === 'vertical'
                ? '竖拼：拖分隔条调比例，滚轮缩放，拖移已放大的格子'
                : puzzle.layoutMode === 'template'
                    ? '模板：双击切换铺满/完整，滚轮缩放'
                    : '网格：拖分隔条调比例，双击切换铺满/完整';

    const closeAndFlush = () => {
        flushSettings();
        onClose();
    };

    const modalContent = (
        <div
            className="fixed inset-0 z-[120] flex items-center justify-center p-4"
            style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0.45)' }}
            onMouseDown={closeAndFlush}
        >
            <div
                className={`w-[760px] min-w-[520px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] rounded-xl shadow-2xl overflow-hidden flex flex-col flex-shrink-0 ${
                    isDark ? 'bg-[#18181b] text-zinc-100' : 'bg-white text-zinc-900'
                }`}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div
                    className={`px-4 py-3 border-b flex flex-col gap-3 flex-shrink-0 ${
                        isDark ? 'border-zinc-700' : 'border-zinc-200'
                    }`}
                >
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                            <span className="text-sm font-medium whitespace-nowrap">{tUi("拼图")}</span>
                            <span className="text-[11px] opacity-70 break-words">{tUi(hint)}</span>
                        </div>
                        <button
                            type="button"
                            className="text-xs px-2 py-1 rounded border border-transparent hover:border-zinc-500/60 whitespace-nowrap flex-shrink-0"
                            onClick={closeAndFlush}
                        >
                            {tUi("关闭")}</button>
                    </div>
                    <PuzzleToolbar
                        scopeId="preview-puzzle-modal"
                        isDark={isDark}
                        puzzle={puzzle}
                        imageCount={tiles.length}
                        onChange={setPuzzle}
                        menuZIndex={200}
                    />
                </div>
                <div
                    className={`flex-1 overflow-hidden p-4 ${
                        isDark
                            ? '[scrollbar-color:rgba(255,255,255,0.22)_transparent] [&::-webkit-scrollbar-thumb]:bg-white/20 hover:[&::-webkit-scrollbar-thumb]:bg-white/32'
                            : ''
                    }`}
                >
                    <div className="mx-auto h-[360px] w-full max-w-[640px]">
                        <PuzzleStage
                            images={tiles}
                            puzzle={puzzle}
                            isDark={isDark}
                            firstSize={firstSize}
                            fill="contain"
                            onChange={setPuzzle}
                            onReorder={handleReorderTiles}
                            overlay={(index) => (
                                <div
                                    className={`absolute top-1 left-1 text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                                        isDark ? 'bg-black/60 text-white' : 'bg-white/80 text-zinc-800'
                                    }`}
                                >
                                    {index + 1}
                                </div>
                            )}
                        />
                    </div>
                </div>
                <div
                    className={`px-4 py-3 border-t flex items-center justify-between gap-3 flex-shrink-0 ${
                        isDark ? 'border-zinc-700' : 'border-zinc-200'
                    }`}
                >
                    <span className="text-[11px] opacity-70 break-words min-w-0">
                        {tUi("当前共 ")}{tiles.length}{tUi(" 张图。预览节点保持多图，合并结果输出到右侧新节点。")}</span>
                    <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                            type="button"
                            className={`px-3 py-1.5 rounded text-xs border whitespace-nowrap ${
                                isDark
                                    ? 'border-zinc-600 text-zinc-200 hover:bg-zinc-800'
                                    : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                            }`}
                            onClick={closeAndFlush}
                            disabled={isStitching}
                        >
                            {tUi("取消")}</button>
                        <button
                            type="button"
                            className={`px-3 py-1.5 rounded text-xs font-medium border whitespace-nowrap ${
                                isDark
                                    ? 'border-violet-500 bg-violet-600 text-white hover:bg-violet-500'
                                    : 'border-blue-500 bg-blue-600 text-white hover:bg-blue-500'
                            } ${isStitching ? 'opacity-80 cursor-wait' : ''}`}
                            onClick={() => void handleConfirm()}
                            disabled={isStitching || tiles.length < 2}
                        >
                            {isStitching ? tUi("合并中…") : tUi("合并输出到新节点")}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
};

export default GridStitchModal;

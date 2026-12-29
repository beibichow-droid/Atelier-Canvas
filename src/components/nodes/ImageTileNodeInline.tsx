import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Grid3X3 } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import { useLazyContent } from '../../hooks/useLazyContent';
import { contentStore } from '../../utils/contentStore';
import { getDisplaySafeImageUrlSync } from '../../utils/blobSerialization';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { collectCanvasTileScenes } from '../../utils/tileNodeCollect';
import { setPendingTileExportView } from '../../utils/tileNodeExport';
import {
    buildTilePersistState,
    clampTileSceneIndex,
    computeTileSize,
    tileCenterOrigin,
    readTilePersistState,
    tileCssBackgroundImage,
    tilePersistEquals,
    tileScenesSignature,
    type TileExportView,
    type TileScene,
} from '../../utils/tileNodeLogic';
import { ImageTileToolbar } from './ImageTileToolbar';
import { ImageTileFullscreen } from './ImageTileFullscreen';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function toTileDisplayUrl(url: string): string {
    if (!url) return '';
    if (url.startsWith('data:image') || (url.startsWith('data:') && url.includes('image/'))) {
        return getDisplaySafeImageUrlSync(url);
    }
    return url;
}

function isUnresolvedTileSrc(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u) return true;
    return (
        u.startsWith('canvas-node:') ||
        u.startsWith('@asset:') ||
        u.startsWith('content_ref:') ||
        contentStore.isContentRef(u)
    );
}

function TilePreviewLayer({
    displayUrl,
    tileSize,
}: {
    displayUrl: string;
    tileSize: { width: number; height: number };
}) {
    useUiLanguage();
    return (
        <>
            <div
                className="absolute inset-0"
                style={{
                    backgroundImage: tileCssBackgroundImage(displayUrl),
                    backgroundRepeat: 'repeat',
                    backgroundPosition: 'center',
                    backgroundSize: `${tileSize.width}px ${tileSize.height}px`,
                }}
            />
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,rgba(8,8,12,0.04)_45%,rgba(8,8,12,0.22)_100%)]" />
        </>
    );
}

interface ImageTileNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    isSelected?: boolean;
    viewZoom?: number;
    dataVersion?: number;
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}

export const ImageTileNodeInline: React.FC<ImageTileNodeInlineProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    isSelected = false,
    viewZoom = 1,
    dataVersion = 0,
    onDownloadSelected,
}) => {
    useUiLanguage();
    const settingsRef = useRef(node.settings);
    settingsRef.current = node.settings;
    const contentRef = useRef(node.content);
    contentRef.current = node.content;

    const { scenes: collected, incomingCount } = useMemo(
        () => collectCanvasTileScenes(node.id, nodes, connections),
        [node.id, nodes, connections, dataVersion],
    );
    const collectedSig = useMemo(() => tileScenesSignature(collected), [collected]);

    const [scenes, setScenes] = useState<TileScene[]>(() =>
        Array.isArray(node.settings?.tileScenes) ? (node.settings?.tileScenes as TileScene[]) : collected,
    );
    const [expanded, setExpanded] = useState(false);
    const stageRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (collected.length === 0) {
            setScenes((cur) => (cur.length === 0 ? cur : []));
            return;
        }
        void Promise.all(
            collected.map(async (scene) => {
                try {
                    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                        const el = new Image();
                        el.onload = () => resolve(el);
                        el.onerror = () => reject(new Error('tile measure failed'));
                        el.src = scene.thumbnailUrl || scene.url;
                    });
                    return { ...scene, width: img.naturalWidth, height: img.naturalHeight };
                } catch {
                    return scene;
                }
            }),
        ).then((measured) => {
            if (cancelled) return;
            setScenes((cur) => (tileScenesSignature(cur) === tileScenesSignature(measured) ? cur : measured));
        });
        return () => {
            cancelled = true;
        };
    }, [collected, collectedSig]);

    const activeIdx = clampTileSceneIndex(node.settings?.tileSceneIndex, scenes.length);
    const active = scenes[activeIdx] || null;
    const raw = active?.url || '';

    const { content: lazy, isLoading } = useLazyContent(raw, {
        shouldLoadContent: !!raw,
        nodeType: 'input-image',
        useOriginal: true,
        preferConstantDisplay: true,
    });

    const source = lazy !== undefined ? lazy : raw && contentStore.isContentRef(raw) ? '' : raw;
    const displayUrl = source && !isUnresolvedTileSrc(source) ? toTileDisplayUrl(source) : '';

    useEffect(() => {
        if (!displayUrl || !active) return;
        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (cancelled) return;
            const width = img.naturalWidth;
            const height = img.naturalHeight;
            setScenes((cur) => {
                const i = clampTileSceneIndex(activeIdx, cur.length);
                const scene = cur[i];
                if (!scene || (scene.width === width && scene.height === height)) return cur;
                const next = cur.slice();
                next[i] = { ...scene, width, height };
                return next;
            });
        };
        img.src = displayUrl;
        return () => {
            cancelled = true;
        };
    }, [active, activeIdx, displayUrl]);

    useEffect(() => {
        const next = buildTilePersistState(scenes, activeIdx);
        const cur = readTilePersistState(settingsRef.current, contentRef.current);
        if (tilePersistEquals(cur, next)) return;
        updateNode(node.id, {
            content: next.imageUrl || undefined,
            settings: {
                ...settingsRef.current,
                ...next,
            },
        });
    }, [activeIdx, node.id, scenes, updateNode]);

    const selectScene = (index: number) => {
        const next = clampTileSceneIndex(index, scenes.length);
        if (next === activeIdx) return;
        updateNode(node.id, {
            settings: { ...settingsRef.current, tileSceneIndex: next },
        });
    };

    const tileSize = computeTileSize(active);
    const waiting = !active && incomingCount > 0;
    const canExport = Boolean((displayUrl || raw) && active);
    const canvasZoomMediaOpacity = getCanvasZoomBandOpacity(viewZoom);

    const currentDockView = (): TileExportView => {
        const width = Math.max(1, stageRef.current?.clientWidth || node.width || 360);
        const height = Math.max(1, stageRef.current?.clientHeight || node.height || 280);
        return {
            width,
            height,
            tileW: tileSize.width,
            tileH: tileSize.height,
            origin: tileCenterOrigin(width, height, tileSize.width, tileSize.height),
        };
    };

    const downloadCurrentView = (view: TileExportView) => {
        if (!canExport) return;
        setPendingTileExportView(view);
        void onDownloadSelected?.([node.id]);
    };

    const handleDownload = (e: React.MouseEvent) => {
        e.stopPropagation();
        downloadCurrentView(currentDockView());
    };

    const sceneSwitcher = scenes.length > 1 && (
        <div className="pointer-events-none absolute inset-x-2 bottom-2 z-[2] flex items-center gap-2 overflow-x-auto">
            <span className="shrink-0 rounded bg-black/50 px-1.5 py-0.5 text-[9px] text-zinc-400">
                {tUi("贴图切换")}</span>
            {scenes.map((scene, index) => (
                <button
                    key={scene.id}
                    type="button"
                    title={tUi(scene.label)}
                    className={`nodrag nopan pointer-events-auto shrink-0 rounded-full border px-3 py-1 text-[10px] transition ${
                        index === activeIdx
                            ? 'border-white/30 bg-white/10 text-zinc-100'
                            : 'border-white/10 bg-black/45 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                    }`}
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                    }}
                    onClick={(e) => {
                        e.stopPropagation();
                        selectScene(index);
                    }}
                >
                    {tUi(scene.label)}
                </button>
            ))}
        </div>
    );

    return (
        <div className="relative h-full w-full overflow-visible rounded-lg select-none">
            {isSelected && (
                <ImageTileToolbar
                    isSelected={isSelected}
                    isDark={isDark}
                    canvasZoomMediaOpacity={canvasZoomMediaOpacity}
                    canExport={canExport}
                    onDownload={handleDownload}
                    onFullscreen={(e) => {
                        e.stopPropagation();
                        if (canExport) setExpanded(true);
                    }}
                />
            )}
            {!active && !waiting ? (
                <div className="flex h-full w-full flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#1f1f1f]/50 text-zinc-500 pointer-events-none">
                    <Grid3X3 size={24} className="mb-2 opacity-50" />
                    <span className="text-xs font-medium">{tUi("连接图片查看平铺效果")}</span>
                    <span className="mt-1 text-[10px] text-zinc-600">{tUi("支持多张贴图切换预览")}</span>
                </div>
            ) : (
                <div
                    ref={stageRef}
                    className="relative h-full w-full min-h-0 overflow-hidden rounded-2xl border border-zinc-800 bg-[#09090b]"
                >
                    {active && displayUrl ? (
                        <TilePreviewLayer displayUrl={displayUrl} tileSize={tileSize} />
                    ) : waiting || isLoading ? (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-zinc-500">
                            <Grid3X3 size={24} className="animate-pulse opacity-50" />
                            <span className="text-xs font-medium">{tUi("等待贴图加载…")}</span>
                            <span className="text-[10px] text-zinc-600">
                                {tUi("已连接 ")}{incomingCount}{tUi(" 个上游，但图片还没就绪")}</span>
                        </div>
                    ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-zinc-500">
                            <Grid3X3 size={24} className="opacity-50" />
                            <span className="text-xs font-medium">{tUi("该输入不是图片")}</span>
                        </div>
                    )}
                    {sceneSwitcher}
                </div>
            )}
            {expanded && (
                <ImageTileFullscreen
                    title={node.nodeName || tUi("图片平铺")}
                    scenes={scenes}
                    sceneIndex={activeIdx}
                    displayUrl={displayUrl}
                    onClose={() => setExpanded(false)}
                    onSelectScene={selectScene}
                    onDownload={(view) => downloadCurrentView(view)}
                />
            )}
        </div>
    );
};

export default ImageTileNodeInline;

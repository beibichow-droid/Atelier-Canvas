import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { useLazyContent } from '../../hooks/useLazyContent';
import { contentStore } from '../../utils/contentStore';
import { getDisplaySafeImageUrlSync } from '../../utils/blobSerialization';
import {
    TILE_FS_BASE_EDGE,
    TILE_FS_MIN_EDGE,
    clampTileSceneIndex,
    computeTileSize,
    nextTileWheelScale,
    tileCssBackgroundImage,
    type TileExportView,
    type TileScene,
} from '../../utils/tileNodeLogic';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function toTileDisplayUrl(url: string): string {
    if (!url) return '';
    if (url.startsWith('data:image') || (url.startsWith('data:') && url.includes('image/'))) {
        return getDisplaySafeImageUrlSync(url);
    }
    return url;
}

export function ImageTileFullscreen({
    title,
    scenes,
    sceneIndex,
    displayUrl,
    onClose,
    onSelectScene,
    onDownload,
}: {
    title: string;
    scenes: TileScene[];
    sceneIndex: number;
    displayUrl?: string;
    onClose: () => void;
    onSelectScene: (index: number) => void;
    onDownload: (view: TileExportView) => void;
}) {
    useUiLanguage();
    const [scale, setScale] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [stripHot, setStripHot] = useState(false);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
    const captureRef = useRef<{ pointerId: number; target: Element } | null>(null);

    const activeIndex = clampTileSceneIndex(sceneIndex, scenes.length);
    const scene = scenes[activeIndex] || null;
    const raw = scene?.thumbnailUrl || scene?.url || '';
    const { content: lazy } = useLazyContent(raw, {
        shouldLoadContent: !!raw,
        nodeType: 'input-image',
        useOriginal: true,
        preferConstantDisplay: true,
    });
    const resolved = displayUrl
        || (lazy !== undefined ? lazy : raw && contentStore.isContentRef(raw) ? '' : raw);
    const bgUrl = resolved
        && !resolved.startsWith('canvas-node:')
        && !resolved.startsWith('@asset:')
        && !resolved.startsWith('content_ref:')
        && !contentStore.isContentRef(resolved)
        ? toTileDisplayUrl(resolved)
        : '';
    const baseSize = computeTileSize(scene, TILE_FS_BASE_EDGE, TILE_FS_MIN_EDGE, TILE_FS_BASE_EDGE);
    const tileW = Math.round(baseSize.width * scale);
    const tileH = Math.round(baseSize.height * scale);

    useEffect(() => {
        setScale(1);
        setOffset({ x: 0, y: 0 });
        dragRef.current = null;
    }, [activeIndex]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (!scene) return;
            setScale((cur) => nextTileWheelScale(cur, e.deltaY));
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [scene]);

    const endDrag = (e?: React.PointerEvent) => {
        dragRef.current = null;
        const cap = captureRef.current;
        if (cap) {
            try {
                cap.target.releasePointerCapture?.(cap.pointerId);
            } catch {
                /* ignore */
            }
            captureRef.current = null;
        } else if (e) {
            try {
                e.currentTarget.releasePointerCapture?.(e.pointerId);
            } catch {
                /* ignore */
            }
        }
    };

    const stopCanvas = (e: React.SyntheticEvent) => {
        e.stopPropagation();
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[400] overflow-hidden bg-[#09090b] text-zinc-100"
            onPointerDown={stopCanvas}
            onPointerMove={stopCanvas}
            onPointerUp={stopCanvas}
            onPointerCancel={stopCanvas}
            onMouseDown={stopCanvas}
            onMouseMove={stopCanvas}
            onClick={stopCanvas}
            onDoubleClick={stopCanvas}
            onWheel={stopCanvas}
        >
            <div
                ref={stageRef}
                className={`absolute inset-0 touch-none ${scene ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}`}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    if (!scene || e.button !== 0) return;
                    dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
                    try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        captureRef.current = { pointerId: e.pointerId, target: e.currentTarget };
                    } catch {
                        /* ignore */
                    }
                }}
                onPointerMove={(e) => {
                    e.stopPropagation();
                    const drag = dragRef.current;
                    if (!drag) return;
                    setOffset({
                        x: drag.ox + (e.clientX - drag.x),
                        y: drag.oy + (e.clientY - drag.y),
                    });
                }}
                onPointerUp={(e) => {
                    e.stopPropagation();
                    endDrag(e);
                }}
                onPointerCancel={(e) => {
                    e.stopPropagation();
                    endDrag(e);
                }}
                onLostPointerCapture={() => endDrag()}
            >
                {scene && bgUrl ? (
                    <>
                        <div
                            className="absolute inset-0"
                            style={{
                                backgroundImage: tileCssBackgroundImage(bgUrl),
                                backgroundRepeat: 'repeat',
                                backgroundPosition: `${offset.x}px ${offset.y}px`,
                                backgroundSize: `${tileW}px ${tileH}px`,
                            }}
                        />
                        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.06)_0%,rgba(6,6,8,0.08)_36%,rgba(0,0,0,0.46)_100%)]" />
                    </>
                ) : scene ? (
                    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
                        {tUi("等待贴图加载…")}</div>
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
                        {tUi("暂无贴图内容")}</div>
                )}
            </div>

            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between px-5 py-4">
                <div className="min-w-0">
                    <h2 className="truncate text-sm font-medium text-zinc-100">{title}</h2>
                    <p className="mt-1 text-xs text-zinc-500">{tUi("拖动可平移贴图，滚轮可缩放预览")}</p>
                </div>
                <div className="pointer-events-auto flex items-center gap-2">
                    <button
                        type="button"
                        className="rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-white"
                        title={tUi("下载当前视窗")}
                        disabled={!scene?.url}
                        onClick={() => {
                            if (!scene?.url) return;
                            onDownload({
                                width: window.innerWidth,
                                height: window.innerHeight,
                                tileW,
                                tileH,
                                origin: offset,
                            });
                        }}
                    >
                        <Download size={18} />
                    </button>
                    <button
                        type="button"
                        className="rounded-lg p-2 text-zinc-400 hover:bg-red-500/20 hover:text-red-400"
                        title={tUi("关闭")}
                        onClick={onClose}
                    >
                        <X size={18} />
                    </button>
                </div>
            </div>

            {scenes.length > 1 && (
                <div
                    className={`absolute inset-x-4 bottom-4 z-20 rounded-2xl border border-white/10 bg-black/70 px-2 py-2 backdrop-blur-md transition-opacity md:inset-x-6 md:bottom-6 ${
                        stripHot ? 'opacity-[0.88]' : 'opacity-[0.42]'
                    }`}
                    onMouseEnter={() => setStripHot(true)}
                    onMouseLeave={() => setStripHot(false)}
                >
                    <div className="mb-1 flex items-center justify-between px-1 text-[10px] text-zinc-500">
                        <span>{tUi("贴图切换")}</span>
                        <span>
                            {activeIndex + 1} / {scenes.length}
                        </span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto">
                        {scenes.map((item, index) => (
                            <button
                                key={item.id}
                                type="button"
                                title={tUi(item.label)}
                                className={`shrink-0 rounded-full border px-3 py-1 text-xs transition ${
                                    index === activeIndex
                                        ? 'border-white/30 bg-white/10 text-zinc-100'
                                        : 'border-white/10 bg-black/40 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                                }`}
                                onClick={() => onSelectScene(index)}
                            >
                                {tUi(item.label)}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>,
        document.body,
    );
}

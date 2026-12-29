import React, { useRef, useCallback, useLayoutEffect, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Trash2 } from 'lucide-react';
import { useLazyContent } from '../../../hooks/useLazyContent';
import {
    editImageLayerToOverlayStyle,
    imageBoundsToCoverOverlayStyle,
    pointerEventToNaturalInCover,
    clampEditImageLayerBounds,
    type ImageBoundsRect,
} from '../../../utils/imageCoverLayout';

import type { EditImageLayerRecord } from './editor/editImageDomain';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { MODEL_CHANNEL_RAIL_WIDTH } from '../genImageVideo/GenModelChannelBar';

export { EDIT_IMAGE_RATIO_OPTIONS, EDIT_IMAGE_MAX_REFERENCES, isEditImageRefReplaceIntent } from './editor/editImageDomain';
export type { EditImageLayerRecord } from './editor/editImageDomain';

/** 改图悬浮 UI：Portal 挂 body + fixed，避免节点盒外区域点击被 canvas-world 吞掉 */
export const EditImagePortalMenu: React.FC<{
    inline?: boolean;
    open: boolean;
    anchorRef: React.RefObject<HTMLElement | null>;
    isDark: boolean;
    placement?: 'above' | 'below' | 'left' | 'right';
    align?: 'left' | 'center';
    gap?: number;
    className?: string;
    /** 菜单最小宽度（px）；默认随锚点，至少 192 */
    menuMinWidth?: number;
    /** 默认以锚点宽度作为下限；固定工具栏可关闭，改由 className 明确控制宽度。 */
    matchAnchorWidth?: boolean;
    /** 例如 data-edit-image-bottom-panel，供画布事件白名单识别 */
    dataPortalAttr?: string;
    /** 整栏面板模式：不加 dropdown 默认边框/背景 */
    unstyled?: boolean;
    /** 固定在列表上方，不随选项滚动 */
    header?: React.ReactNode;
    /** 固定在左侧的渠道竖栏（双栏联动模式） */
    sidebar?: React.ReactNode;
    children: React.ReactNode;
}> = ({
    inline = false,
    open,
    anchorRef,
    isDark,
    placement = 'above',
    align = 'left',
    gap = 4,
    className = '',
    menuMinWidth,
    matchAnchorWidth = true,
    dataPortalAttr,
    unstyled = false,
    header,
    sidebar,
    children,
}) => {
    useUiLanguage();
    const menuRef = useRef<HTMLDivElement>(null);
    const hasHeader = header != null;
    const hasSidebar = sidebar != null;

    const syncPosition = useCallback(() => {
        const anchor = anchorRef.current;
        const menu = menuRef.current;
        if (!anchor || !menu || !open) return;
        const rect = anchor.getBoundingClientRect();
        const viewportPad = 8;
        const availableWidth = Math.max(0, window.innerWidth - viewportPad * 2);
        const resolvedMinWidth = hasSidebar ? Math.max(menuMinWidth ?? 260, 388) : menuMinWidth;
        const targetWidth = Math.min(
            matchAnchorWidth ? Math.max(rect.width, resolvedMinWidth ?? 192) : (resolvedMinWidth ?? 192),
            availableWidth,
        );
        menu.style.position = 'fixed';
        menu.style.zIndex = '10200';
        menu.style.minWidth = `${targetWidth}px`;
        if (resolvedMinWidth != null) {
            menu.style.width = `${targetWidth}px`;
        } else {
            menu.style.width = '';
        }
        menu.style.maxWidth = 'calc(100vw - 16px)';
        if (align === 'center') {
            menu.style.left = `${rect.left + rect.width / 2}px`;
            menu.style.transform = 'translateX(-50%)';
        } else {
            const preferredLeft = rect.left - (hasSidebar ? MODEL_CHANNEL_RAIL_WIDTH : 0);
            const clampedLeft = Math.max(viewportPad, Math.min(preferredLeft, window.innerWidth - viewportPad - targetWidth));
            menu.style.left = `${clampedLeft}px`;
            menu.style.transform = '';
        }
        if (placement === 'left') {
            menu.style.right = `${window.innerWidth - rect.left + gap}px`;
            menu.style.left = '';
            menu.style.top = `${rect.top}px`;
            menu.style.bottom = '';
            menu.style.transform = '';
        } else if (placement === 'right') {
            menu.style.left = `${rect.right + gap}px`;
            menu.style.right = '';
            menu.style.top = `${rect.top}px`;
            menu.style.bottom = '';
            menu.style.transform = '';
        } else if (placement === 'above') {
            menu.style.right = '';
            menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
            menu.style.top = '';
        } else {
            menu.style.right = '';
            menu.style.top = `${rect.bottom + gap}px`;
            menu.style.bottom = '';
        }
        if ((hasHeader || hasSidebar) && (placement === 'above' || placement === 'below')) {
            const space = placement === 'above'
                ? rect.top - gap - viewportPad
                : window.innerHeight - rect.bottom - gap - viewportPad;
            menu.style.maxHeight = `${Math.round(Math.min(Math.max(space, 120), 360))}px`;
        } else {
            menu.style.maxHeight = '';
        }
    }, [open, anchorRef, placement, align, gap, menuMinWidth, matchAnchorWidth, hasHeader, hasSidebar]);

    useLayoutEffect(() => {
        if (!open || inline) return;
        syncPosition();
        let rafId = 0;
        const tick = () => {
            syncPosition();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [open, inline, syncPosition]);

    if (!open || typeof document === 'undefined') return null;

    const portalProps = dataPortalAttr ? ({ [dataPortalAttr]: 'true' } as Record<string, string>) : {};

    const menu = (
        <div
            ref={menuRef}
            {...portalProps}
            className={
                unstyled
                    ? className
                    : `node-dropdown-menu rounded-lg shadow-xl border ${
                        hasSidebar
                            ? 'model-channel-menu model-channel-split'
                            : hasHeader
                                ? 'flex min-h-0 flex-col overflow-hidden'
                                : ''
                    } ${isDark ? 'bg-[#1f1f1f] border-zinc-700 is-dark' : 'bg-white border-zinc-200'} ${className}`
            }
            style={inline ? { pointerEvents: 'auto', position: 'absolute', top: `calc(100% + ${gap}px)`, left: '50%',
                width: '100%', transform: 'translateX(-50%)', zIndex: 10200 } : { pointerEvents: 'auto' }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            onWheel={(e) => e.stopPropagation()}
        >
            {hasSidebar ? (
                <>
                    {sidebar}
                    <div className="model-channel-main">
                        {hasHeader ? <div className="shrink-0">{header}</div> : null}
                        <div
                            data-dropdown-list-scroll
                            data-scrollable="true"
                            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide"
                        >
                            {children}
                        </div>
                    </div>
                </>
            ) : (
                <>
                    {hasHeader ? <div className="shrink-0">{header}</div> : null}
                    {hasHeader ? (
                        <div
                            data-dropdown-list-scroll
                            data-scrollable="true"
                            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide"
                        >
                            {children}
                        </div>
                    ) : (
                        children
                    )}
                </>
            )}
        </div>
    );
    return inline ? menu : createPortal(menu, document.body);
};
export const EditImageLayerOverlay: React.FC<{
    layer: EditImageLayerRecord;
    boundsOverride?: ImageBoundsRect | null;
    nodeWidth: number;
    nodeHeight: number;
    naturalWidth: number;
    naturalHeight: number;
    canvasNodeId?: string;
}> = ({ layer, boundsOverride, nodeWidth, nodeHeight, naturalWidth, naturalHeight, canvasNodeId }) => {
    useUiLanguage();
    const { content } = useLazyContent(layer.content, {
        useThumbnail: false,
        useOriginal: true,
        preferConstantDisplay: true,
        allowDirectOssUrl: true,
        allowSessionBlob: true,
        nodeType: 'input-image',
        canvasNodeId,
    });
    if (!content || layer.visible === false) return null;
    const bounds = boundsOverride ?? layer.bounds;
    const layerW = layer.resultWidth || 0;
    const layerH = layer.resultHeight || 0;
    const style = editImageLayerToOverlayStyle(
        bounds,
        layerW,
        layerH,
        nodeWidth,
        nodeHeight,
        naturalWidth,
        naturalHeight,
    );
    const fallbackSrc = /^https?:\/\//i.test(layer.content) ? layer.content : '';
    return (
        <img
            src={content}
            alt={layer.name}
            className="absolute object-contain"
            style={{
                ...style,
                opacity: (layer.opacity ?? 100) / 100,
                pointerEvents: 'none',
            }}
            draggable={false}
            onError={(event) => {
                if (!fallbackSrc || event.currentTarget.src === fallbackSrc) return;
                event.currentTarget.src = fallbackSrc;
            }}
        />
    );
};

/** 改图移动模式：整窗拖动面 + 红色选框（PS 式，在图片输入节点视窗内拖动当前图层） */
export const EditImageLayerMoveSurface: React.FC<{
    containerRef: React.RefObject<HTMLDivElement | null>;
    bounds: ImageBoundsRect;
    nodeWidth: number;
    nodeHeight: number;
    naturalWidth: number;
    naturalHeight: number;
    onPreviewBounds: (bounds: ImageBoundsRect | null) => void;
    onCommitBounds: (bounds: ImageBoundsRect) => void;
}> = ({
    containerRef,
    bounds,
    nodeWidth,
    nodeHeight,
    naturalWidth,
    naturalHeight,
    onPreviewBounds,
    onCommitBounds,
}) => {
    useUiLanguage();
    const boundsRef = useRef(bounds);
    boundsRef.current = bounds;
    const activeDragCleanupRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        return () => {
            activeDragCleanupRef.current?.();
            activeDragCleanupRef.current = null;
        };
    }, []);

    const ringStyle = imageBoundsToCoverOverlayStyle(
        bounds,
        nodeWidth,
        nodeHeight,
        naturalWidth,
        naturalHeight,
    );

    const naturalFromClient = useCallback(
        (clientX: number, clientY: number) => {
            const el = containerRef.current;
            if (!el || !nodeWidth || !nodeHeight || !naturalWidth || !naturalHeight) return null;
            return pointerEventToNaturalInCover(
                { clientX, clientY },
                el.getBoundingClientRect(),
                nodeWidth,
                nodeHeight,
                naturalWidth,
                naturalHeight,
            );
        },
        [containerRef, nodeWidth, nodeHeight, naturalWidth, naturalHeight],
    );

    const onSurfaceMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();

        const startNatural = naturalFromClient(e.clientX, e.clientY);
        if (!startNatural) return;

        activeDragCleanupRef.current?.();

        const originBounds = { ...boundsRef.current };
        document.body.style.cursor = 'move';
        document.body.style.userSelect = 'none';

        const onDocMouseMove = (ev: MouseEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
            const cur = naturalFromClient(ev.clientX, ev.clientY);
            if (!cur) return;
            const next = clampEditImageLayerBounds(
                {
                    ...originBounds,
                    x: originBounds.x + (cur.x - startNatural.x),
                    y: originBounds.y + (cur.y - startNatural.y),
                },
                naturalWidth,
                naturalHeight,
            );
            onPreviewBounds(next);
        };

        const cleanupActiveDrag = () => {
            document.removeEventListener('mousemove', onDocMouseMove, true);
            document.removeEventListener('mouseup', onDocMouseUp, true);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            activeDragCleanupRef.current = null;
        };

        const onDocMouseUp = (ev: MouseEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
            cleanupActiveDrag();

            const cur = naturalFromClient(ev.clientX, ev.clientY);
            onPreviewBounds(null);
            if (!cur) return;
            const next = clampEditImageLayerBounds(
                {
                    ...originBounds,
                    x: originBounds.x + (cur.x - startNatural.x),
                    y: originBounds.y + (cur.y - startNatural.y),
                },
                naturalWidth,
                naturalHeight,
            );
            if (next.x !== originBounds.x || next.y !== originBounds.y) {
                onCommitBounds(next);
            }
        };

        activeDragCleanupRef.current = () => {
            cleanupActiveDrag();
            onPreviewBounds(null);
        };

        document.addEventListener('mousemove', onDocMouseMove, true);
        document.addEventListener('mouseup', onDocMouseUp, true);
    };

    return (
        <>
            <div
                data-edit-image-layer-move="true"
                data-edit-image-move-surface="true"
                className="absolute inset-0 z-[100] cursor-move touch-none"
                style={{ pointerEvents: 'auto' }}
                title={tUi("拖动移动当前图层")}
                onMouseDown={onSurfaceMouseDown}
                onDoubleClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                }}
            />
            <div
                className="pointer-events-none absolute z-[101] rounded-sm ring-2 ring-red-500/90 shadow-[0_0_0_1px_rgba(255,255,255,0.35)]"
                style={ringStyle}
                aria-hidden
            />
        </>
    );
};

/** 改图橡皮：大小 / 透明度 / 羽化（底部工具条，图六样式） */
export const EditImageEraserToolbar: React.FC<{
    isDark: boolean;
    brushWidth: number;
    brushOpacity: number;
    brushFeather: number;
    onBrushWidth: (v: number) => void;
    onBrushOpacity: (v: number) => void;
    onBrushFeather: (v: number) => void;
    onClear: () => void;
    compact?: boolean;
}> = ({
    isDark,
    brushWidth,
    brushOpacity,
    brushFeather,
    onBrushWidth,
    onBrushOpacity,
    onBrushFeather,
    onClear,
    compact = false,
}) => { useUiLanguage(); return ((
    <div
        className={`flex items-center gap-3 ${
            compact
                ? 'm-0 flex-nowrap border-0 bg-transparent px-2 py-1'
                : `mt-2 flex-wrap rounded-full border px-3 py-2 ${
                      isDark ? 'border-white/10 bg-[#1f1f1f]/90' : 'border-zinc-200 bg-zinc-50'
                  }`
        }`}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
    >
        <button
            type="button"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                isDark ? 'text-zinc-300 hover:bg-white/10' : 'text-zinc-600 hover:bg-zinc-200'
            }`}
            title={tUi("清空涂抹")}
            onClick={onClear}
        >
            <Trash2 size={15} />
        </button>
        <div className={`h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-zinc-300'}`} />
        <label className={`flex ${compact ? 'w-[132px]' : 'min-w-[7rem] flex-1'} items-center gap-2 text-[11px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            <span className="shrink-0">{tUi("大小")}</span>
            <span className="w-6 shrink-0 tabular-nums">{brushWidth}</span>
            <input
                type="range"
                min={8}
                max={120}
                value={brushWidth}
                onChange={(e) => onBrushWidth(Number(e.target.value))}
                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-sky-400' : 'accent-sky-600'}`}
            />
        </label>
        <label className={`flex ${compact ? 'w-[154px]' : 'min-w-[7rem] flex-1'} items-center gap-2 text-[11px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            <span className="shrink-0">{tUi("透明度")}</span>
            <span className="w-8 shrink-0 tabular-nums">{brushOpacity}%</span>
            <input
                type="range"
                min={5}
                max={100}
                value={brushOpacity}
                onChange={(e) => onBrushOpacity(Number(e.target.value))}
                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-sky-400' : 'accent-sky-600'}`}
            />
        </label>
        <label className={`flex ${compact ? 'w-[132px]' : 'min-w-[7rem] flex-1'} items-center gap-2 text-[11px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
            <span className="shrink-0">{tUi("羽化")}</span>
            <span className="w-6 shrink-0 tabular-nums">{brushFeather}</span>
            <input
                type="range"
                min={0}
                max={64}
                value={brushFeather}
                onChange={(e) => onBrushFeather(Number(e.target.value))}
                className={`h-1.5 min-w-0 flex-1 ${isDark ? 'accent-sky-400' : 'accent-sky-600'}`}
            />
        </label>
    </div>
)); };



export { EditImageLayerEraserMask } from './editWorkspace/EditImageLayerEraserMask';

export const EditImageLayerThumb: React.FC<{ contentRef: string; isDark: boolean }> = ({ contentRef, isDark }) => {
    useUiLanguage();
    const { content, isLoading } = useLazyContent(contentRef, {
        useThumbnail: true,
        preferConstantDisplay: true,
        allowDirectOssUrl: true,
        allowSessionBlob: true,
        nodeType: 'input-image',
    });
    if (isLoading || !content) {
        return (
            <div className={`flex h-full w-full items-center justify-center ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                <Loader2 size={12} className="animate-spin text-zinc-500" />
            </div>
        );
    }
    return (
        <img
            src={content}
            alt=""
            className="h-full w-full object-cover"
            draggable={false}
            onError={(event) => {
                if (!/^https?:\/\//i.test(contentRef) || event.currentTarget.src === contentRef) return;
                event.currentTarget.src = contentRef;
            }}
        />
    );
};

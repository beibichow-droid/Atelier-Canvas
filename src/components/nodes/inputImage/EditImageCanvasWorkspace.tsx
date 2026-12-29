import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasNode } from '../../../types';
import { asElementRef } from '../../../utils/asElementRef';
import { canvasScreenDeltaToWorld } from '../../../utils/canvasRenderScale';
import { getCoverDisplayRectLocal } from '../../../utils/imageCoverLayout';
import { ExpandFrameShell } from '../../modals/expand/ExpandFrame';
import {
    clampExpandScale,
    type ExpandHandle,
} from '../../modals/expand/expandGeometry';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type ViewState = { x: number; y: number; zoom: number };

export interface EditImageCanvasWorkspaceProps {
    open: boolean;
    canvasPortalEl: HTMLElement | null;
    sourceNode: CanvasNode;
    view?: ViewState;
    isDark: boolean;
    naturalWidth: number;
    naturalHeight: number;
    generationStatus?: React.ReactNode;
    onClose: () => void;
    imageContainerRef: React.RefObject<HTMLDivElement | null>;
    bottomAnchorRef: React.RefObject<HTMLDivElement | null>;
    toolsAnchorRef: React.RefObject<HTMLDivElement | null>;
    layersAnchorRef: React.RefObject<HTMLDivElement | null>;
    /** 整图模式下可拖动外框内的原图；局部/橡皮/移动时关闭以免抢事件 */
    allowImageDrag?: boolean;
    /** 从画布点选参考图时放行节点点击，且 Escape 只退出点选 */
    canvasPickActive?: boolean;
    children: React.ReactNode;
}

export function getEditImageFrameLayout(
    nodeWidth: number,
    nodeHeight: number,
    naturalWidth: number,
    naturalHeight: number,
    scaleW: number,
    scaleH: number,
): {
    coverLeft: number;
    coverTop: number;
    baseWidth: number;
    baseHeight: number;
    frameWidth: number;
    frameHeight: number;
} {
    const cover = getCoverDisplayRectLocal(
        Math.max(1, nodeWidth || 1),
        Math.max(1, nodeHeight || 1),
        Math.max(1, naturalWidth || 1),
        Math.max(1, naturalHeight || 1),
    );
    return {
        coverLeft: cover.left,
        coverTop: cover.top,
        baseWidth: cover.width,
        baseHeight: cover.height,
        frameWidth: cover.width * scaleW,
        frameHeight: cover.height * scaleH,
    };
}

/**
 * 画布内改图工作区：布局对齐智能扩图。
 * 原图落在可拉拽 L 角标外框内，框底挂工具条，再下方是提示词面板。
 */
export const EditImageCanvasWorkspace: React.FC<EditImageCanvasWorkspaceProps> = ({
    open,
    canvasPortalEl,
    sourceNode,
    view,
    isDark,
    naturalWidth,
    naturalHeight,
    generationStatus,
    onClose,
    imageContainerRef,
    bottomAnchorRef,
    toolsAnchorRef,
    layersAnchorRef,
    allowImageDrag = false,
    canvasPickActive = false,
    children,
}) => {
    useUiLanguage();
    const [scaleW, setScaleW] = useState(1.5);
    const [scaleH, setScaleH] = useState(1.5);
    const [imageZoom, setImageZoom] = useState(1);
    const [subjectOffset, setSubjectOffset] = useState({ x: 0, y: 0 });
    const [frameOffset, setFrameOffset] = useState({ x: 0, y: 0 });
    const [isFrameInteracting, setIsFrameInteracting] = useState(false);
    const dragRef = useRef<{
        handle: ExpandHandle;
        startX: number;
        startY: number;
        startW: number;
        startH: number;
        startFrameOffset: { x: number; y: number };
        startSubjectOffset: { x: number; y: number };
    } | null>(null);
    const subjectDragRef = useRef<{
        startX: number;
        startY: number;
        startOffsetX: number;
        startOffsetY: number;
    } | null>(null);

    useEffect(() => {
        if (!open) return;
        setScaleW(1.5);
        setScaleH(1.5);
        setImageZoom(1);
        setSubjectOffset({ x: 0, y: 0 });
        setFrameOffset({ x: 0, y: 0 });
    }, [open, sourceNode.id]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            const isTyping = Boolean(target?.closest('input, textarea, [contenteditable="true"]'));
            if (event.key === 'Escape' && !isTyping) {
                if (canvasPickActive) return;
                event.preventDefault();
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [open, onClose, canvasPickActive]);

    const canvasZoom = view?.zoom && view.zoom > 0 ? view.zoom : 1;
    const layout = useMemo(
        () =>
            getEditImageFrameLayout(
                sourceNode.width,
                sourceNode.height,
                naturalWidth,
                naturalHeight,
                scaleW,
                scaleH,
            ),
        [sourceNode.width, sourceNode.height, naturalWidth, naturalHeight, scaleW, scaleH],
    );
    const maxOffsetX = Math.max(0, (layout.frameWidth - layout.baseWidth) / 2);
    const maxOffsetY = Math.max(0, (layout.frameHeight - layout.baseHeight) / 2);
    const clampedSubjectOffset = {
        x: Math.max(-maxOffsetX, Math.min(maxOffsetX, subjectOffset.x)),
        y: Math.max(-maxOffsetY, Math.min(maxOffsetY, subjectOffset.y)),
    };
    const frameWorldCenter = {
        x: sourceNode.x + layout.coverLeft + layout.baseWidth / 2 + frameOffset.x,
        y: sourceNode.y + layout.coverTop + layout.baseHeight / 2 + frameOffset.y,
    };
    const inverseScale = 1 / canvasZoom;
    const toolsGap = 14 / canvasZoom;
    const promptGap = 92 / canvasZoom;

    const onHandleMouseDown = useCallback(
        (event: React.MouseEvent, handle: ExpandHandle) => {
            event.preventDefault();
            event.stopPropagation();
            setIsFrameInteracting(true);
            dragRef.current = {
                handle,
                startX: event.clientX,
                startY: event.clientY,
                startW: scaleW,
                startH: scaleH,
                startFrameOffset: frameOffset,
                startSubjectOffset: subjectOffset,
            };
            const onMove = (ev: MouseEvent) => {
                const drag = dragRef.current;
                if (!drag) return;
                const { dx: screenDx, dy: screenDy } = canvasScreenDeltaToWorld(
                    ev.clientX - drag.startX,
                    ev.clientY - drag.startY,
                    canvasZoom,
                );
                const dx = screenDx / Math.max(layout.baseWidth, 1);
                const dy = screenDy / Math.max(layout.baseHeight, 1);
                let nextW = drag.startW;
                let nextH = drag.startH;
                if (drag.handle.includes('right')) nextW = clampExpandScale(drag.startW + dx);
                if (drag.handle.includes('left')) nextW = clampExpandScale(drag.startW - dx);
                if (drag.handle.includes('bottom')) nextH = clampExpandScale(drag.startH + dy);
                if (drag.handle.includes('top')) nextH = clampExpandScale(drag.startH - dy);
                if (drag.handle === 'left' || drag.handle === 'right') nextH = drag.startH;
                if (drag.handle === 'top' || drag.handle === 'bottom') nextW = drag.startW;

                const widthDelta = (nextW - drag.startW) * layout.baseWidth;
                const heightDelta = (nextH - drag.startH) * layout.baseHeight;
                const nextFrameOffset = { ...drag.startFrameOffset };
                const nextSubjectOffset = { ...drag.startSubjectOffset };
                if (drag.handle.includes('right')) {
                    nextFrameOffset.x += widthDelta / 2;
                    nextSubjectOffset.x -= widthDelta / 2;
                }
                if (drag.handle.includes('left')) {
                    nextFrameOffset.x -= widthDelta / 2;
                    nextSubjectOffset.x += widthDelta / 2;
                }
                if (drag.handle.includes('bottom')) {
                    nextFrameOffset.y += heightDelta / 2;
                    nextSubjectOffset.y -= heightDelta / 2;
                }
                if (drag.handle.includes('top')) {
                    nextFrameOffset.y -= heightDelta / 2;
                    nextSubjectOffset.y += heightDelta / 2;
                }
                setScaleW(nextW);
                setScaleH(nextH);
                setFrameOffset(nextFrameOffset);
                setSubjectOffset(nextSubjectOffset);
            };
            const onUp = () => {
                dragRef.current = null;
                setIsFrameInteracting(false);
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        },
        [canvasZoom, frameOffset, layout.baseHeight, layout.baseWidth, scaleH, scaleW, subjectOffset],
    );

    const onSubjectMouseDown = useCallback(
        (event: React.MouseEvent) => {
            event.stopPropagation();
            if (!allowImageDrag || event.button !== 0) return;
            event.preventDefault();
            setIsFrameInteracting(true);
            subjectDragRef.current = {
                startX: event.clientX,
                startY: event.clientY,
                startOffsetX: subjectOffset.x,
                startOffsetY: subjectOffset.y,
            };
            const onMove = (ev: MouseEvent) => {
                const drag = subjectDragRef.current;
                if (!drag) return;
                const { dx, dy } = canvasScreenDeltaToWorld(
                    ev.clientX - drag.startX,
                    ev.clientY - drag.startY,
                    canvasZoom,
                );
                setSubjectOffset({
                    x: drag.startOffsetX + dx,
                    y: drag.startOffsetY + dy,
                });
            };
            const onUp = () => {
                subjectDragRef.current = null;
                setIsFrameInteracting(false);
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        },
        [allowImageDrag, canvasZoom, subjectOffset.x, subjectOffset.y],
    );

    useLayoutEffect(() => {
        if (!open || !canvasPortalEl) return;
        let cancelled = false;
        let detach: (() => void) | undefined;
        const bind = () => {
            const el = imageContainerRef.current;
            if (!el) {
                if (!cancelled) requestAnimationFrame(bind);
                return;
            }
            const onWheel = (event: WheelEvent) => {
                event.preventDefault();
                event.stopPropagation();
                const factor = event.deltaY < 0 ? 1.1 : 0.9;
                setImageZoom((current) => Math.min(4, Math.max(0.25, current * factor)));
            };
            el.addEventListener('wheel', onWheel, { passive: false });
            detach = () => el.removeEventListener('wheel', onWheel);
        };
        bind();
        return () => {
            cancelled = true;
            detach?.();
        };
    }, [open, canvasPortalEl, imageContainerRef]);

    if (!open || !canvasPortalEl) return null;

    const chrome = `pointer-events-none absolute z-[130]`;
    const shell = (
        <div className="absolute inset-0 pointer-events-none" data-edit-image-workspace="true">
            {canvasPickActive ? null : (
                <div
                    aria-hidden
                    className="pointer-events-auto absolute z-[118] bg-black/18"
                    style={{ left: -100000, top: -100000, width: 200000, height: 200000 }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onWheel={(event) => event.stopPropagation()}
                />
            )}
            <div
                data-edit-image-workspace-shell="true"
                className="pointer-events-auto absolute z-[125]"
                style={{
                    left: frameWorldCenter.x,
                    top: frameWorldCenter.y,
                    transform: 'translate(-50%, -50%)',
                }}
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                onWheel={(event) => event.stopPropagation()}
                aria-label={tUi("画布智能改图工作区")}
            >
                <ExpandFrameShell
                    width={layout.frameWidth}
                    height={layout.frameHeight}
                    showGrid={isFrameInteracting}
                    onHandleMouseDown={onHandleMouseDown}
                    elevated={false}
                >
                    <div className="absolute inset-0 overflow-hidden">
                    <div
                        ref={asElementRef(imageContainerRef)}
                        data-edit-image-artboard="true"
                        className={`pointer-events-auto absolute left-1/2 top-1/2 overflow-hidden ${
                            allowImageDrag ? 'cursor-move' : ''
                        }`}
                        style={{
                            width: layout.baseWidth,
                            height: layout.baseHeight,
                            transform: `translate(-50%, -50%) translate(${clampedSubjectOffset.x}px, ${clampedSubjectOffset.y}px) scale(${imageZoom})`,
                            transformOrigin: 'center center',
                        }}
                        onMouseDown={onSubjectMouseDown}
                        onPointerDown={(event) => event.stopPropagation()}
                    >
                        {children}
                    </div>
                    </div>
                    {generationStatus}
                </ExpandFrameShell>
            </div>

            <div
                ref={asElementRef(toolsAnchorRef)}
                className={chrome}
                style={{
                    left: frameWorldCenter.x,
                    top: frameWorldCenter.y + layout.frameHeight / 2 + toolsGap,
                    width: 0,
                    height: 0,
                    transform: `translateX(-50%) scale(${inverseScale})`,
                    transformOrigin: 'top center',
                }}
                aria-hidden
            />
            <div
                ref={asElementRef(bottomAnchorRef)}
                className={chrome}
                style={{
                    left: frameWorldCenter.x,
                    top: frameWorldCenter.y + layout.frameHeight / 2 + promptGap,
                    width: Math.max(520, Math.min(860, layout.frameWidth * canvasZoom + 80)),
                    height: 0,
                    transform: `translateX(-50%) scale(${inverseScale})`,
                    transformOrigin: 'top center',
                }}
                aria-hidden
            />
            <div
                ref={asElementRef(layersAnchorRef)}
                className={chrome}
                style={{
                    left: frameWorldCenter.x - layout.frameWidth / 2 - 12 / canvasZoom,
                    top: frameWorldCenter.y - layout.frameHeight / 2,
                    width: 0,
                    height: 0,
                    transform: `translateX(-100%) scale(${inverseScale})`,
                    transformOrigin: 'top right',
                }}
                aria-hidden
            />
        </div>
    );

    return createPortal(shell, canvasPortalEl);
};

import React, { useRef, useState, type RefObject } from 'react';
import { tUi } from '../../../i18n/uiLanguage';

const MIN_WIDTH = 260;
const DEFAULT_WIDTH = 312;

interface Props {
    canvasRef: RefObject<HTMLCanvasElement | null>;
    cameraName: string | null;
    aspect: number;
    /** 时间线顶部到底边的距离，监视器默认贴在它上方 16px */
    bottom: number;
    onResize?: (size: { w: number; h: number }) => void;
}

/** 左下相机监视器：整块可拖拽，右上角等比缩放。 */
export function PrevisCameraMonitor({ canvasRef, cameraName, aspect, bottom, onResize }: Props) {
    const [width, setWidth] = useState(DEFAULT_WIDTH);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [dragging, setDragging] = useState(false);
    const drag = useRef<{ x: number; y: number; baseX: number; baseY: number } | null>(null);
    const height = Math.round(width / Math.max(0.3, aspect));
    const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY, baseX: offset.x, baseY: offset.y };
        setDragging(true);
    };
    const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        const start = drag.current;
        if (!start) return;
        const parent = event.currentTarget.parentElement?.getBoundingClientRect();
        const maxX = parent ? parent.width - width - 32 : Infinity;
        const maxY = parent ? parent.height - height - bottom - 24 : Infinity;
        setOffset({
            x: Math.max(-8, Math.min(maxX, start.baseX + event.clientX - start.x)),
            y: Math.max(-maxY, Math.min(bottom - 8, start.baseY + event.clientY - start.y)),
        });
    };
    const endDrag = () => { drag.current = null; setDragging(false); };
    const startResize = (event: React.PointerEvent<HTMLSpanElement>) => {
        event.stopPropagation();
        event.preventDefault();
        const startX = event.clientX;
        const base = width;
        const move = (ev: PointerEvent) => {
            const next = Math.max(MIN_WIDTH, Math.min(720, base + ev.clientX - startX));
            setWidth(next);
            onResize?.({ w: next, h: Math.round(next / Math.max(0.3, aspect)) });
        };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    return (
        <div className="previs-pip" data-dragging={dragging} style={{ width, height, bottom: bottom + 16, transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
            onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} aria-label={tUi('相机监视器')}>
            {cameraName ? <canvas ref={canvasRef as RefObject<HTMLCanvasElement>} /> : <div className="previs-empty">{tUi('还没有机位')}</div>}
            {cameraName ? <span className="previs-pip-label">{cameraName}</span> : null}
            <span className="previs-pip-resize" onPointerDown={startResize} aria-hidden />
        </div>
    );
}

import React, { useLayoutEffect, useRef, useState } from 'react';
import { useCanvasGenerationDecorationVisibility } from '../../utils/canvasGenerationDecorationVisibility';
import { getGenerationVisualElapsedSeconds } from '../../utils/canvasNodeGeneratingVisual';
import {
    drawStarField,
    planStarField,
    registerQiaodoumayiStarFieldClient,
    resolveBorderBegin,
    type StarPlan,
} from '../../utils/qiaodoumayiStarfield';

export interface QiaodoumayiStarfieldOverlayProps {
    seed?: string;
    src?: string;
    mediaType?: 'image' | 'video';
    progressFillRef?: React.RefObject<HTMLDivElement | null>;
    progressThinBarRef?: React.RefObject<HTMLDivElement | null>;
    className?: string;
}

const BORDER_STROKE = 0.879121;
/** 描边中心相对节点外沿外扩，避免压在 UI 边框上 */
const BORDER_OUTSET = 3;
const NODE_RADIUS = 16;

function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined'
        && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/**
 * 生成中星光点阵 + 发光边框。触发仍走 setNodeGeneratingVisual（API 已发送）。
 */
export const QiaodoumayiStarfieldOverlay: React.FC<QiaodoumayiStarfieldOverlayProps> = React.memo(({
    seed = 'qiaodoumayi-starfield',
    progressFillRef,
    progressThinBarRef,
    className = '',
}) => {
    const decoration = useCanvasGenerationDecorationVisibility();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [box, setBox] = useState({ width: 0, height: 0 });
    const begin = resolveBorderBegin(getGenerationVisualElapsedSeconds(seed));

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        const host = decoration.ref.current;
        if (!canvas || !host || !decoration.visible) return;

        const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
        if (!ctx) return;

        let plan: StarPlan | null = null;
        const reduced = prefersReducedMotion();
        const startElapsedMs = getGenerationVisualElapsedSeconds(seed) * 1000;

        const layout = () => {
            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);
            setBox((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
            plan = planStarField(width, height, window.devicePixelRatio || 1);
            canvas.width = plan.bitmapWidth;
            canvas.height = plan.bitmapHeight;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
        };

        layout();
        const paint = (elapsedMs: number) => {
            if (!plan) return;
            const light = document.documentElement.classList.contains('theme-light')
                || document.documentElement.getAttribute('data-theme') === 'light';
            drawStarField(ctx, plan, elapsedMs / 1000, {
                staticFrame: reduced,
                color: light ? '#111111' : '#f5fbff',
            });
        };
        paint(startElapsedMs);

        const ro = new ResizeObserver(layout);
        ro.observe(host);

        const stop = reduced
            ? () => {}
            : registerQiaodoumayiStarFieldClient(paint, startElapsedMs);

        return () => {
            stop();
            ro.disconnect();
        };
    }, [decoration.ref, decoration.visible, seed]);

    const borderPad = BORDER_OUTSET + BORDER_STROKE;
    const borderWidth = Math.max(0, box.width + BORDER_OUTSET * 2);
    const borderHeight = Math.max(0, box.height + BORDER_OUTSET * 2);
    const borderRadius = Math.min(NODE_RADIUS + BORDER_OUTSET, borderWidth / 2, borderHeight / 2);
    const svgWidth = box.width + borderPad * 2;
    const svgHeight = box.height + borderPad * 2;

    return (
        <div
            ref={decoration.ref}
            data-generation-decoration-active={decoration.visible ? 'true' : 'false'}
            className={`qiaodoumayi-starfield-root absolute inset-0 overflow-visible pointer-events-none isolate ${className}`}
            aria-hidden
        >
            {decoration.visible ? (
                <>
                    <div className="qiaodoumayi-starfield-overlay">
                        <div className="qiaodoumayi-starfield-bg" />
                        <canvas ref={canvasRef} className="qiaodoumayi-starfield-stars" />
                    </div>
                    {box.width > 0 ? (
                        <svg
                            className="qiaodoumayi-starfield-border"
                            width={svgWidth}
                            height={svgHeight}
                            style={{
                                left: -borderPad,
                                top: -borderPad,
                                width: svgWidth,
                                height: svgHeight,
                            }}
                        >
                            <rect
                                pathLength={1}
                                x={BORDER_STROKE / 2}
                                y={BORDER_STROKE / 2}
                                width={borderWidth}
                                height={borderHeight}
                                rx={borderRadius}
                                fill="none"
                                stroke="currentColor"
                                strokeDasharray="0.98 1"
                                strokeDashoffset={0.98}
                                strokeLinecap="round"
                                strokeWidth={BORDER_STROKE}
                            >
                                <animate
                                    attributeName="stroke-dashoffset"
                                    begin={begin}
                                    calcMode="spline"
                                    dur="20s"
                                    fill="freeze"
                                    keySplines="0.4 0.2 0.3 1"
                                    keyTimes="0;1"
                                    repeatCount="1"
                                    values="0.98;0"
                                />
                            </rect>
                        </svg>
                    ) : null}
                </>
            ) : null}
            <div ref={progressFillRef as React.Ref<HTMLDivElement>} className="qiaodoumayi-generation-progress-probe" />
            <div ref={progressThinBarRef as React.Ref<HTMLDivElement>} className="qiaodoumayi-generation-progress-probe" />
        </div>
    );
});

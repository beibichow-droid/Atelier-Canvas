import { useLayoutEffect, useMemo, useRef } from 'react';
import { renderSmartEditContent } from './composite';
import { SMART_EDIT_MARKER_CHROME, type SmartEditElement, type SmartEditPoint, type SmartEditTool } from './types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function drawMarkers(
    ctx: CanvasRenderingContext2D,
    elements: SmartEditElement[],
    inverseScale: number,
): void {
    for (const element of elements) {
        if (element.type !== 'marker') continue;
        ctx.save();
        ctx.strokeStyle = SMART_EDIT_MARKER_CHROME;
        ctx.fillStyle = SMART_EDIT_MARKER_CHROME;
        if (element.mode === 'bbox' && element.width > 0 && element.height > 0) {
            ctx.setLineDash([6 * inverseScale, 6 * inverseScale]);
            ctx.lineWidth = 1.25 * inverseScale;
            ctx.strokeRect(element.x, element.y, element.width, element.height);
        }
        const pinX = element.mode === 'bbox' && element.width > 0 && element.height > 0
            ? element.x + element.width
            : element.x;
        const pinY = element.mode === 'bbox' && element.width > 0 && element.height > 0
            ? element.y + element.height
            : element.y;
        const r = 9 * inverseScale;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(pinX, pinY - r * 1.15, r, Math.PI * 0.15, Math.PI * 0.85, true);
        ctx.lineTo(pinX, pinY + r * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5 * inverseScale;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `600 ${10 * inverseScale}px Inter, "PingFang SC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(element.markerIndex), pinX, pinY - r * 1.2);
        ctx.restore();
    }
}

export function pointFromCanvasEvent(
    event: React.PointerEvent<HTMLCanvasElement>,
    sourceSize: { width: number; height: number },
): SmartEditPoint | null {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
        x: ((event.clientX - rect.left) / rect.width) * sourceSize.width,
        y: ((event.clientY - rect.top) / rect.height) * sourceSize.height,
    };
}

export function SmartEditStage(props: {
    imageUrl: string;
    imageName: string;
    elements: SmartEditElement[];
    draft: SmartEditElement | null;
    tool: SmartEditTool;
    sourceSize: { width: number; height: number };
    isDark?: boolean;
    embedded?: boolean;
    onSourceSize: (size: { width: number; height: number }) => void;
    onPointerDown: (event: React.PointerEvent<HTMLCanvasElement>) => void;
    onPointerMove: (event: React.PointerEvent<HTMLCanvasElement>) => void;
    onPointerUp: (event: React.PointerEvent<HTMLCanvasElement>) => void;
    onPointerCancel: () => void;
}) {
    useUiLanguage();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const painted = useMemo(
        () => {
            const draft = props.draft;
            return draft && props.elements.some((element) => element.id === draft.id)
                ? props.elements.map((element) => element.id === draft.id ? draft : element)
                : [...props.elements, ...(draft ? [draft] : [])];
        },
        [props.draft, props.elements],
    );

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const nextW = Math.max(1, Math.round(rect.width * window.devicePixelRatio));
        const nextH = Math.max(1, Math.round(rect.height * window.devicePixelRatio));
        if (canvas.width !== nextW) canvas.width = nextW;
        if (canvas.height !== nextH) canvas.height = nextH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scaleX = canvas.width / Math.max(1, props.sourceSize.width);
        const scaleY = canvas.height / Math.max(1, props.sourceSize.height);
        ctx.save();
        ctx.scale(scaleX, scaleY);
        renderSmartEditContent(ctx, painted);
        drawMarkers(ctx, painted, 1 / Math.max(scaleX, 0.001));
        ctx.restore();
    }, [painted, props.sourceSize.height, props.sourceSize.width]);

    return (
        <div
            data-smart-edit-stage
            className={`relative max-h-[72vh] max-w-[min(86vw,920px)] overflow-hidden rounded-[28px] ${
                props.isDark === false ? 'bg-white' : 'bg-zinc-900'
            }`}
            style={props.embedded ? { maxWidth: '100%', maxHeight: 'var(--sg-tool-preview-height, min(340px, 46dvh))', borderRadius: 12 } : undefined}
        >
            <img
                src={props.imageUrl}
                alt={props.imageName}
                draggable={false}
                crossOrigin={props.imageUrl.startsWith('http') ? 'anonymous' : undefined}
                className="block max-h-[72vh] max-w-[min(86vw,920px)] select-none object-contain"
                style={props.embedded ? { maxWidth: '100%', maxHeight: 'var(--sg-tool-preview-height, min(340px, 46dvh))', width: 'auto', height: 'auto' } : undefined}
                onLoad={(event) => {
                    const image = event.currentTarget;
                    props.onSourceSize({
                        width: Math.max(1, image.naturalWidth),
                        height: Math.max(1, image.naturalHeight),
                    });
                }}
            />
            <canvas
                ref={canvasRef}
                className="absolute inset-0 h-full w-full touch-none select-none"
                style={{ cursor: props.tool === 'text' ? 'text' : 'crosshair' }}
                aria-label={tUi("智能改图画布")}
                onPointerDown={props.onPointerDown}
                onPointerMove={props.onPointerMove}
                onPointerUp={props.onPointerUp}
                onPointerCancel={props.onPointerCancel}
            />
        </div>
    );
}

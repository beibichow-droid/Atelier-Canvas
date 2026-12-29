import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SMART_EDIT_MARKER_CHROME, type SmartEditMarker } from './types';
import {
    computePreviewFrame,
    computePreviewMarkerLayout,
    MARKER_PREVIEW_HEIGHT,
    MARKER_PREVIEW_WIDTH,
} from './markerPreview';

const PIN_FILL =
    'M17.3934 5.23381C15.9629 3.80336 14.0226 3 11.9996 3C9.97668 3 8.03633 3.80336 6.60588 5.23381C5.17544 6.66426 4.37207 8.60461 4.37207 10.6276C4.37207 13.7102 6.25155 16.4555 7.98391 18.3503C9.18456 19.6635 10.5351 20.8191 11.9996 21.8264C13.4642 20.8191 14.8147 19.6635 16.0154 18.3503C17.7477 16.4555 19.6272 13.7102 19.6272 10.6276C19.6272 8.60461 18.8238 6.66426 17.3934 5.23381Z';
const PIN_OUTLINE =
    'M12 2C14.2879 2.0001 16.4826 2.90846 18.1006 4.52637C19.7187 6.14443 20.627 8.33988 20.627 10.6279C20.6268 14.0977 18.5293 17.0824 16.7529 19.0254C15.4973 20.3987 14.0885 21.6034 12.5664 22.6504L12 23.04L11.4326 22.6504C9.9105 21.6034 8.50169 20.3987 7.24609 19.0254C5.4697 17.0824 3.37222 14.0977 3.37207 10.6279C3.37207 8.33988 4.28037 6.14443 5.89844 4.52637C7.5165 2.9083 9.71195 2 12 2Z';

const WINDOW_TRANSITION =
    'left 600ms cubic-bezier(0.4, 0, 0.2, 1), top 600ms cubic-bezier(0.4, 0, 0.2, 1), width 600ms cubic-bezier(0.4, 0, 0.2, 1), height 600ms cubic-bezier(0.4, 0, 0.2, 1)';

function pinFontSize(index: number): number {
    const digits = String(index).length;
    return digits <= 1 ? 12 : digits === 2 ? 9 : 7;
}

function useDelayedFlag(active: boolean, delay: number): boolean {
    const [on, setOn] = useState(false);
    useEffect(() => {
        if (!active) {
            setOn(false);
            return;
        }
        const timer = window.setTimeout(() => setOn(true), delay);
        return () => window.clearTimeout(timer);
    }, [active, delay]);
    return on;
}

function PreviewPin({ index, x, y }: { index: number; x: number; y: number }) {
    return (
        <svg
            className="pointer-events-none absolute block drop-shadow-[0_1px_2px_#0000003d] motion-reduce:transition-none"
            width={24}
            height={24}
            viewBox="0 0 24 24"
            style={{
                left: x,
                top: y,
                transform: 'translate(-12px, -23.04px)',
                transition: WINDOW_TRANSITION,
            }}
            aria-hidden
        >
            <path d={PIN_FILL} fill={SMART_EDIT_MARKER_CHROME} />
            <path d={PIN_OUTLINE} fill="none" stroke="#fff" strokeWidth={2} />
            <text
                x="12"
                y="12.2"
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#fff"
                fontSize={pinFontSize(index)}
                fontWeight={600}
            >
                {index}
            </text>
        </svg>
    );
}

export function MarkerPreviewContent(props: {
    marker: SmartEditMarker;
    imageUrl: string;
    sourceWidth: number;
    sourceHeight: number;
    zoomed: boolean;
}) {
    const frame = computePreviewFrame(
        props.marker,
        { width: props.sourceWidth, height: props.sourceHeight },
        props.zoomed,
    );
    const layout = computePreviewMarkerLayout(props.marker, frame);
    const scale = frame.target.width / Math.max(1, frame.source.width);
    const reduceMotion =
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    return (
        <div
            className="relative block overflow-hidden rounded-xl bg-[#2a2a2c]"
            data-smart-edit-marker-preview-content
            data-zoomed={props.zoomed ? 'true' : 'false'}
            style={{ width: MARKER_PREVIEW_WIDTH, height: MARKER_PREVIEW_HEIGHT }}
        >
            <div
                className="absolute overflow-hidden"
                style={{
                    left: frame.target.x,
                    top: frame.target.y,
                    width: frame.target.width,
                    height: frame.target.height,
                    transition: reduceMotion ? 'none' : WINDOW_TRANSITION,
                }}
            >
                <img
                    alt=""
                    aria-hidden
                    draggable={false}
                    src={props.imageUrl}
                    className="pointer-events-none absolute block max-w-none select-none"
                    style={{
                        width: props.sourceWidth * scale,
                        height: props.sourceHeight * scale,
                        left: -frame.source.x * scale,
                        top: -frame.source.y * scale,
                        transition: reduceMotion ? 'none' : WINDOW_TRANSITION,
                    }}
                />
            </div>
            <div className="pointer-events-none absolute inset-0">
                {layout.mode === 'point' ? (
                    <PreviewPin index={props.marker.markerIndex} x={layout.point.x} y={layout.point.y} />
                ) : (
                    <>
                        <div
                            className="absolute box-border border-2 border-dashed"
                            style={{
                                left: layout.bounds.x,
                                top: layout.bounds.y,
                                width: layout.bounds.width,
                                height: layout.bounds.height,
                                borderColor: SMART_EDIT_MARKER_CHROME,
                                transition: reduceMotion ? 'none' : WINDOW_TRANSITION,
                            }}
                        />
                        <PreviewPin index={props.marker.markerIndex} x={layout.pinPoint.x} y={layout.pinPoint.y} />
                    </>
                )}
            </div>
        </div>
    );
}

export function MarkerPreviewTrigger(props: {
    marker: SmartEditMarker;
    imageUrl: string;
    sourceWidth: number;
    sourceHeight: number;
    forceOpen?: boolean;
    onForceOpenConsumed?: () => void;
    children: ReactNode;
}) {
    const triggerRef = useRef<HTMLSpanElement>(null);
    const [hover, setHover] = useState(false);
    const open = hover || Boolean(props.forceOpen);
    const zoomed = useDelayedFlag(open, 500);
    const [pos, setPos] = useState({ left: 0, bottom: 0 });

    useLayoutEffect(() => {
        if (!open) return;
        const rect = triggerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const width = MARKER_PREVIEW_WIDTH + 8;
        setPos({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
            bottom: Math.max(8, window.innerHeight - rect.top + 8),
        });
    }, [open]);

    useEffect(() => {
        if (!props.forceOpen || hover) return;
        const timer = window.setTimeout(() => props.onForceOpenConsumed?.(), 2600);
        return () => window.clearTimeout(timer);
    }, [hover, props.forceOpen, props.onForceOpenConsumed]);

    return (
        <span
            ref={triggerRef}
            className="relative inline-flex"
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => {
                setHover(false);
                if (props.forceOpen) props.onForceOpenConsumed?.();
            }}
        >
            {props.children}
            {open && typeof document !== 'undefined'
                ? createPortal(
                      <div
                          className="pointer-events-none fixed z-[10080] rounded-2xl bg-[#2a2a2c] p-1 shadow-[0_8px_56px_#0000003d]"
                          style={{ left: pos.left, bottom: pos.bottom }}
                          data-smart-edit-marker-preview
                      >
                          <MarkerPreviewContent
                              marker={props.marker}
                              imageUrl={props.imageUrl}
                              sourceWidth={props.sourceWidth}
                              sourceHeight={props.sourceHeight}
                              zoomed={zoomed}
                          />
                      </div>,
                      document.body,
                  )
                : null}
        </span>
    );
}

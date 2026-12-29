import React from 'react';
import {
    getPinColor,
    orderedPinIds,
    parseColorPins,
    pinDotsWidth,
    pinDotOffset,
    PIN_COLORS,
    type PinColorId,
} from '../../../utils/canvasColorPins';
import {
    useCanvasPinFilteredGroupId,
    useCanvasPinLocatedObjectId,
} from '../../../stores/canvasPinStore';
import type { CanvasNode } from '../../../types';

export function CanvasPinColorDots({
    pins,
}: {
    pins: readonly string[];
    variant?: 'title' | 'chip';
}) {
    const filteredGroupId = useCanvasPinFilteredGroupId();
    const colors = PIN_COLORS.filter((color) => orderedPinIds(pins).includes(color.id));
    if (!colors.length) return null;
    const visible = !filteredGroupId || colors.some((color) => color.id === filteredGroupId);
    const width = pinDotsWidth(colors.length);
    return (
        <span
            className="canvas-pin-color-dots inline-flex shrink-0 items-center overflow-visible leading-none"
            aria-hidden
            style={{ opacity: visible ? 1 : 0, transition: 'opacity 0.2s ease-out' }}
        >
            <span className="canvas-pin-dot-stack" style={{ width }}>
                {colors.map((color, index) => {
                    const active = filteredGroupId === color.id;
                    const dimmed = filteredGroupId != null && !active;
                    return (
                        <span
                            key={color.id}
                            data-pin-id={color.id}
                            data-pin-color={color.id}
                            data-selected={String(active)}
                            className="canvas-pin-dot"
                            style={{
                                backgroundColor: color.hex,
                                translate: `-${pinDotOffset(index, colors.length)}px 0px`,
                                filter: dimmed ? 'saturate(0.35) brightness(0.55)' : undefined,
                                zIndex: active ? colors.length + 1 : index + 1,
                            }}
                        />
                    );
                })}
            </span>
        </span>
    );
}

export function CanvasPinFilterRing({ node }: { node: CanvasNode }) {
    const pins = parseColorPins(node);
    const filteredGroupId = useCanvasPinFilteredGroupId();
    const locatedObjectId = useCanvasPinLocatedObjectId();
    if (!pins.length) return null;
    const located = locatedObjectId === node.id;
    const filteredMatch = Boolean(filteredGroupId && pins.includes(filteredGroupId));
    if (!located && !filteredMatch) return null;
    const activeId = (filteredMatch && filteredGroupId
        ? filteredGroupId
        : pins[0]) as PinColorId;
    const color = getPinColor(activeId);
    if (!color) return null;
    return (
        <div
            data-pin-ring={color.id}
            className="canvas-pin-filter-ring"
            style={{ ['--pin-active-color' as string]: color.hex }}
            aria-hidden
        />
    );
}

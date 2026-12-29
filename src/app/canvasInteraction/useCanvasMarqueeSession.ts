import { useRef, useState } from 'react';

export type CanvasMarqueeBox = {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
};

export function isCanvasMarqueeSelecting(
    isSelecting: boolean,
    selectionBox: CanvasMarqueeBox | null,
): boolean {
    return isSelecting || selectionBox != null;
}

export function isCanvasMarqueeBlockingNodeDrag(
    isSelecting: boolean,
    selectionBox: CanvasMarqueeBox | null,
    isSelectingLive: boolean,
): boolean {
    return isSelecting && selectionBox != null && isSelectingLive;
}

/**
 * Live marquee gesture. Not the selection document (selectedNodeIds / box chrome).
 * isSelectingRef is written by pointer handlers; do not mirror React state onto it.
 */
export function useCanvasMarqueeSession() {
    const [isSelecting, setIsSelecting] = useState(false);
    const [selectionBox, setSelectionBox] = useState<CanvasMarqueeBox | null>(null);
    const isSelectingRef = useRef(false);

    return {
        isSelecting,
        setIsSelecting,
        selectionBox,
        setSelectionBox,
        isSelectingRef,
    };
}

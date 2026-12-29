import { memo, type Dispatch, type MouseEvent, type SetStateAction } from 'react';
import {
    type CanvasDoodleStroke,
} from '../../app/canvasDoodle';
import type { DoodleStrokeBounds } from '../../utils/doodleGeometry';
import { CanvasDoodleDraft } from './CanvasDoodleDraft';
import type { DoodleTransientStore } from '../../app/doodleTool/doodleTransientStore';
import { type DoodleSubTool } from './DoodleFloatingToolbars';

import { CanvasDoodleSelectionChrome } from './CanvasDoodleSelectionChrome';
import { CanvasDoodleStrokeView } from './CanvasDoodleStrokeView';
import type { DoodleSelectionStore } from '../../app/doodleSelection/doodleSelectionStore';

export interface CanvasDoodleLayerProps {
    active: boolean;
    subTool: DoodleSubTool;
    passthrough: boolean;
    visibleStrokes: CanvasDoodleStroke[];
    draftStore: DoodleTransientStore;
    brushColor: string;
    brushWidth: number;
    eraserWidth: number;
    selectionStore: DoodleSelectionStore;
    selectionBounds: DoodleStrokeBounds | null;
    selectedIds: string[];
    selectionColor: string;
    isDark: boolean;
    setSelectedIds: Dispatch<SetStateAction<string[]>>;
    setSelectionColor: Dispatch<SetStateAction<string>>;
    setStrokes: Dispatch<SetStateAction<CanvasDoodleStroke[]>>;
    onBeginMove: (event: MouseEvent, ids: string[]) => void;
    onBeginResize: (
        event: MouseEvent,
        handle: string,
        ids: string[],
        bounds: DoodleStrokeBounds,
    ) => void;
    onCreateArtboard: () => void;
}

function CanvasDoodleLayerComponent({
    active,
    subTool,
    passthrough,
    visibleStrokes,
    draftStore,
    brushColor,
    brushWidth,
    eraserWidth,
    selectionStore,
    selectionBounds,
    selectedIds,
    selectionColor,
    isDark,
    setSelectedIds,
    setSelectionColor,
    setStrokes,
    onBeginMove,
    onBeginResize,
    onCreateArtboard,
}: CanvasDoodleLayerProps) {
    const selecting = active && subTool === 'select';

    return (
        <>
            <svg
                className="absolute left-0 top-0 overflow-visible"
                style={{
                    width: 1,
                    height: 1,
                    zIndex: passthrough ? 120 : 0,
                    pointerEvents: 'none',
                }}
                aria-hidden
            >
                <g>
                    {visibleStrokes.map((stroke) => (
                        <CanvasDoodleStrokeView key={stroke.id} stroke={stroke} selecting={selecting} store={selectionStore} setSelectedIds={setSelectedIds} />
                    ))}
                    <CanvasDoodleDraft store={draftStore} brushColor={brushColor} brushWidth={brushWidth} eraserWidth={eraserWidth} />
                </g>
            </svg>

            <CanvasDoodleSelectionChrome selecting={selecting} store={selectionStore} selectionBounds={selectionBounds}
                selectedIds={selectedIds} selectionColor={selectionColor} isDark={isDark}
                setSelectionColor={setSelectionColor} setStrokes={setStrokes}
                onBeginMove={onBeginMove} onBeginResize={onBeginResize} onCreateArtboard={onCreateArtboard} />
        </>
    );
}

export const CanvasDoodleLayer = memo(CanvasDoodleLayerComponent);

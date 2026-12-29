import { memo, useSyncExternalStore, type Dispatch, type SetStateAction, type MouseEvent } from 'react';
import type { CanvasDoodleStroke } from '../../app/canvasDoodle';
import type { DoodleStrokeBounds } from '../../utils/doodleGeometry';
import type { DoodleSelectionStore } from '../../app/doodleSelection/doodleSelectionStore';
import { DoodleSelectionCapsule } from './DoodleFloatingToolbars';

interface Props {
    selecting: boolean; store: DoodleSelectionStore; selectionBounds: DoodleStrokeBounds | null;
    selectedIds: string[]; selectionColor: string; isDark: boolean;
    setSelectionColor: Dispatch<SetStateAction<string>>;
    setStrokes: Dispatch<SetStateAction<CanvasDoodleStroke[]>>;
    onBeginMove(event: MouseEvent, ids: string[]): void;
    onBeginResize(event: MouseEvent, handle: string, ids: string[], bounds: DoodleStrokeBounds): void;
    onCreateArtboard(): void;
}
export const CanvasDoodleSelectionChrome = memo(function CanvasDoodleSelectionChrome({
    selecting, store, selectionBounds: durableBounds, selectedIds, selectionColor, isDark,
    setSelectionColor, setStrokes, onBeginMove, onBeginResize, onCreateArtboard,
}: Props) {
    const preview = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
    const marqueeWorld = preview.marquee, selectionBounds = preview.bounds || durableBounds;
    return <>
            {selecting && marqueeWorld && (
                <div
                    data-doodle-marquee className="absolute pointer-events-none z-[5]"
                    style={{
                        left: Math.min(marqueeWorld.x0, marqueeWorld.x1),
                        top: Math.min(marqueeWorld.y0, marqueeWorld.y1),
                        width: Math.abs(marqueeWorld.x1 - marqueeWorld.x0),
                        height: Math.abs(marqueeWorld.y1 - marqueeWorld.y0),
                        border: '1px dashed rgba(59,130,246,0.95)',
                        background: 'rgba(59,130,246,0.06)',
                    }}
                />
            )}

            {selecting && selectionBounds && selectedIds.length > 0 && (
                <>
                    <div
                        data-doodle-selection-bounds className="absolute z-[8]"
                        style={{
                            left: selectionBounds.minX,
                            top: selectionBounds.minY,
                            width: Math.max(0, selectionBounds.maxX - selectionBounds.minX),
                            height: Math.max(0, selectionBounds.maxY - selectionBounds.minY),
                            pointerEvents: 'none',
                        }}
                    >
                        <div
                            className="absolute inset-0 rounded-sm border pointer-events-none"
                            style={{
                                borderColor: isDark
                                    ? 'rgba(250,250,250,0.85)'
                                    : 'rgba(23,23,23,0.88)',
                            }}
                        />
                        <div
                            className="absolute cursor-move z-[1]"
                            style={{ inset: 8, pointerEvents: 'auto' }}
                            onMouseDown={(event) => onBeginMove(event, selectedIds)}
                        />
                        {(['nw', 'ne', 'se', 'sw'] as const).map((handle) => {
                            const cursor = handle === 'nw' || handle === 'se'
                                ? 'nwse-resize'
                                : 'nesw-resize';
                            return (
                                <div
                                    key={handle}
                                    data-doodle-resize={handle}
                                    className="absolute w-2.5 h-2.5 bg-white border border-zinc-900 box-border z-[2]"
                                    style={{
                                        left: handle.includes('w') ? 0 : '100%',
                                        top: handle.includes('n') ? 0 : '100%',
                                        transform: 'translate(-50%, -50%)',
                                        cursor,
                                        pointerEvents: 'auto',
                                    }}
                                    onMouseDown={(event) =>
                                        onBeginResize(event, handle, selectedIds, selectionBounds)
                                    }
                                />
                            );
                        })}
                    </div>
                    <DoodleSelectionCapsule
                        visible
                        isDark={isDark}
                        bounds={{
                            x: selectionBounds.minX,
                            y: selectionBounds.minY,
                            width: Math.max(0, selectionBounds.maxX - selectionBounds.minX),
                            height: Math.max(0, selectionBounds.maxY - selectionBounds.minY),
                        }}
                        selectionColor={selectionColor}
                        onSelectionColorChange={(color) => {
                            setSelectionColor(color);
                            setStrokes((previous) =>
                                previous.map((stroke) =>
                                    selectedIds.includes(stroke.id)
                                        ? { ...stroke, color }
                                        : stroke,
                                ),
                            );
                        }}
                        onCreateArtboard={onCreateArtboard}
                    />
                </>
            )}

    </>;
});

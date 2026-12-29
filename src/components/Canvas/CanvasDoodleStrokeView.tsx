import { memo, useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { canvasDoodlePointsToSmoothPath, type CanvasDoodleStroke } from '../../app/canvasDoodle';
import type { DoodleSelectionStore } from '../../app/doodleSelection/doodleSelectionStore';

/** Unselected paths retain an undefined preview snapshot and do not render on selection moves. */
export const CanvasDoodleStrokeView = memo(function CanvasDoodleStrokeView({ stroke, selecting, store, setSelectedIds }: {
    stroke: CanvasDoodleStroke; selecting: boolean; store: DoodleSelectionStore;
    setSelectedIds: Dispatch<SetStateAction<string[]>>;
}) {
    const getPoints = useCallback(() => store.getPoints(stroke.id), [store, stroke.id]);
    const preview = useSyncExternalStore(store.subscribe, getPoints, getPoints);
    const points = preview || stroke.points;
    return (
                        <path
                            data-doodle-stroke-id={stroke.id}
                            d={canvasDoodlePointsToSmoothPath(points)}
                            fill="none"
                            stroke={stroke.color}
                            strokeWidth={stroke.width}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                                pointerEvents: selecting ? 'stroke' : 'none',
                                cursor: selecting ? 'pointer' : undefined,
                            }}
                            onMouseDown={(event) => {
                                if (!selecting || event.button !== 0) return;
                                event.stopPropagation();
                                event.preventDefault();
                                const additive = event.ctrlKey || event.metaKey;
                                if (additive) {
                                    setSelectedIds((previous) =>
                                        previous.includes(stroke.id)
                                            ? previous.filter((id) => id !== stroke.id)
                                            : [...previous, stroke.id],
                                    );
                                } else {
                                    setSelectedIds([stroke.id]);
                                }
                            }}
                        />
    );
});

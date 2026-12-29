import { memo, useSyncExternalStore } from 'react';
import { buildDoodleBrushStrokesFromInput, canvasDoodlePointsToSmoothPath, doodleInputHasPenPressure, pressureToWidthMultiplier } from '../../app/canvasDoodle';
import type { DoodleTransientStore } from '../../app/doodleTool/doodleTransientStore';

/** Live preview only: durable paths and their selection UI are not subscribed to pointer samples. */
export const CanvasDoodleDraft = memo(function CanvasDoodleDraft({ store, brushColor, brushWidth, eraserWidth }: {
    store: DoodleTransientStore; brushColor: string; brushWidth: number; eraserWidth: number;
}) {
    const draft = useSyncExternalStore(store.subscribeDraft, store.getDraft, store.getDraft);
    if (!draft) return null;
    const { points: draftPoints, input: draftInputPoints, mode: subTool } = draft;
    const hasDraftLine = draftPoints.length >= 2 && draftInputPoints.length >= 2;
    return <g data-doodle-draft>
                    {hasDraftLine && subTool === 'eraser' && (
                        <path
                            d={canvasDoodlePointsToSmoothPath(draftPoints!)}
                            fill="none"
                            stroke="rgba(239,68,68,0.55)"
                            strokeWidth={eraserWidth}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={0.92}
                            style={{ pointerEvents: 'none' }}
                        />
                    )}
                    {hasDraftLine &&
                        subTool === 'brush' &&
                        !doodleInputHasPenPressure(draftInputPoints!) && (
                            <path
                                d={canvasDoodlePointsToSmoothPath(draftPoints!)}
                                fill="none"
                                stroke={brushColor}
                                strokeWidth={brushWidth}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                opacity={0.92}
                                style={{ pointerEvents: 'none' }}
                            />
                        )}
                    {hasDraftLine &&
                        subTool === 'brush' &&
                        doodleInputHasPenPressure(draftInputPoints!) &&
                        buildDoodleBrushStrokesFromInput(
                            draftInputPoints!,
                            brushColor,
                            brushWidth,
                        ).map((stroke, index) => (
                            <path
                                key={`doodle-draft-p-${index}`}
                                d={canvasDoodlePointsToSmoothPath(stroke.points)}
                                fill="none"
                                stroke={stroke.color}
                                strokeWidth={stroke.width}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                opacity={0.92}
                                style={{ pointerEvents: 'none' }}
                            />
                        ))}
                    {draftInputPoints?.length === 1 && draftPoints?.length === 1 && (() => {
                        const point = draftInputPoints[0];
                        const erasing = subTool === 'eraser';
                        const width = erasing
                            ? eraserWidth
                            : Math.max(0.6, brushWidth * pressureToWidthMultiplier(point.pressure));
                        return (
                            <path
                                d={`M ${point.x} ${point.y} L ${point.x + 0.6} ${point.y}`}
                                fill="none"
                                stroke={erasing ? 'rgba(239,68,68,0.55)' : brushColor}
                                strokeWidth={width}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                opacity={0.92}
                                style={{ pointerEvents: 'none' }}
                            />
                        );
                    })()}
    </g>;
});

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    applyPuzzleDividerDrag,
    applyPuzzlePiecePan,
    applyPuzzlePieceWheel,
    normalizeRatios,
    puzzleCellCss,
    puzzleConcatCellBox,
    puzzleDividerStops,
    puzzleStageCss,
    resolvePuzzleAspect,
    resolvePuzzleRegions,
    resolvePuzzleRows,
    swapPuzzleItems,
    togglePuzzlePieceFit,
    type PreviewPuzzleSettings,
    type PuzzleImageSize,
    type PuzzlePiece,
} from '../../../../utils/previewPuzzleLogic';

export type PuzzleStageInteract = {
    reorder?: boolean;
    wheel?: boolean;
    pan?: boolean;
    dividers?: boolean;
    toggleFit?: boolean;
};

export function PuzzleStage({
    images,
    puzzle,
    isDark,
    firstSize,
    fill = 'contain',
    interact,
    onChange,
    onReorder,
    overlay,
    onCellPointerDown,
    onCellDoubleClick,
    className = '',
}: {
    images: string[];
    puzzle: PreviewPuzzleSettings;
    isDark: boolean;
    firstSize?: PuzzleImageSize | null;
    fill?: 'contain' | 'stretch';
    interact?: PuzzleStageInteract;
    onChange: (next: PreviewPuzzleSettings) => void;
    onReorder?: (from: number, to: number) => void;
    overlay?: (index: number) => React.ReactNode;
    onCellPointerDown?: (index: number, event: React.PointerEvent<HTMLDivElement>) => void;
    onCellDoubleClick?: (index: number) => void;
    className?: string;
}) {
    const flags = { reorder: true, wheel: true, pan: true, dividers: true, toggleFit: true, ...interact };
    const rootRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const piecesRef = useRef(puzzle.pieces);
    piecesRef.current = puzzle.pieces;
    const puzzleRef = useRef(puzzle);
    puzzleRef.current = puzzle;
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const [draftColRatios, setDraftColRatios] = useState<number[] | null>(null);
    const [draftRowRatios, setDraftRowRatios] = useState<number[] | null>(null);
    const [draftConcatRatios, setDraftConcatRatios] = useState<number[] | null>(null);
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
    const [imageSizes, setImageSizes] = useState<Record<string, PuzzleImageSize>>({});

    const live = useMemo<PreviewPuzzleSettings>(
        () => ({
            ...puzzle,
            gridColRatios: draftColRatios ?? puzzle.gridColRatios,
            gridRowRatios: draftRowRatios ?? puzzle.gridRowRatios,
            concatRatios: draftConcatRatios ?? puzzle.concatRatios,
        }),
        [puzzle, draftColRatios, draftRowRatios, draftConcatRatios],
    );
    const regions = useMemo(() => resolvePuzzleRegions(live, images.length), [live, images.length]);
    const aspect = useMemo(() => resolvePuzzleAspect(live, firstSize, images.length), [live, firstSize, images.length]);
    const isConcat = live.layoutMode === 'horizontal' || live.layoutMode === 'vertical';
    const gridCols = live.gridCols;
    const gridRows = resolvePuzzleRows(images.length, live.gridCols, live.gridRows);

    const patchPieces = (pieces: PuzzlePiece[]) => onChange({ ...puzzle, pieces });
    const cellChrome = (withShadow = true): React.CSSProperties => ({
        borderRadius: live.style.borderRadius,
        border: live.style.borderWidth > 0 ? `${live.style.borderWidth}px solid ${live.style.borderColor}` : undefined,
        boxShadow:
            withShadow && live.style.shadowEnabled
                ? `0 2px ${live.style.shadowBlur}px ${live.style.shadowColor}`
                : undefined,
    });
    useEffect(() => {
        const root = rootRef.current;
        if (!root || !flags.wheel) return;
        const onWheel = (event: WheelEvent) => {
            const mode = puzzleRef.current.layoutMode;
            const isConcat = mode === 'horizontal' || mode === 'vertical';
            const wantZoom = event.ctrlKey || event.metaKey;
            if (isConcat && !wantZoom) {
                event.preventDefault();
                event.stopPropagation();
                if (mode === 'vertical') {
                    root.scrollTop += event.deltaY;
                } else {
                    root.scrollLeft += event.deltaY || event.deltaX;
                }
                return;
            }
            const cell = (event.target as HTMLElement | null)?.closest?.('[data-puzzle-cell]');
            if (!cell || !root.contains(cell)) return;
            event.preventDefault();
            event.stopPropagation();
            const index = Number((cell as HTMLElement).dataset.puzzleCell);
            const box = cell.getBoundingClientRect();
            const ox = box.width > 0 ? (event.clientX - box.left) / box.width : 0.5;
            const oy = box.height > 0 ? (event.clientY - box.top) / box.height : 0.5;
            const current = puzzleRef.current;
            onChangeRef.current({
                ...current,
                pieces: current.pieces.map((item, i) =>
                    i === index ? applyPuzzlePieceWheel(item, event.deltaY, ox, oy) : item,
                ),
            });
        };
        root.addEventListener('wheel', onWheel, { passive: false, capture: true });
        return () => root.removeEventListener('wheel', onWheel, true);
    }, [flags.wheel]);

    const startDivider = (
        kind: 'col' | 'row' | 'concat',
        index: number,
        event: React.PointerEvent,
        count: number,
        current: number[] | null,
        min: number,
    ) => {
        event.preventDefault();
        event.stopPropagation();
        const box = stageRef.current?.getBoundingClientRect();
        if (!box) return;
        const vertical = kind === 'row' || (kind === 'concat' && live.layoutMode === 'vertical');
        const size = vertical ? box.height : box.width;
        const start = vertical ? event.clientY : event.clientX;
        const base = normalizeRatios(current, count);
        let last = base;
        const move = (ev: PointerEvent) => {
            last = applyPuzzleDividerDrag(base, index, (vertical ? ev.clientY : ev.clientX) - start, size, min);
            if (kind === 'col') setDraftColRatios(last);
            else if (kind === 'row') setDraftRowRatios(last);
            else setDraftConcatRatios(last);
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            onChange({
                ...puzzle,
                ...(kind === 'col'
                    ? { gridColRatios: last }
                    : kind === 'row'
                        ? { gridRowRatios: last }
                        : { concatRatios: last }),
            });
            setDraftColRatios(null);
            setDraftRowRatios(null);
            setDraftConcatRatios(null);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };

    const renderCell = (url: string, index: number, className: string, style?: React.CSSProperties) => {
        const piece = live.pieces[index] || {
            sourceId: url,
            fit: 'cover' as const,
            offsetX: 0.5,
            offsetY: 0.5,
            zoom: 1,
        };
        const zoom = piece.zoom || 1;
        return (
            <div
                key={`puzzle-cell-${index}`}
                data-puzzle-cell={index}
                className={`nodrag nopan nowheel ${className} ${draggedIndex === index ? 'opacity-60' : ''}`}
                style={style}
                onDoubleClick={() => {
                    if (flags.toggleFit) {
                        patchPieces(live.pieces.map((item, i) => (i === index ? togglePuzzlePieceFit(item) : item)));
                        return;
                    }
                    onCellDoubleClick?.(index);
                }}
                onPointerDown={(event) => {
                    if (flags.pan && (piece.fit === 'cover' || piece.zoom > 1) && (fill === 'contain' || piece.zoom > 1)) {
                        event.preventDefault();
                        event.stopPropagation();
                        const startX = event.clientX;
                        const startY = event.clientY;
                        const startOX = piece.offsetX;
                        const startOY = piece.offsetY;
                        const move = (ev: PointerEvent) => {
                            patchPieces(
                                piecesRef.current.map((item, i) =>
                                    i === index ? applyPuzzlePiecePan(item, startOX, startOY, ev.clientX - startX, ev.clientY - startY) : item,
                                ),
                            );
                        };
                        const up = () => {
                            window.removeEventListener('pointermove', move);
                            window.removeEventListener('pointerup', up);
                        };
                        window.addEventListener('pointermove', move);
                        window.addEventListener('pointerup', up);
                        return;
                    }
                    onCellPointerDown?.(index, event);
                }}
                draggable={flags.reorder}
                onDragStart={(event) => {
                    if (!flags.reorder) return;
                    event.dataTransfer.setData('text/plain', String(index));
                    event.dataTransfer.effectAllowed = 'move';
                    setDraggedIndex(index);
                }}
                onDragEnd={() => setDraggedIndex(null)}
                onDragOver={(event) => {
                    if (!flags.reorder) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(event) => {
                    if (!flags.reorder) return;
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData('text/plain'));
                    if (Number.isNaN(from) || from === index) return;
                    onReorder?.(from, index);
                    onChange({ ...puzzle, pieces: swapPuzzleItems(live.pieces, from, index) });
                    setDraggedIndex(null);
                }}
            >
                <img
                    src={url}
                    alt=""
                    className="pointer-events-none h-full w-full select-none"
                    style={{
                        objectFit: piece.fit,
                        objectPosition: piece.fit === 'cover' ? `${100 * piece.offsetX}% ${100 * piece.offsetY}%` : '50% 50%',
                        transform: zoom !== 1 ? `scale(${zoom})` : undefined,
                        transformOrigin: `${100 * piece.offsetX}% ${100 * piece.offsetY}%`,
                    }}
                    draggable={false}
                    onLoad={(event) => {
                        const img = event.currentTarget;
                        const next = {
                            naturalWidth: img.naturalWidth,
                            naturalHeight: img.naturalHeight,
                        };
                        if (!(next.naturalWidth > 0) || !(next.naturalHeight > 0)) return;
                        setImageSizes((prev) => {
                            const prevSize = prev[url];
                            if (
                                prevSize &&
                                prevSize.naturalWidth === next.naturalWidth &&
                                prevSize.naturalHeight === next.naturalHeight
                            ) {
                                return prev;
                            }
                            return { ...prev, [url]: next };
                        });
                    }}
                />
                {overlay?.(index)}
            </div>
        );
    };

    const watermark = live.watermark.enabled && live.watermark.text ? (
        <div className="pointer-events-none absolute inset-0 z-[2] overflow-hidden" style={{ opacity: live.watermark.opacity }}>
            <div
                className="absolute select-none whitespace-nowrap"
                style={{
                    color: live.watermark.color,
                    fontSize: Math.max(8, 0.5 * live.watermark.fontSize),
                    fontWeight: 500,
                    lineHeight: 3,
                    transform: 'rotate(-30deg)',
                    transformOrigin: 'center center',
                    top: '-50%',
                    left: '-50%',
                    width: '200%',
                    height: '200%',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignContent: 'center',
                    justifyContent: 'center',
                    gap: `0 ${Math.max(20, live.watermark.fontSize)}px`,
                }}
            >
                {Array.from({ length: 80 }, (_, i) => (
                    <span key={i}>{live.watermark.text}</span>
                ))}
            </div>
        </div>
    ) : null;

    const dividers =
        flags.dividers && live.layoutMode === 'grid' ? (
            <>
                {gridCols > 1 &&
                    puzzleDividerStops(gridCols, live.gridColRatios).map((stop, index) => (
                        <div
                            key={`col-${index}`}
                            className="absolute z-20 top-0 h-full nodrag nopan nowheel cursor-col-resize"
                            style={{ left: `${100 * stop}%`, width: 6, transform: 'translateX(-50%)' }}
                            onPointerDown={(event) =>
                                startDivider('col', index, event, gridCols, live.gridColRatios, 0.15)
                            }
                        >
                            <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/40" />
                        </div>
                    ))}
                {gridRows > 1 &&
                    puzzleDividerStops(gridRows, live.gridRowRatios).map((stop, index) => (
                        <div
                            key={`row-${index}`}
                            className="absolute z-20 left-0 w-full nodrag nopan nowheel cursor-row-resize"
                            style={{ top: `${100 * stop}%`, height: 6, transform: 'translateY(-50%)' }}
                            onPointerDown={(event) =>
                                startDivider('row', index, event, gridRows, live.gridRowRatios, 0.15)
                            }
                        >
                            <div className="absolute left-0 top-1/2 w-full h-px -translate-y-1/2 bg-white/40" />
                        </div>
                    ))}
            </>
        ) : flags.dividers && isConcat && images.length > 1 ? (
            puzzleDividerStops(images.length, live.concatRatios).map((stop, index) => (
                <div
                    key={`concat-${index}`}
                    className={`absolute z-20 nodrag nopan nowheel ${
                        live.layoutMode === 'vertical' ? 'left-0 w-full cursor-row-resize' : 'top-0 h-full cursor-col-resize'
                    }`}
                    style={
                        live.layoutMode === 'vertical'
                            ? { top: `${100 * stop}%`, height: 6, transform: 'translateY(-50%)' }
                            : { left: `${100 * stop}%`, width: 6, transform: 'translateX(-50%)' }
                    }
                    onPointerDown={(event) =>
                        startDivider('concat', index, event, images.length, live.concatRatios, 0.05)
                    }
                >
                    <div
                        className={
                            live.layoutMode === 'vertical'
                                ? 'absolute left-0 top-1/2 w-full h-px -translate-y-1/2 bg-white/40'
                                : 'absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/40'
                        }
                    />
                </div>
            ))
        ) : null;

    if (isConcat) {
        const isVertical = live.layoutMode === 'vertical';
        const useRatios = Array.isArray(live.concatRatios) && live.concatRatios.length === images.length;
        const concatBody = (
            <div
                ref={stageRef}
                className={`relative nodrag nopan nowheel ${
                    isVertical ? 'flex w-full flex-col' : 'flex h-full flex-row'
                }`}
                style={{
                    backgroundColor: live.style.gap > 0 ? live.style.backgroundColor : undefined,
                    gap: live.style.gap > 0 ? live.style.gap : 0,
                }}
            >
                {images.map((url, index) =>
                    renderCell(
                        url,
                        index,
                        'relative overflow-hidden shrink-0',
                        {
                            ...puzzleConcatCellBox(
                                imageSizes[url] || (index === 0 ? firstSize : null),
                                live.layoutMode === 'vertical' ? 'vertical' : 'horizontal',
                                live.concatRatios?.[index],
                                useRatios,
                            ),
                            ...cellChrome(false),
                        },
                    ),
                )}
                {dividers}
                {watermark}
            </div>
        );
        return (
            <div
                ref={rootRef}
                className={`h-full w-full nodrag nopan nowheel overscroll-contain rh-scroll-minimal ${
                    isVertical ? 'overflow-y-auto overflow-x-hidden' : 'overflow-x-auto overflow-y-hidden'
                } ${className}`}
            >
                {concatBody}
            </div>
        );
    }

    return (
        <div
            ref={rootRef}
            className={`flex h-full w-full items-center justify-center nodrag nopan nowheel ${className}`}
            style={{ containerType: 'size' }}
        >
            <div
                ref={stageRef}
                className="relative"
                style={{
                    backgroundColor: live.style.backgroundColor,
                    ...(fill === 'contain' ? puzzleStageCss(aspect) : { width: '100%', height: '100%' }),
                }}
            >
                {images.slice(0, regions.length).map((url, index) => {
                    const region = regions[index];
                    if (!region) return null;
                    return renderCell(url, index, 'absolute overflow-hidden', {
                        ...puzzleCellCss(region, live.style.gap),
                        ...cellChrome(),
                    });
                })}
                {dividers}
                {watermark}
            </div>
        </div>
    );
}

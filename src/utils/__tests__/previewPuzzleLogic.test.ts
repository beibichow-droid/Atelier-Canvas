import { describe, expect, it } from 'vitest';
import {
    DEFAULT_PREVIEW_PUZZLE,
    PUZZLE_TEMPLATES,
    aspectFromSize,
    buildConcatRegions,
    buildGridRegions,
    computeConcatLayout,
    computePuzzleCanvasSize,
    fallbackPuzzleAspect,
    filterPuzzleTemplates,
    normalizeRatios,
    parseAspectRatio,
    applyPuzzleDividerDrag,
    applyPuzzlePieceWheel,
    puzzleDividerStops,
    puzzleLayoutKey,
    puzzleConcatCellBox,
    puzzleMergeSourceUrls,
    puzzleOutputPlacement,
    puzzlePreviewNodeSize,
    previewPuzzlePersistPatch,
    puzzleCellCss,
    puzzleCellRect,
    puzzleSettingsToDisplayGrid,
    readPreviewPuzzleSettings,
    resolvePuzzleAspect,
    resolvePuzzleWindowAspect,
    resolvePuzzleRegions,
    resolvePuzzleRows,
    syncPuzzlePieces,
} from '../previewPuzzleLogic';

describe('previewPuzzleLogic', () => {
    it('keeps each puzzle slot when original resolution collapses to one url', () => {
        const display = ['blob:a', 'blob:b', 'blob:c'];
        expect(puzzleMergeSourceUrls(display, ['https://cdn.example/same.png', 'https://cdn.example/same.png', 'https://cdn.example/same.png'])).toEqual(display);
        expect(puzzleMergeSourceUrls(display, ['https://cdn.example/a.png', 'https://cdn.example/b.png', ''])).toEqual([
            'https://cdn.example/a.png',
            'https://cdn.example/b.png',
            'blob:c',
        ]);
    });

    it('parses aspect strings and sizes', () => {
        expect(parseAspectRatio('16:9')).toBeCloseTo(16 / 9);
        expect(parseAspectRatio('1/1')).toBe(1);
        expect(parseAspectRatio('auto')).toBeNull();
        expect(aspectFromSize(1920, 1080)).toBeCloseTo(16 / 9);
        expect(aspectFromSize(0, 10)).toBeNull();
    });

    it('builds equal and weighted grid regions that fill 0~1', () => {
        const equal = buildGridRegions(2, 2);
        expect(equal).toEqual([
            { x: 0, y: 0, width: 0.5, height: 0.5 },
            { x: 0.5, y: 0, width: 0.5, height: 0.5 },
            { x: 0, y: 0.5, width: 0.5, height: 0.5 },
            { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
        ]);
        const weighted = buildGridRegions(2, 1, [2, 1], [1]);
        expect(weighted[0].width).toBeCloseTo(2 / 3);
        expect(weighted[1].x).toBeCloseTo(2 / 3);
        expect(normalizeRatios([1, 2], 3)).toEqual([1, 1, 1]);
    });

    it('builds horizontal and vertical concat regions', () => {
        expect(buildConcatRegions(2, 'horizontal')).toEqual([
            { x: 0, y: 0, width: 0.5, height: 1 },
            { x: 0.5, y: 0, width: 0.5, height: 1 },
        ]);
        expect(buildConcatRegions(2, 'vertical')[1]).toEqual({ x: 0, y: 0.5, width: 1, height: 0.5 });
    });

    it('filters templates and keeps piece adjustments by sourceId', () => {
        expect(filterPuzzleTemplates(2).every((t) => t.slots <= 3)).toBe(true);
        expect(filterPuzzleTemplates(2).some((t) => t.id === '2-side-by-side')).toBe(true);
        expect(filterPuzzleTemplates(1)).toEqual([]);
        const next = syncPuzzlePieces(
            [{ sourceId: 'a', fit: 'contain', offsetX: 0.2, offsetY: 0.8, zoom: 1.4 }],
            ['b', 'a'],
        );
        expect(next[0]).toMatchObject({ sourceId: 'b', fit: 'contain', zoom: 1 });
        expect(next[1]).toMatchObject({ sourceId: 'a', fit: 'contain', offsetX: 0.2, zoom: 1.4 });
    });

    it('resolves rows, regions, and display grid from settings', () => {
        expect(resolvePuzzleRows(5, 2, null)).toBe(3);
        expect(resolvePuzzleRows(5, 2, 1)).toBe(3);
        const grid = resolvePuzzleRegions({ ...DEFAULT_PREVIEW_PUZZLE, gridCols: 3, gridRows: null }, 5);
        expect(grid).toHaveLength(6);
        const tpl = resolvePuzzleRegions(
            { ...DEFAULT_PREVIEW_PUZZLE, layoutMode: 'template', selectedTemplateId: '3-L-shape' },
            3,
        );
        expect(tpl).toEqual(PUZZLE_TEMPLATES.find((t) => t.id === '3-L-shape')?.regions);
        expect(puzzleSettingsToDisplayGrid({ ...DEFAULT_PREVIEW_PUZZLE, layoutMode: 'horizontal' }, 4)).toEqual({
            rows: 1,
            cols: 4,
        });
        expect(puzzleSettingsToDisplayGrid({ ...DEFAULT_PREVIEW_PUZZLE, layoutMode: 'template' }, 4)).toBeNull();
    });

    it('reads storyboard grid as a fallback and writes persist patch', () => {
        expect(readPreviewPuzzleSettings({ previewGridRows: 3, previewGridCols: 3 })).toMatchObject({
            layoutMode: 'grid',
            gridCols: 3,
            gridRows: 3,
        });
        expect(readPreviewPuzzleSettings({ previewPuzzle: { layoutMode: 'vertical', gridCols: 2 } })).toMatchObject({
            layoutMode: 'vertical',
        });
        expect(previewPuzzlePersistPatch({ ...DEFAULT_PREVIEW_PUZZLE, layoutMode: 'vertical' })).toEqual({
            previewPuzzle: { ...DEFAULT_PREVIEW_PUZZLE, layoutMode: 'vertical' },
        });
    });

    it('moves adjacent divider ratios and zooms a piece around the cursor', () => {
        expect(puzzleDividerStops(2)).toEqual([0.5]);
        expect(applyPuzzleDividerDrag([1, 1], 0, 50, 100)[0]).toBeGreaterThan(1);
        const zoomed = applyPuzzlePieceWheel(
            { sourceId: 'a', fit: 'cover', offsetX: 0.5, offsetY: 0.5, zoom: 1 },
            -10,
            0.2,
            0.8,
        );
        expect(zoomed.zoom).toBe(1.1);
        expect(zoomed.offsetX).toBe(0.2);
        expect(puzzleOutputPlacement({ x: 10, y: 20, width: 100, height: 400 }, 200)).toEqual({ x: 190, y: 120 });
        expect(puzzleLayoutKey({ ...DEFAULT_PREVIEW_PUZZLE, gridAspectRatio: '9:16' })).toContain('9:16');
        expect(puzzlePreviewNodeSize(16 / 9, { width: 250, height: 250 })).toEqual({ width: 498, height: 280 });
        expect(puzzleConcatCellBox({ naturalWidth: 200, naturalHeight: 100 }, 'horizontal')).toMatchObject({
            height: '100%',
            aspectRatio: '200 / 100',
            flex: '0 0 auto',
        });
        expect(puzzlePreviewNodeSize(9 / 16, { width: 400, height: 225 }).height).toBeGreaterThan(350);
    });

    it('derives aspect and insets cells by gap/2 like the CSS preview', () => {
        expect(resolvePuzzleAspect({ ...DEFAULT_PREVIEW_PUZZLE, gridAspectRatio: '1:1' })).toBe(1);
        expect(fallbackPuzzleAspect({ ...DEFAULT_PREVIEW_PUZZLE, gridCols: 2, gridRows: 1 }, 2)).toBe(2);
        expect(resolvePuzzleWindowAspect({ ...DEFAULT_PREVIEW_PUZZLE, gridAspectRatio: 'auto' }, 2)).toBe(2);
        expect(resolvePuzzleWindowAspect({ ...DEFAULT_PREVIEW_PUZZLE, gridAspectRatio: '9:16' }, 2)).toBeCloseTo(9 / 16);
        expect(puzzleCellRect({ x: 0, y: 0, width: 0.5, height: 1 }, 100, 80, 10)).toEqual({
            x: 5,
            y: 5,
            width: 40,
            height: 70,
        });
        expect(puzzleCellCss({ x: 0.5, y: 0, width: 0.5, height: 1 }, 8)).toEqual({
            left: 'calc(50% + 4px)',
            top: 'calc(0% + 4px)',
            width: 'calc(50% - 8px)',
            height: 'calc(100% - 8px)',
        });
    });

    it('caps export canvas and keeps concat equal-height', () => {
        expect(computePuzzleCanvasSize([{ naturalWidth: 2000, naturalHeight: 1000 }], 2, 1000)).toEqual({
            width: 1000,
            height: 500,
        });
        const concat = computeConcatLayout(
            [
                { naturalWidth: 200, naturalHeight: 100 },
                { naturalWidth: 100, naturalHeight: 100 },
            ],
            'horizontal',
            0,
        );
        expect(concat.height).toBe(100);
        expect(concat.width).toBe(300);
        expect(concat.cells[1].x).toBe(200);
    });
});

import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { createFlowStep, dropTwinFrames, flowDrawInstruction, flowProblem, flowPromptLines, parseFlowDraft, sampleCellCenters, separateIslands, slantDiamond, splitOverlap, stackBoard, tightenBands, type FlowPixels } from './assetFlow';

const paint = (width: number, height: number, pixel: (x: number, y: number) => number[]): FlowPixels => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    return { data, width, height };
};
const at = (image: FlowPixels, x: number, y: number) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
const opaque = (image: FlowPixels) => {
    let count = 0;
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i] > 8) count += 1;
    return count;
};

describe('asset flow local steps', () => {
    it('reads a whole prompt, or one picture per non-empty line', () => {
        expect(flowPromptLines('  骑士站立 \n\n 同一骑士迈步 ', false)).toEqual(['骑士站立 \n\n 同一骑士迈步']);
        expect(flowPromptLines('  骑士站立 \n\n 同一骑士迈步 ', true)).toEqual(['骑士站立', '同一骑士迈步']);
        expect(flowDrawInstruction('石板', false)).toContain('Notes:\n石板');
        expect(flowDrawInstruction('石板', true)).toContain('only visual reference');
    });

    it('turns the front square into a 2:1 diamond and keeps the top-left source on the top edge', () => {
        const source = paint(4, 4, (x, y) => [x * 40, y * 40, 20, 255]);
        const diamond = slantDiamond(source);
        expect([diamond.width, diamond.height]).toEqual([7, 4]);
        expect(at(diamond, 0, 0)[3]).toBe(0);
        expect(at(diamond, 3, 0)).toEqual([0, 0, 20, 255]);
        expect(opaque(diamond)).toBeGreaterThan(0);
    });

    it('splits opaque islands by edge contact and drops specks', () => {
        const source = paint(6, 4, (x, y) => (x < 2 && y < 2) || (x > 3 && y > 1) ? [20, 30, 40, 255] : [0, 0, 0, 0]);
        source.data[(1 * 6 + 3) * 4 + 3] = 255;
        const pieces = separateIslands(source, 4);
        expect(pieces.map(piece => [piece.width, piece.height])).toEqual([[2, 2], [2, 2]]);
        const diagonal = paint(2, 2, (x, y) => x === y ? [1, 2, 3, 255] : [0, 0, 0, 0]);
        expect(separateIslands(diagonal, 1)).toHaveLength(2);
    });

    it('packs horizontal bands around fully transparent columns', () => {
        const source = paint(8, 2, x => x < 3 || x > 4 ? [9, 8, 7, 255] : [0, 0, 0, 0]);
        const packed = tightenBands(source, 1, 2);
        expect([packed.width, packed.height]).toEqual([1 * 2 + 3 + 3 + 2, 2]);
        expect(at(packed, 1, 0)).toEqual([9, 8, 7, 255]);
        expect(at(packed, 4, 0)[3]).toBe(0);
    });

    it('centers every picture on one shared canvas and lets a later opaque pixel cover an earlier one', () => {
        const wide = paint(4, 2, () => [10, 0, 0, 255]);
        const chip = paint(2, 2, () => [0, 0, 30, 255]);
        const board = stackBoard([wide, chip]);
        expect([board.width, board.height]).toEqual([4, 2]);
        expect(at(board, 1, 0)).toEqual([0, 0, 30, 255]);
        expect(at(board, 0, 0)).toEqual([10, 0, 0, 255]);
    });

    it('keeps the center of each cell and overlaps neighboring tiles', () => {
        const source = paint(8, 4, (x, y) => [x, y, 1, 255]);
        const sampled = sampleCellCenters(source, 2, 1, 2, 4);
        expect([sampled.width, sampled.height]).toEqual([4, 4]);
        expect(at(sampled, 0, 0)).toEqual([1, 0, 1, 255]);
        const tiles = splitOverlap(source, 2, 1, 1);
        expect(tiles.map(tile => tile.width)).toEqual([5, 5]);
        expect(at(tiles[1], 0, 0)).toEqual([3, 0, 1, 255]);
    });

    it('drops blank and identical frames, and can also drop a recolored silhouette', () => {
        const red = paint(4, 4, (x, y) => x > 0 && y > 0 ? [200, 0, 0, 255] : [0, 0, 0, 0]);
        const blue = paint(4, 4, (x, y) => x > 0 && y > 0 ? [0, 0, 200, 255] : [0, 0, 0, 0]);
        const blank = paint(4, 4, () => [0, 0, 0, 0]);
        expect(dropTwinFrames([red, paint(4, 4, (x, y) => x > 0 && y > 0 ? [200, 0, 0, 255] : [0, 0, 0, 0]), blank, blue], false, 8)).toHaveLength(2);
        expect(dropTwinFrames([red, blue], true, 8)).toHaveLength(1);
    });

    it('asks for a picture or a leading text-only draw step, and survives history restore', () => {
        expect(flowProblem(parseFlowDraft(null))).toBe('请先添加一个步骤。');
        const draw = createFlowStep('draw', 'draw-1');
        draw.useUpstream = false;
        expect(flowProblem({ steps: [draw], activeId: draw.id })).toContain('提示词');
        draw.prompt = '石板地砖';
        expect(flowProblem({ steps: [draw], activeId: draw.id })).toBe('');
        const draft = parseFlowDraft(JSON.stringify({ steps: [draw], activeId: 'missing' }));
        const item: HistoryItem = { id: 'flow-1', type: 'image', status: 'completed', url: '', _assetId: 'flow-png', thumbnailUrl: 'asset://localhost/thumbnails/flow.webp', modelName: '本地', time: '', studioTool: 'asset-flow', assetFlow: { draft, batchId: 'batch', index: 0, count: 1, note: '石板地砖' } };
        const cold = packHistoryForClosedPanelMemory([item])[0];
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'flow-png', payload: { studioTool: 'asset-flow', assetFlow: JSON.parse(JSON.stringify(item.assetFlow)) } });
        expect(planHistoryPersistence([item], [{ ...item, assetFlow: { ...item.assetFlow!, count: 2 } }]).changed).toBe(true);
    });
});

import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { buildPreviewPuzzleOutputNode, puzzleOutputNodeSize } from './upsertPreviewPuzzleOutput';

function preview(partial: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'preview',
        type: 'preview',
        x: 10,
        y: 20,
        width: 100,
        height: 400,
        ...partial,
    } as CanvasNode;
}

describe('buildPreviewPuzzleOutputNode', () => {
    it('creates an unconnected input-image to the right', () => {
        const node = buildPreviewPuzzleOutputNode({
            preview: preview(),
            content: 'blob:collage',
            generateId: () => 'out-1',
            outputWidth: 1600,
            outputHeight: 900,
        });
        expect(node).toMatchObject({
            id: 'out-1',
            type: 'input-image',
            nodeName: '拼图 合并图',
            content: 'blob:collage',
            x: 190,
        });
        expect(node?.width).toBe(420);
        expect(puzzleOutputNodeSize(16, 9)).toEqual({ width: 420, height: 236 });
    });

    it('returns null without content', () => {
        expect(
            buildPreviewPuzzleOutputNode({
                preview: preview(),
                content: '',
                generateId: () => 'out-1',
            }),
        ).toBeNull();
    });
});

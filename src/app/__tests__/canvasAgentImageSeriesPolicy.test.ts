import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { resolveCanvasAgentNode } from '../canvasAgent/canvasAgentActionRuntime';
import { prepareCanvasAgentImageSeries } from '../canvasAgent/canvasAgentImageSeriesPolicy';
import { ELEMENT_X_GAP, ELEMENT_Y_GAP } from '../../utils/canvasAgentTaskShape';

function sourceNode(overrides: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'source-id',
        type: 'input-image',
        nodeName: '角色参考',
        x: 100,
        y: 100,
        width: 250,
        height: 250,
        ...overrides,
    };
}

function createRuntime(nodes: CanvasNode[]) {
    let sequence = 0;
    return {
        nodes,
        generateId: () => `generated-${++sequence}`,
        resolveNode: (value: string) => resolveCanvasAgentNode(value, nodes),
        getViewportCenter: () => ({ x: 500, y: 400 }),
    };
}

describe('canvas agent image series policy', () => {
    it('normalizes aliases and lays out a world-space grid beside a named source', () => {
        const nodes = [sourceNode()];
        const plan = prepareCanvasAgentImageSeries(
            {
                referenceId: '角色参考',
                variants: [
                    { id: 'variant-a', prompt: 'front', nodeName: '正面' },
                    { text: 'side' },
                    'back',
                    { prompt: '   ' },
                    null,
                ],
                columns: 2,
            },
            createRuntime(nodes),
        );

        expect(plan?.referenceNodeId).toBe('角色参考');
        expect(plan?.sourceNode?.id).toBe('source-id');
        expect(plan?.items.map((item) => item.prompt)).toEqual(['front', 'side', 'back']);
        expect(plan?.items.map((item) => item.id)).toEqual([
            'variant-a',
            'generated-1',
            'generated-2',
        ]);
        expect(plan?.items.map(({ x, y }) => ({ x, y }))).toEqual([
            // 220px cards beside the 250px source, centred on it, with the standard gaps.
            { x: 100 + 250 + ELEMENT_X_GAP, y: 100 + (250 - (2 * 220 + ELEMENT_Y_GAP)) / 2 },
            { x: 100 + 250 + ELEMENT_X_GAP + 220 + ELEMENT_X_GAP, y: 100 + (250 - (2 * 220 + ELEMENT_Y_GAP)) / 2 },
            { x: 100 + 250 + ELEMENT_X_GAP, y: 100 + (250 - (2 * 220 + ELEMENT_Y_GAP)) / 2 + 220 + ELEMENT_Y_GAP },
        ]);
        expect(plan?.items[0].nodeName).toBe('正面');
        expect(plan?.items[1].nodeName).toBe('变体 2');
    });

    it('reserves unique ids against both the canvas and earlier series items', () => {
        const nodes = [sourceNode(), sourceNode({ id: 'taken', nodeName: 'taken' })];
        const plan = prepareCanvasAgentImageSeries(
            {
                from: 'source-id',
                prompts: [
                    { id: 'taken', prompt: 'one' },
                    { id: 'same', prompt: 'two' },
                    { id: 'same', prompt: 'three' },
                ],
            },
            createRuntime(nodes),
        );

        expect(plan?.items.map((item) => item.id)).toEqual([
            'generated-1',
            'same',
            'generated-2',
        ]);
        expect(new Set(plan?.items.map((item) => item.id)).size).toBe(3);
    });

    it('clamps output-pixel dimensions and rejects non-finite geometry', () => {
        const plan = prepareCanvasAgentImageSeries(
            {
                referenceNodeId: 'missing-source',
                prompts: [{ prompt: 'wide' }, { prompt: 'wide 2' }],
                width: 1920,
                height: 1080,
                x: Number.NaN,
                y: Number.POSITIVE_INFINITY,
                columns: Number.POSITIVE_INFINITY,
                gapX: -50,
                gapY: Number.NaN,
            },
            createRuntime([]),
        );

        expect(plan?.columns).toBe(2);
        expect(plan?.items[0]).toMatchObject({ x: 500, width: 360, height: 203 });
        expect(plan?.items[1].x).toBe(860);
        for (const item of plan?.items || []) {
            expect(Number.isFinite(item.x)).toBe(true);
            expect(Number.isFinite(item.y)).toBe(true);
        }
    });

    it('returns no plan when the source key or all prompts are empty', () => {
        expect(
            prepareCanvasAgentImageSeries({ prompts: ['one'] }, createRuntime([])),
        ).toBeNull();
        expect(
            prepareCanvasAgentImageSeries(
                { referenceNodeId: 'source', items: ['', { text: ' ' }] },
                createRuntime([]),
            ),
        ).toBeNull();
    });
});

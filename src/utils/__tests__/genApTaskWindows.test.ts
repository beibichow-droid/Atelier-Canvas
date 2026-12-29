import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    AP_TASK_WINDOW_GAP,
    buildApTaskWindowFanout,
    computeApTaskWindowOrigin,
    resolveApTaskWindowCols,
    resolveApTaskWindowCount,
} from '../genApTaskWindows';

const source = {
    id: 'src',
    type: 'gen-image',
    x: 100,
    y: 40,
    width: 200,
    height: 160,
    nodeName: '绘画',
    prompt: 'a cat',
    settings: { model: 'gemini-t3', batchSize: 4, batchCount: 4, generationVersions: [{ id: 'old' }] },
} as unknown as CanvasNode;

describe('genApTaskWindows', () => {
    it('only treats 2/4/9 as AP window counts', () => {
        expect(resolveApTaskWindowCount(1)).toBe(1);
        expect(resolveApTaskWindowCount(3)).toBe(1);
        expect(resolveApTaskWindowCount(2)).toBe(2);
        expect(resolveApTaskWindowCount(4)).toBe(4);
        expect(resolveApTaskWindowCount(9)).toBe(9);
    });

    it('uses figure-2 reading order: 2 across, 4 as 2x2, 9 as 3x3', () => {
        expect(resolveApTaskWindowCols(2)).toBe(2);
        expect(resolveApTaskWindowCols(4)).toBe(2);
        expect(resolveApTaskWindowCols(9)).toBe(3);
        expect(computeApTaskWindowOrigin(source, 0, 2)).toEqual({ x: 100, y: 40 });
        expect(computeApTaskWindowOrigin(source, 1, 2)).toEqual({
            x: 100 + 200 + AP_TASK_WINDOW_GAP,
            y: 40,
        });
        expect(computeApTaskWindowOrigin(source, 3, 4)).toEqual({
            x: 100 + 200 + AP_TASK_WINDOW_GAP,
            y: 40 + 160 + AP_TASK_WINDOW_GAP,
        });
    });

    it('clones extra windows with inbound edges and single-image settings', () => {
        let n = 0;
        const inbound: Connection[] = [
            { id: 'in', from: 'ref', to: 'src', inputType: 'default' },
            { id: 'out', from: 'src', to: 'preview' },
        ];
        const plan = buildApTaskWindowFanout({
            source,
            windowCount: 4,
            nodes: [source],
            connections: inbound,
            generateId: () => `id-${++n}`,
            prompt: 'live prompt',
            referenceImages: ['https://cdn.example/cat.png'],
        });
        expect(plan.clones).toHaveLength(3);
        expect(plan.clones.every((c) => c.settings?.batchSize === 1)).toBe(true);
        expect(plan.clones.every((c) => (c.settings as { referenceImages?: string[] })?.referenceImages?.[0] === 'https://cdn.example/cat.png')).toBe(true);
        expect(plan.clones.every((c) => c.settings?.generationVersions == null)).toBe(true);
        expect(plan.clones.map((c) => c.prompt)).toEqual(['live prompt', 'live prompt', 'live prompt']);
        expect(plan.connections).toHaveLength(3);
        expect(plan.connections.every((c) => c.from === 'ref' && c.inputType === 'default')).toBe(true);
        expect(plan.connections.map((c) => c.to).sort()).toEqual(
            plan.clones.map((c) => c.id).sort(),
        );
    });
});

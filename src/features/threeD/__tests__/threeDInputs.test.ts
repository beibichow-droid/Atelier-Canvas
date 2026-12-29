import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../../types';
import { collectThreeDInputImages, collectThreeDInputTexts } from '../threeDInputs';

const node = (partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode =>
    ({
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        ...partial,
    }) as CanvasNode;

describe('threeDInputs', () => {
    it('collects image and text inputs for a 3D node', () => {
        const nodes = [
            node({ id: 'img', type: 'input-image', content: 'https://cdn.example/a.png' }),
            node({ id: 'txt', type: 'text-node', prompt: 'a ceramic cup' }),
            node({ id: 'd3', type: 'gen-3d' }),
        ];
        const connections: Connection[] = [
            { id: 'c1', from: 'img', to: 'd3' },
            { id: 'c2', from: 'txt', to: 'd3' },
        ];
        expect(collectThreeDInputImages('d3', connections, nodes)).toEqual(['https://cdn.example/a.png']);
        expect(collectThreeDInputTexts('d3', connections, nodes)).toEqual(['a ceramic cup']);
    });
});

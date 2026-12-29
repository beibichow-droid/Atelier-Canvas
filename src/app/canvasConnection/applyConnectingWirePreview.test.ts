import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { applyConnectingWirePreview } from './applyConnectingWirePreview';

function node(id: string, x = 10, y = 20, width = 100, height = 40): CanvasNode {
    return { id, type: 'input-image', x, y, width, height, content: '', settings: {} };
}

describe('connecting wire preview write', () => {
    it('writes the output anchor for a forward drag', () => {
        const write = vi.fn();
        const line = {} as SVGGElement;
        const from = node('a');
        expect(
            applyConnectingWirePreview({
                sourceId: 'a',
                worldX: 400,
                worldY: 80,
                getNode: (id) => (id === 'a' ? from : undefined),
                groups: [],
                nodes: [from],
                connectingLine: line,
                connectingLineReverse: null,
                updateConnectingLineDOM: write,
            }),
        ).toBe(true);
        expect(write).toHaveBeenCalledWith(line, 110, 40, 400, 80);
    });

    it('writes the input anchor for a reverse drag', () => {
        const write = vi.fn();
        const reverse = {} as SVGGElement;
        const to = node('b', 200, 10, 80, 50);
        expect(
            applyConnectingWirePreview({
                targetId: 'b',
                worldX: 5,
                worldY: 9,
                getNode: (id) => (id === 'b' ? to : undefined),
                groups: [],
                nodes: [to],
                connectingLine: null,
                connectingLineReverse: reverse,
                updateConnectingLineDOM: write,
            }),
        ).toBe(true);
        expect(write).toHaveBeenCalledWith(reverse, 200, 35, 5, 9);
    });

    it('records last client pos for multi-source even when line elements are missing', () => {
        expect(
            applyConnectingWirePreview({
                multiSourceIds: ['a', 'b'],
                worldX: 9,
                worldY: 8,
                getNode: () => undefined,
                groups: [],
                nodes: [],
                connectingLine: null,
                connectingLineReverse: null,
                updateConnectingLineDOM: vi.fn(),
            }),
        ).toBe(true);
    });

    it('does not record a client pos when the source node is missing', () => {
        expect(
            applyConnectingWirePreview({
                sourceId: 'missing',
                worldX: 1,
                worldY: 1,
                getNode: () => undefined,
                groups: [],
                nodes: [],
                connectingLine: {} as SVGGElement,
                connectingLineReverse: null,
                updateConnectingLineDOM: vi.fn(),
            }),
        ).toBe(false);
    });
});

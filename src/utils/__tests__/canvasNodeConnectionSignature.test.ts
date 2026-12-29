import { describe, expect, it } from 'vitest';
import type { Connection } from '../../types';
import {
    buildCanvasNodeConnectionSignatures,
    EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE,
} from '../canvasNodeConnectionSignature';

const edge = (overrides: Partial<Connection> = {}): Connection => ({
    id: 'edge-1',
    from: 'node-a',
    to: 'node-b',
    inputType: 'default',
    ...overrides,
});

describe('buildCanvasNodeConnectionSignatures', () => {
    it('keeps unrelated node signatures stable when another edge changes', () => {
        const previous = buildCanvasNodeConnectionSignatures([
            edge(),
            edge({ id: 'edge-2', from: 'node-c', to: 'node-d' }),
        ]);
        const next = buildCanvasNodeConnectionSignatures([
            edge(),
            edge({ id: 'edge-3', from: 'node-c', to: 'node-e' }),
        ]);

        expect(next.get('node-a')).toBe(previous.get('node-a'));
        expect(next.get('node-b')).toBe(previous.get('node-b'));
        expect(next.get('node-c')).not.toBe(previous.get('node-c'));
        expect(next.get('node-d') ?? EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE).toBe(
            EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE,
        );
        expect(next.get('node-e')).toBeTruthy();
    });

    it('invalidates both endpoints when connection metadata changes', () => {
        const previous = buildCanvasNodeConnectionSignatures([edge()]);
        const next = buildCanvasNodeConnectionSignatures([
            edge({ inputType: 'oref', referenceRole: 'style' }),
        ]);

        expect(next.get('node-a')).not.toBe(previous.get('node-a'));
        expect(next.get('node-b')).not.toBe(previous.get('node-b'));
    });

    it('preserves incident edge order for ordered node inputs', () => {
        const first = edge({ id: 'edge-1', from: 'source-1', to: 'target' });
        const second = edge({ id: 'edge-2', from: 'source-2', to: 'target' });
        const previous = buildCanvasNodeConnectionSignatures([first, second]);
        const next = buildCanvasNodeConnectionSignatures([second, first]);

        expect(next.get('target')).not.toBe(previous.get('target'));
    });
});


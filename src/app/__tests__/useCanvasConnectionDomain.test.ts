import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    resolveConnectionDialInputType,
    resolveConnectionDialNodePosition,
} from '../canvasConnection/useCanvasConnectionDial';
import { normalizeConnectionNodeIds } from '../canvasConnection/useCanvasConnectionStartActions';

describe('canvas connection domain', () => {
    it('normalizes batch ids without changing their first-seen order', () => {
        expect(normalizeConnectionNodeIds(['a', '', 'b', 'a', 'c', 'b'])).toEqual([
            'a',
            'b',
            'c',
        ]);
    });

    it('places quick-created nodes on the requested side of the anchor', () => {
        const anchor = {
            id: 'anchor',
            x: 400,
            y: 250,
            width: 300,
        } as CanvasNode;
        expect(resolveConnectionDialNodePosition(anchor, 'input', { w: 200, h: 100 }))
            .toEqual({ x: 120, y: 250 });
        expect(resolveConnectionDialNodePosition(anchor, 'output', { w: 200, h: 100 }))
            .toEqual({ x: 780, y: 250 });
    });

    it('routes text-like upstream nodes into the custom-agent user input', () => {
        expect(resolveConnectionDialInputType('text-node', 'custom-agent'))
            .toBe('agent_user_input');
        expect(resolveConnectionDialInputType('gen-image', 'custom-agent')).toBeUndefined();
        expect(resolveConnectionDialInputType('text-node', 'gen-image')).toBeUndefined();
    });
});

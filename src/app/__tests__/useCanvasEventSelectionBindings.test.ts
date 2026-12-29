import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { isPointInsideCanvasSelection } from '../useCanvasEventSelectionBindings';

const nodes = [
    { id: 'left', x: 100, y: 100, width: 100, height: 100 },
    { id: 'right', x: 300, y: 100, width: 100, height: 100 },
] as CanvasNode[];

describe('isPointInsideCanvasSelection', () => {
    it('uses the shared selection bounds for multi-node hit testing', () => {
        const selected = new Set(['left', 'right']);
        expect(isPointInsideCanvasSelection(selected, nodes, 250, 150)).toBe(true);
        expect(isPointInsideCanvasSelection(selected, nodes, 800, 150)).toBe(false);
    });

    it('does not expose a group drag surface for a single selected node', () => {
        expect(
            isPointInsideCanvasSelection(new Set(['left']), nodes, 150, 150),
        ).toBe(false);
    });
});

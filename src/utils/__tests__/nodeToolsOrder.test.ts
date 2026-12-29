import { describe, expect, it } from 'vitest';
import {
    DEFAULT_NODE_TOOLS_ORDER,
    applyNodeToolsOrder,
    normalizeNodeToolsOrder,
} from '../nodeToolsOrder';

describe('nodeToolsOrder', () => {
    it('keeps known keys, drops unknown, and appends missing defaults', () => {
        expect(normalizeNodeToolsOrder(['eraser', 'nope', 'canvas', 'eraser'])).toEqual([
            'eraser',
            'canvas',
            ...DEFAULT_NODE_TOOLS_ORDER.filter((key) => key !== 'eraser' && key !== 'canvas'),
        ]);
    });

    it('applies saved order to visible tools and leaves unknown extras at the end', () => {
        const items = [
            { key: 'highlight' },
            { key: 'canvas' },
            { key: 'custom-extra' },
            { key: 'eraser', show: false },
        ];
        expect(applyNodeToolsOrder(items, ['eraser', 'canvas', 'highlight']).map((item) => item.key)).toEqual([
            'canvas',
            'highlight',
            'custom-extra',
        ]);
    });
});

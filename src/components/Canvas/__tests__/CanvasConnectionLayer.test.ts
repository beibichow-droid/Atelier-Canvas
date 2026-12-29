import { describe, expect, it } from 'vitest';
import {
    dedupeConnectionPreviewNodeIds,
    getConnectionPreviewAnchor,
} from '../CanvasConnectionLayer';

describe('CanvasConnectionLayer helpers', () => {
    it('keeps output and input previews attached to the existing node port geometry', () => {
        const node = { x: 120, y: 80, width: 300, height: 160 };

        expect(getConnectionPreviewAnchor(node, 'output')).toEqual({ x: 420, y: 160 });
        expect(getConnectionPreviewAnchor(node, 'input')).toEqual({ x: 120, y: 160 });
    });

    it('deduplicates batch preview nodes without changing their first-seen order', () => {
        expect(dedupeConnectionPreviewNodeIds(['a', 'b', 'a', 'c', 'b'])).toEqual([
            'a',
            'b',
            'c',
        ]);
    });
});

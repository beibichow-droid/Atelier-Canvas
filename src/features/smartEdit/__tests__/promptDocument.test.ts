import { describe, expect, it } from 'vitest';
import {
    emptyPromptSegments,
    insertMarkerSegment,
    promptHasContent,
    removeMarkerSegment,
    syncPromptSegmentsWithMarkers,
} from '../promptDocument';
import type { SmartEditMarker } from '../types';

const pin = (id: string, index: number): SmartEditMarker => ({
    id,
    type: 'marker',
    mode: 'point',
    markerIndex: index,
    x: 10,
    y: 10,
    width: 0,
    height: 0,
});

describe('smart edit prompt document', () => {
    it('inserts a marker token into the prompt', () => {
        const next = insertMarkerSegment([{ type: 'text', text: '把' }], 'm1');
        expect(next).toEqual([
            { type: 'text', text: '把' },
            { type: 'marker', markerId: 'm1' },
            { type: 'text', text: '' },
        ]);
        expect(promptHasContent(next)).toBe(true);
        expect(promptHasContent(emptyPromptSegments())).toBe(false);
    });

    it('keeps prompt tokens in sync with canvas markers', () => {
        const withTwo = syncPromptSegmentsWithMarkers(emptyPromptSegments(), [pin('a', 1), pin('b', 2)]);
        expect(withTwo.filter((item) => item.type === 'marker').map((item) => item.markerId)).toEqual(['a', 'b']);
        const afterRemove = removeMarkerSegment(withTwo, 'a');
        expect(afterRemove.some((item) => item.type === 'marker' && item.markerId === 'a')).toBe(false);
    });
});

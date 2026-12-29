import { describe, expect, it } from 'vitest';
import { buildGraphFocusNodeIds } from '../graphFocusNodes';

describe('buildGraphFocusNodeIds', () => {
    it('still expands 1-hop when called (App no longer uses it for single select)', () => {
        const seeds = new Set(['a']);
        const focus = buildGraphFocusNodeIds(seeds, [
            { id: 'c1', from: 'a', to: 'b' },
            { id: 'c2', from: 'x', to: 'y' },
        ] as never[]);
        expect(focus.has('a')).toBe(true);
        expect(focus.has('b')).toBe(true);
        expect(focus.has('x')).toBe(false);
    });
});

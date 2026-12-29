import { describe, expect, it } from 'vitest';
import type { Connection } from '../../types';
import { collectMissingConnectionSourceIds } from '../useCanvasConnectionDropController';

describe('collectMissingConnectionSourceIds', () => {
    const connections: Connection[] = [
        { id: 'c-1', from: 'source-a', to: 'target', inputType: 'default' },
        { id: 'c-2', from: 'source-b', to: 'target', inputType: 'oref' },
    ];

    it('keeps only sources that do not already occupy the same target port', () => {
        expect(
            collectMissingConnectionSourceIds(
                connections,
                ['source-a', 'source-b', 'source-c'],
                'target',
            ),
        ).toEqual(['source-b', 'source-c']);
    });

    it('compares non-default input ports independently', () => {
        expect(
            collectMissingConnectionSourceIds(
                connections,
                ['source-a', 'source-b'],
                'target',
                'oref',
            ),
        ).toEqual(['source-a']);
    });
});

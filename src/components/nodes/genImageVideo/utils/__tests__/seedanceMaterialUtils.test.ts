import { describe, expect, it } from 'vitest';
import { mergeSeedanceMaterialsWithConnections } from '../seedanceMaterialUtils';
import type { SeedanceMaterialItem } from '../../types/genImageVideoNodeTypes';

const mat = (
    id: string,
    url = 'https://example.com/a.png',
): SeedanceMaterialItem => ({
    id,
    type: 'image',
    name: '图片1',
    url,
});

describe('mergeSeedanceMaterialsWithConnections', () => {
    it('keeps only one connected material per upstream fromId', () => {
        const existing = [
            mat('seedance-conn-srcA-0'),
            mat('seedance-conn-srcA-1'),
        ];
        const connected = [
            mat('seedance-conn-srcA-0'),
            mat('seedance-conn-srcA-3'),
        ];
        const next = mergeSeedanceMaterialsWithConnections(existing, connected);
        expect(next.map((m) => m.id)).toEqual(['seedance-conn-srcA-0']);
    });

    it('preserves manual uploads alongside a single conn slot', () => {
        const existing = [mat('upload-1', 'blob:1'), mat('seedance-conn-srcA-0')];
        const connected = [mat('seedance-conn-srcA-2')];
        const next = mergeSeedanceMaterialsWithConnections(existing, connected);
        expect(next.map((m) => m.id)).toEqual(['upload-1', 'seedance-conn-srcA-2']);
    });
});

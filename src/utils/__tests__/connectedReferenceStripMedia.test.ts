import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { inferReferenceStripMediaType, buildReferenceStripSlotKey } from '../connectedReferenceStripUtils';

const node = (overrides: Partial<CanvasNode>): CanvasNode =>
    ({ id: 'n1', type: 'gen-image', x: 0, y: 0, width: 320, height: 320, ...overrides } as CanvasNode);

describe('buildReferenceStripSlotKey', () => {
    it('prefers source node identity over URLs so blob→OSS upgrades do not remount', () => {
        expect(
            buildReferenceStripSlotKey({
                idx: 0,
                sourceNodeId: 'node-a',
                assetId: 'asset-1',
            }),
        ).toBe('ref-src-node-a-0');
        expect(
            buildReferenceStripSlotKey({
                idx: 1,
                sourceNodeId: 'node-a',
                assetId: 'asset-1',
            }),
        ).toBe('ref-src-node-a-1');
    });

    it('falls back to asset then index, never embedding a display URL', () => {
        expect(buildReferenceStripSlotKey({ idx: 2, assetId: 'pm_123' })).toBe('ref-aid-pm_123-2');
        expect(buildReferenceStripSlotKey({ idx: 3 })).toBe('ref-idx-3');
        expect(buildReferenceStripSlotKey({ idx: 0, materialId: 'seedance-mat-9' })).toBe(
            'mat-seedance-mat-9',
        );
    });
});

describe('inferReferenceStripMediaType', () => {
    it('keeps a generated image as image when stale video metadata remains', () => {
        expect(
            inferReferenceStripMediaType(
                'blob:image-output',
                undefined,
                node({
                    videoMeta: { duration: 4 },
                    previewType: 'video',
                    settings: { mediaType: 'video' },
                }),
            ),
        ).toBe('image');
    });

    it('recognizes an actual generated video reference', () => {
        expect(
            inferReferenceStripMediaType(
                'blob:video-output',
                undefined,
                node({ type: 'gen-video' }),
            ),
        ).toBe('video');
    });
});

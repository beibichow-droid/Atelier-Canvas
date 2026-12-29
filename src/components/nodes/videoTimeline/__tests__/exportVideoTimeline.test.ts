import { describe, expect, it } from 'vitest';
import { buildNativeExportClips } from '../exportVideoTimeline';

describe('buildNativeExportClips', () => {
    it('keeps the visible timeline order and source trim ranges', () => {
        const result = buildNativeExportClips(
            [
                { id: 'clip-b', sourceId: 'source-b', sourceStart: 2.5, sourceEnd: 5.25 },
                { id: 'clip-a', sourceId: 'source-a', sourceStart: 0.75, sourceEnd: 3 },
            ],
            new Map([
                ['source-a', 'D:/media/a.mp4'],
                ['source-b', 'https://example.com/b.mp4'],
            ]),
        );

        expect(result).toEqual([
            { input: 'https://example.com/b.mp4', sourceStart: 2.5, sourceEnd: 5.25 },
            { input: 'D:/media/a.mp4', sourceStart: 0.75, sourceEnd: 3 },
        ]);
    });

    it('rejects a clip whose source is missing', () => {
        expect(() => buildNativeExportClips(
            [{ id: 'clip-a', sourceId: 'missing', sourceStart: 0, sourceEnd: 1 }],
            new Map(),
        )).toThrow('源视频已丢失');
    });
});

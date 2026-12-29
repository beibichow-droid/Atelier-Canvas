import { describe, expect, it } from 'vitest';
import type { CompactGenResultEntry } from '../../../../utils/compactGenVersions';
import {
    pickExpandCardImageSrc,
    pickExpandCardVideoSrc,
} from '../GenResultExpandCard';

function videoEntry(overrides: Partial<CompactGenResultEntry> = {}): CompactGenResultEntry {
    return {
        id: 'v1',
        createdAt: 1,
        mediaType: 'video',
        content: 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4',
        originalUrl: 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4',
        thumbnailUrl: '',
        generatedImages: [],
        ...overrides,
    };
}

describe('pickExpandCardImageSrc / pickExpandCardVideoSrc', () => {
    it('does not use the mp4 playback URL as an <img> poster', () => {
        const entry = videoEntry({
            thumbnailUrl:
                'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4',
            content: 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4',
        });
        expect(pickExpandCardImageSrc(entry)).toBe('');
        expect(pickExpandCardVideoSrc(entry)).toMatch(/\/videos\/clip\.mp4$/);
    });

    it('prefers a real image poster when both poster and playback exist', () => {
        const poster =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/clip.webp';
        const entry = videoEntry({
            videoPosterUrl: poster,
            thumbnailUrl: poster,
        });
        expect(pickExpandCardImageSrc(entry)).toBe(poster);
        expect(pickExpandCardVideoSrc(entry)).toMatch(/\.mp4$/);
    });
});

import { describe, expect, it } from 'vitest';
import {
    detectAnimatedImageBlob,
    isAnimatedWebpBytes,
    looksLikeGifHint,
    shouldPreserveAnimatedImageDisplay,
} from '../animatedImageDisplay';

function makeWebp(flags: number): Uint8Array {
    const out = new Uint8Array(30);
    out.set([0x52, 0x49, 0x46, 0x46], 0);
    out.set([0x57, 0x45, 0x42, 0x50], 8);
    out.set([0x56, 0x50, 0x38, 0x58], 12);
    out[16] = 10;
    out[20] = flags;
    return out;
}

describe('animatedImageDisplay', () => {
    it('detects gif hints from names and data urls', () => {
        expect(looksLikeGifHint('loop.gif')).toBe(true);
        expect(looksLikeGifHint('data:image/gif;base64,xx')).toBe(true);
        expect(looksLikeGifHint('https://cdn.example/images/a.gif?x=1')).toBe(true);
        expect(looksLikeGifHint('https://cdn.example/thumbnails/a.webp')).toBe(false);
    });

    it('reads the VP8X animation flag', () => {
        expect(isAnimatedWebpBytes(makeWebp(0x02))).toBe(true);
        expect(isAnimatedWebpBytes(makeWebp(0x00))).toBe(false);
    });

    it('treats gif blobs and video_to_gif nodes as animated', async () => {
        const gif = new Blob(['GIF89a'], { type: 'image/gif' });
        await expect(detectAnimatedImageBlob(gif, 'out.gif')).resolves.toBe(true);
        expect(
            shouldPreserveAnimatedImageDisplay({
                nodeName: 'GIF',
                settings: { source: 'video_to_gif' },
            }),
        ).toBe(true);
        expect(
            shouldPreserveAnimatedImageDisplay({
                content: 'https://cdn.example/thumbnails/still.webp',
                settings: { animatedImage: true },
            }),
        ).toBe(true);
        expect(
            shouldPreserveAnimatedImageDisplay({
                content: 'https://cdn.example/thumbnails/still.webp',
                settings: { mediaType: 'image' },
            }),
        ).toBe(false);
    });
});

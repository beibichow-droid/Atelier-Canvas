import { describe, expect, it } from 'vitest';
import { createRemoteSourceMultipartFile, readRemoteSourceMultipartUrl } from '../tauriProxy';

describe('remote source multipart placeholder', () => {
    it('round-trips the OSS URL and survives FormData re-wrapping', async () => {
        const url = 'https://cdn.example.test/canvas-materials/images/a.png';
        const file = createRemoteSourceMultipartFile(url, 'input_0.png', 'image/png');
        const fd = new FormData();
        fd.append('image', file, 'input_0.png');
        const appended = fd.get('image') as File;
        expect(appended.name).toBe('input_0.png');
        expect(appended.type).toBe('image/png');
        expect(await readRemoteSourceMultipartUrl(appended)).toBe(url);
    });

    it('ignores real image bytes', async () => {
        const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' });
        expect(await readRemoteSourceMultipartUrl(png)).toBeUndefined();
        expect(await readRemoteSourceMultipartUrl(new Blob([]))).toBeUndefined();
    });
});

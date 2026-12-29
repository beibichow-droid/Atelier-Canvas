import { describe, expect, it } from 'vitest';

import { parseBase64DataUrlForUpload } from '../mediaHostingOss';

describe('global OSS low-memory upload helpers', () => {
    it('reuses the original base64 body without decoding it', () => {
        const parsed = parseBase64DataUrlForUpload('data:image/png;base64,QUJDRA==');

        expect(parsed).toEqual({
            mimeType: 'image/png',
            bodyBase64: 'QUJDRA==',
        });
    });

    it('normalizes the mime type and rejects non-base64 data URLs', () => {
        expect(parseBase64DataUrlForUpload('data:IMAGE/WebP;base64,AAAA')).toEqual({
            mimeType: 'image/webp',
            bodyBase64: 'AAAA',
        });
        expect(parseBase64DataUrlForUpload('data:image/png,raw-bytes')).toBeNull();
        expect(parseBase64DataUrlForUpload('https://example.com/image.png')).toBeNull();
    });
});

import { describe, expect, it } from 'vitest';
import {
    buildCanvasShareSnapshotUrl,
    CANVAS_SHARE_CODE_PREFIX,
    decodeCanvasShareCode,
    encodeCanvasShareCode,
    generateCanvasShareId,
} from '../canvasShareCode';

describe('canvasShareCode', () => {
    it('encodes and decodes custom https domain cleanly without exposing plaintext domain', () => {
        const shareId = generateCanvasShareId();
        const code = encodeCanvasShareCode({
            scheme: 'https',
            domain: 'https://cdn.my-studio.example.com/',
            shareId,
        });

        expect(code.startsWith(CANVAS_SHARE_CODE_PREFIX)).toBe(true);
        expect(code.toLowerCase()).not.toContain('my-studio');
        expect(code.toLowerCase()).not.toContain('example.com');
        expect(code.length).toBeLessThan(80);

        const decoded = decodeCanvasShareCode(`  ${code.slice(0, 12)}\n${code.slice(12)}  `);
        expect(decoded).toEqual({
            version: 1,
            scheme: 'https',
            domain: 'cdn.my-studio.example.com',
            shareId,
        });
        expect(buildCanvasShareSnapshotUrl(decoded, 12345)).toBe(
            `https://cdn.my-studio.example.com/shared-canvases/${shareId}/snapshot.json?v=12345`,
        );
    });

    it('rejects tampered share codes and bad prefixes', () => {
        const code = encodeCanvasShareCode({
            scheme: 'http',
            domain: 'demo.clouddn.com',
            shareId: 'abcd2345efgh',
        });
        const lastChar = code.slice(-1);
        const tampered = code.slice(0, -1) + (lastChar === 'A' ? 'B' : 'A');

        expect(() => decodeCanvasShareCode(tampered)).toThrow('校验失败');
        expect(() => decodeCanvasShareCode('BAD-1234')).toThrow('ATL1-');
        expect(() => decodeCanvasShareCode('')).toThrow('请输入分享码');
    });
});

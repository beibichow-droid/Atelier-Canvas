import { describe, expect, it } from 'vitest';
import {
    hasCanvasDisplayMojibake,
    sanitizeCanvasDisplayText,
} from '../canvasDisplayText';

describe('canvas display text sanitization', () => {
    it('keeps normal Chinese and file names', () => {
        expect(sanitizeCanvasDisplayText('  角色立绘 01.png  ')).toBe('角色立绘 01.png');
        expect(hasCanvasDisplayMojibake('角色立绘 01.png')).toBe(false);
    });

    it('replaces labels containing Unicode decode corruption', () => {
        expect(sanitizeCanvasDisplayText('��j�_1.png', '图片输入')).toBe('图片输入');
        expect(hasCanvasDisplayMojibake('��j�_1.png')).toBe(true);
    });

    it('removes control characters and normalizes whitespace', () => {
        expect(sanitizeCanvasDisplayText('节点\u0000   名称')).toBe('节点 名称');
    });
});

import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { photoCraftErrorMessage } from './errorMessage';

describe('PhotoCraft error messages across the iframe boundary', () => {
    it('preserves a real Error from another JavaScript realm', () => {
        const error = runInNewContext('new Error("图片解码失败")');
        expect(error instanceof Error).toBe(false);
        expect(photoCraftErrorMessage(error)).toBe('图片解码失败');
    });
    it('preserves desktop IPC string errors and uses a fallback for empty errors', () => {
        expect(photoCraftErrorMessage('本地文件不可用')).toBe('本地文件不可用');
        expect(photoCraftErrorMessage(new Error('保存失败'))).toBe('保存失败');
        expect(photoCraftErrorMessage(null)).toBe('编辑操作失败，请重试');
        expect(photoCraftErrorMessage({ message: '' })).toBe('编辑操作失败，请重试');
    });
});

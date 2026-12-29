import { describe, expect, it } from 'vitest';
import { localCachePersistFailureMessage } from './localCachePersist';

describe('localCachePersistFailureMessage', () => {
    it('keeps the existing generic disk-failure wording', () => {
        expect(localCachePersistFailureMessage(new Error('网络中断'))).toBe(
            '生成成功但本地缓存落盘失败：网络中断',
        );
    });

    it('describes a missing or read-only cache directory as a write failure', () => {
        const message = localCachePersistFailureMessage(
            new Error('本地缓存目录不可用，无法落盘。请在设置中重新选择缓存目录后重试。'),
        );
        expect(message).toContain('本地缓存无法写入');
        expect(message).not.toContain('继续使用远程结果');
    });

    it('describes a full disk as a write failure', () => {
        expect(localCachePersistFailureMessage('insufficient_space')).toContain('本地缓存无法写入');
    });

    it('falls back when the error has no detail', () => {
        expect(localCachePersistFailureMessage('')).toBe(
            '生成成功但本地缓存落盘失败，请重试或切换存储模式',
        );
    });
});

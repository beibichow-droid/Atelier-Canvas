import { describe, expect, it } from 'vitest';
import { getCompactMediaEmptyHint } from './compactMediaEmptyHint';

describe('getCompactMediaEmptyHint', () => {
    it('asks to connect a source when nothing is wired', () => {
        expect(getCompactMediaEmptyHint('image', false)).toBe('请先连接图片源');
        expect(getCompactMediaEmptyHint('video', false)).toBe('请先连接视频源');
    });

    it('asks to configure and generate when a source is already connected', () => {
        expect(getCompactMediaEmptyHint('image', true)).toBe('配置并生成');
        expect(getCompactMediaEmptyHint('video', true)).toBe('配置并生成');
    });
});

import { describe, expect, it } from 'vitest';
import {
    cycleGenerationNodeAnimationMode,
    GENERATION_NODE_ANIMATION_MODE_OPTIONS,
    isGenerationNodeAnimationEnabled,
    parseGenerationNodeAnimationMode,
} from '../generationNodeAnimationMode';
import {
    countAlong,
    resolveBorderBegin,
    resolveSpacing,
    resolveStarDelaySeconds,
    resolveStarFrame,
    STAR_CYCLE_SECONDS,
} from '../qiaodoumayiStarfield';

describe('generation node animation mode', () => {
    it('parses legacy boolean storage and new mode ids', () => {
        expect(parseGenerationNodeAnimationMode(null)).toBe('default');
        expect(parseGenerationNodeAnimationMode(true)).toBe('default');
        expect(parseGenerationNodeAnimationMode('true')).toBe('default');
        expect(parseGenerationNodeAnimationMode('default')).toBe('default');
        expect(parseGenerationNodeAnimationMode(false)).toBe('off');
        expect(parseGenerationNodeAnimationMode('false')).toBe('off');
        expect(parseGenerationNodeAnimationMode('off')).toBe('off');
        expect(parseGenerationNodeAnimationMode('jimeng')).toBe('starfield');
        expect(parseGenerationNodeAnimationMode('starfield')).toBe('starfield');
        expect(parseGenerationNodeAnimationMode('flow')).toBe('flow');
    });

    it('cycles default → off → starfield → default', () => {
        expect(cycleGenerationNodeAnimationMode('default')).toBe('off');
        expect(cycleGenerationNodeAnimationMode('off')).toBe('starfield');
        expect(cycleGenerationNodeAnimationMode('starfield')).toBe('thinking');
        expect(cycleGenerationNodeAnimationMode('thinking')).toBe('blocks');
        expect(cycleGenerationNodeAnimationMode('blocks')).toBe('progress');
        expect(cycleGenerationNodeAnimationMode('progress')).toBe('viewfinder');
        expect(cycleGenerationNodeAnimationMode('viewfinder')).toBe('flow');
        expect(cycleGenerationNodeAnimationMode('flow')).toBe('default');
        expect(isGenerationNodeAnimationEnabled('default')).toBe(true);
        expect(isGenerationNodeAnimationEnabled('starfield')).toBe(true);
        expect(isGenerationNodeAnimationEnabled('off')).toBe(false);
    });

    it('lists menu options as 简约 / 点阵 / 星闪 / 思考 / 积木 / 进度 / 取景', () => {
        expect(GENERATION_NODE_ANIMATION_MODE_OPTIONS.map((option) => option.label)).toEqual([
            '简约',
            '点阵',
            '星闪',
            '思考',
            '积木',
            '进度',
            '取景',
            '流光',
        ]);
    });
});

describe('qiaodoumayi starfield', () => {
    it('keeps the four-arm delay and 2.65s cycle', () => {
        expect(STAR_CYCLE_SECONDS).toBe(2.65);
        expect(resolveStarFrame(0, 1)).toEqual({ alpha: 0, scale: 0.68 });
        const peak = resolveStarFrame(1 + 0.32 * 2.65, 1);
        expect(peak.alpha).toBeGreaterThan(0.47);
        expect(peak.scale).toBeGreaterThan(0.99);
        expect(resolveSpacing(320, 320)).toBe(29);
        expect(countAlong(320, 29)).toBe(Math.ceil((320 - 18.5) / 29));
        expect(resolveStarDelaySeconds(160, 160, 160, 160, Math.hypot(160, 160))).toBe(0);
        expect(resolveBorderBegin(0)).toBe('0s');
        expect(resolveBorderBegin(12.5)).toBe('-12.5s');
        expect(resolveBorderBegin(40)).toBe('-20s');
    });
});

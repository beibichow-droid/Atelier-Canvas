import { describe, expect, it } from 'vitest';
import { getGenerationPollConcurrencyFloor, getGenerationPollDelay, getGenerationPollInterval, nextGenerationPollLane } from './generationPollingPolicy';

describe('生成轮询策略', () => {
    it('保持各类任务的退避边界并限制后台轮询频率', () => {
        expect([29, 30, 60].map((attempt) => getGenerationPollInterval('suno', attempt))).toEqual([
            1_000,
            2_000,
            3_000,
        ]);
        expect([19, 20, 50].map((attempt) => getGenerationPollInterval('fast-image', attempt))).toEqual([
            800,
            1_500,
            3_000,
        ]);
        expect([5, 6, 24].map((attempt) => getGenerationPollInterval('slow-video', attempt))).toEqual([
            5_000,
            8_000,
            12_000,
        ]);
        expect(getGenerationPollInterval('wan30', 0)).toBe(15_000);
        expect([14, 15, 45].map((attempt) => getGenerationPollInterval('media', attempt))).toEqual([
            2_000,
            3_000,
            5_000,
        ]);

        const foregroundDelay = getGenerationPollDelay({
            attempt: 3,
            baseInterval: 1_000,
            isDocumentHidden: false,
            scheduleKey: 'test-task',
        });
        const backgroundDelay = getGenerationPollDelay({
            attempt: 3,
            baseInterval: 10_000,
            isDocumentHidden: true,
            scheduleKey: 'test-task',
        });
        expect(foregroundDelay).toBeGreaterThanOrEqual(850);
        expect(foregroundDelay).toBeLessThanOrEqual(1_150);
        expect(backgroundDelay).toBeLessThanOrEqual(30_000);
        expect(backgroundDelay).toBeGreaterThan(foregroundDelay);
    });

    it('查询超时或连续错误降到慢车道，恢复后回到快车道', () => {
        expect(nextGenerationPollLane({ lane: 'fast', queryTimedOut: true })).toBe('slow');
        expect(nextGenerationPollLane({ lane: 'fast', consecutiveErrors: 2 })).toBe('slow');
        expect(nextGenerationPollLane({ lane: 'fast', consecutiveErrors: 1 })).toBe('fast');
        expect(nextGenerationPollLane({ lane: 'slow', recovered: true })).toBe('fast');
    });

    it('慢车道拉长间隔但不突破后台上限', () => {
        const fast = getGenerationPollDelay({
            attempt: 3,
            baseInterval: 1_000,
            isDocumentHidden: false,
            scheduleKey: 'lane-task',
            lane: 'fast',
        });
        const slow = getGenerationPollDelay({
            attempt: 3,
            baseInterval: 1_000,
            isDocumentHidden: false,
            scheduleKey: 'lane-task',
            lane: 'slow',
        });
        expect(slow).toBeGreaterThan(fast);
        expect(slow).toBeGreaterThanOrEqual(2_550);
        expect(slow).toBeLessThanOrEqual(30_000);
    });

    it('raises the poll floor when many tasks are in flight', () => {
        expect(getGenerationPollConcurrencyFloor(1)).toBe(0);
        expect(getGenerationPollConcurrencyFloor(2)).toBe(2_500);
        expect(getGenerationPollConcurrencyFloor(4)).toBe(5_000);
        expect(getGenerationPollConcurrencyFloor(8)).toBe(7_500);
        expect(getGenerationPollDelay({
            attempt: 0,
            baseInterval: 800,
            isDocumentHidden: false,
            scheduleKey: 'busy-task',
            pendingCount: 4,
        })).toBeGreaterThanOrEqual(5_000);
    });
});

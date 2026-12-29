import { describe, expect, it } from 'vitest';
import { botVideoSampleTimes, validateBotStoryboard } from './studioBotVideo';

describe('Bot video analysis boundaries', () => {
    it('pages the actual duration and provides bounded samples including the final page', () => {
        const first = botVideoSampleTimes(21);
        expect(first.times).toHaveLength(8);
        expect(first.nextStart).toBe(16);
        const last = botVideoSampleTimes(21, first.nextStart);
        expect(last.times.every(time => time >= 16 && time < 21)).toBe(true);
        expect(last.nextStart).toBeUndefined();
        expect(botVideoSampleTimes(5, 0, [0, 2.1, 4.9]).times).toEqual([0, 2.1, 4.9]);
        expect(() => botVideoSampleTimes(5, 5)).toThrow('范围');
        expect(() => botVideoSampleTimes(5, 0, [6])).toThrow('时间点');
    });
    const plan = (times: number[][]) => JSON.stringify({ storyboard: times.map(([startSec, endSec], i) => ({ shotNo: i + 1, shotTime: { startSec, endSec }, content: '原片动作', promptZh: '按原片镜头运动复刻', keyframeAtSec: (startSec + endSec) / 2 })) });
    it('retains canvas storyboard times and refuses gaps, overlap, missing endings and empty prompts', () => {
        expect(validateBotStoryboard(plan([[0, 2], [2, 5]]), 5).storyboard).toHaveLength(2);
        for (const times of [[[0, 2], [3, 5]], [[0, 3], [2, 5]], [[0, 2]], [[1, 5]], [[0, 6]]]) expect(() => validateBotStoryboard(plan(times), 5)).toThrow();
        expect(() => validateBotStoryboard(plan([[0, 5]]).replace('按原片镜头运动复刻', ''), 5)).toThrow('提示词');
    });
    it('can save only a requested opening without counting the next pet as part of it', () => {
        expect(validateBotStoryboard(plan([[0, 1.8], [1.8, 4.5]]), 5.5, 4.5).storyboard).toHaveLength(2);
        for (const end of [0,-1,NaN,Infinity,6]) expect(() => validateBotStoryboard(plan([[0,4.5]]),5.5,end)).toThrow('终点');
        expect(() => validateBotStoryboard(plan([[0,4.4]]),5.5,5)).toThrow('结束');
    });
});

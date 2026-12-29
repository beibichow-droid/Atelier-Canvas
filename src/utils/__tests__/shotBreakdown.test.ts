import { describe, expect, it } from 'vitest';
import {
    anyShotBreakdownDim,
    extractJsonObjectText,
    fmtClockMmSs,
    parseShotBreakdownResult,
    readShotBreakdownDims,
    readShotBreakdownClipWindow,
    resolveShotKeyframeAtSec,
    shotBreakdownResultToMarkdown,
    DEFAULT_SHOT_BREAKDOWN_DIMS,
} from '../shotBreakdown';

describe('shotBreakdown', () => {
    it('defaults dims when none saved or all unchecked', () => {
        expect(readShotBreakdownDims(undefined)).toEqual(DEFAULT_SHOT_BREAKDOWN_DIMS);
        expect(readShotBreakdownDims({ shotBreakdownDims: { storyboard: false, cameraMoves: false, musicRef: false } }))
            .toEqual(DEFAULT_SHOT_BREAKDOWN_DIMS);
        expect(readShotBreakdownDims({ shotBreakdownDims: { storyboard: true, cameraMoves: false, musicRef: false } }))
            .toEqual({ storyboard: true, cameraMoves: false, musicRef: false });
        expect(anyShotBreakdownDim({ storyboard: false, cameraMoves: false, musicRef: false })).toBe(false);
    });

    it('parses fenced JSON and keeps enabled dimensions', () => {
        const text = '```json\n{"storyboard":[{"shotNo":1,"shotTime":{"startSec":0,"endSec":2,"tcStart":"00:00:00.000","tcEnd":"00:00:02.000"},"scene":"室内","content":"人物驻足","shotSize":"中景","camera":"平视","lighting":"侧窗光","artStyle":"胶片","transition":"硬切","promptZh":"暖光室内中景","promptEn":"warm interior"}],"cameraMoves":[{"shotNo":1,"shotTime":{"startSec":0,"endSec":2},"cameraMove":"缓慢前推","moveSpeed":"slow","subjectAction":"走近书架","intention":"靠近内心"}],"musicRef":{"overall":{"mood":"怀旧","bpmHint":"72 BPM","genre":"钢琴","instruments":["钢琴"]},"segments":[],"sfx":[]}}\n```';
        const result = parseShotBreakdownResult(text, {
            videoName: 'demo.mp4',
            durationSec: 12,
            dims: { storyboard: true, cameraMoves: true, musicRef: true },
            model: 'gemini-3-pro',
        });
        expect(result.storyboard).toHaveLength(1);
        expect(result.storyboard[0].scene).toBe('室内');
        expect(result.cameraMoves[0].cameraMove).toBe('缓慢前推');
        expect(result.musicRef?.overall.mood).toBe('怀旧');
        const md = shotBreakdownResultToMarkdown(result);
        expect(md).toContain('镜头1');
        expect(md).toContain('画面提示词：暖光室内中景');
        expect(md).toContain('## 动态');
        expect(md).toContain('## 音乐');
    });

    it('drops unchecked dimensions even if the model returned them', () => {
        const result = parseShotBreakdownResult(
            JSON.stringify({
                storyboard: [{ scene: 'A', content: 'B' }],
                cameraMoves: [{ cameraMove: '固定', subjectAction: '站立' }],
                musicRef: { overall: { mood: 'x' } },
            }),
            {
                videoName: 'a.mp4',
                durationSec: 8,
                dims: { storyboard: true, cameraMoves: false, musicRef: false },
            },
        );
        expect(result.storyboard).toHaveLength(1);
        expect(result.cameraMoves).toEqual([]);
        expect(result.musicRef).toBeNull();
    });

    it('formats clock overlay as mm:ss', () => {
        expect(fmtClockMmSs(11)).toBe('00:11');
        expect(fmtClockMmSs(75)).toBe('01:15');
    });

    it('extracts the first JSON object from mixed model text', () => {
        expect(extractJsonObjectText('note\n{"a":1}\nend')).toBe('{"a":1}');
        expect(extractJsonObjectText('result: {"a":"x}y","b":{"c":2}} trailing {note}')).toBe('{"a":"x}y","b":{"c":2}}');
    });

    it('infers duration, normalizes timecodes, deduplicates shotNo, and drops empty musicRef', () => {
        const result = parseShotBreakdownResult(
            JSON.stringify({
                storyboard: [
                    { shotNo: 1, shotTime: { tcStart: '00:00:00.000', tcEnd: '00:00:04.500' }, content: '开场' },
                    { shotNo: 1, shotTime: { startSec: 8, endSec: 4.5 }, content: '切镜' },
                ],
                cameraMoves: [
                    { shotNo: 1, shotTime: { startSec: 0, endSec: 4.5 }, cameraMove: '固定' },
                    { shotNo: 1, shotTime: { startSec: 4.5, endSec: 9.2 }, cameraMove: '推近' },
                ],
                musicRef: { overall: { mood: '', bpmHint: '', genre: '', instruments: [] }, segments: [], sfx: [] },
            }),
            {
                videoName: 'sample.mp4',
                durationSec: 0,
                dims: { storyboard: true, cameraMoves: true, musicRef: true },
            },
        );
        expect(result.storyboard.map((s) => s.shotNo)).toEqual([1, 2]);
        expect(result.storyboard[0].shotTime.endSec).toBe(4.5);
        expect(result.storyboard[1].shotTime.startSec).toBe(4.5);
        expect(result.storyboard[1].shotTime.endSec).toBe(8);
        expect(result.cameraMoves.map((m) => m.shotNo)).toEqual([1, 2]);
        expect(result.meta.durationSec).toBe(9.2);
        expect(result.musicRef).toBeNull();
    });

    it('reads shot-breakdown clip windows for hover playback', () => {
        expect(readShotBreakdownClipWindow({
            shotBreakdownClipStart: 1.8,
            shotBreakdownClipEnd: 2.9,
        })).toEqual({ start: 1.8, end: 2.9, active: true });
        expect(readShotBreakdownClipWindow(undefined).active).toBe(false);
    });
});

describe('resolveShotKeyframeAtSec', () => {
    it('puts flying-kiss / ending actions near the end of the shot, not the midpoint', () => {
        const t = resolveShotKeyframeAtSec({
            startSec: 8,
            endSec: 11,
            keyframeAtSec: 9.5,
            content: '模特对着镜头飞吻，画面结束',
            scene: '产品展示',
            isLastShot: true,
        });
        expect(t).toBeGreaterThan(10.2);
        expect(t).toBeLessThan(11);
    });

    it('uses a readable first frame for establishing wide shots', () => {
        const t = resolveShotKeyframeAtSec({
            startSec: 0,
            endSec: 5,
            content: '模特从画面右侧走入并站定',
            shotSize: '全景',
        });
        expect(t).toBeGreaterThanOrEqual(0.04);
        expect(t).toBeLessThan(1);
    });
});

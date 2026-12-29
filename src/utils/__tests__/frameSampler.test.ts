import { describe, expect, it } from 'vitest';
import { splitLoafEntry, summarizeFrameDeltas, summarizeLoafScripts } from '../frameSampler';

describe('summarizeFrameDeltas', () => {
    it('counts frames slower than 1.5x the refresh interval as dropped', () => {
        const deltas = [...Array(18).fill(16.7), 40, 60];
        const report = summarizeFrameDeltas(deltas, 400.6, [55, 70]);
        expect(report.refreshMs).toBe(16.7);
        expect(report.droppedFrames).toBe(2);
        expect(report.maxMs).toBe(60);
        expect(report.longTasks).toBe(2);
        expect(report.longTaskTotalMs).toBe(125);
    });
    it('does not misidentify sustained 30fps as a 30Hz screen', () => {
        const report = summarizeFrameDeltas(Array(30).fill(1000 / 30), 1000, [], 1000 / 60);
        expect(report.avgFps).toBe(30);
        expect(report.refreshMs).toBe(16.7);
        expect(report.p50Ms).toBe(33.3);
        expect(report.droppedFrames).toBe(30);
        expect(summarizeFrameDeltas([16, 50, 51, 1000], 1117).framesOver50Ms).toBe(2);
    });
    it('handles an empty sample', () => {
        expect(summarizeFrameDeltas([], 0).frames).toBe(0);
    });
});

describe('summarizeLoafScripts', () => {
    it('groups scripts by function and file, sorted by total time', () => {
        const hot = summarizeLoafScripts([
            { duration: 30, invoker: 'FrameRequestCallback', sourceFunctionName: 'applyView', sourceURL: 'http://localhost:1420/src/hooks/useCanvasZoom.ts?t=1', sourceCharPosition: 10 },
            { duration: 20, invoker: 'FrameRequestCallback', sourceFunctionName: 'applyView', sourceURL: 'http://localhost:1420/src/hooks/useCanvasZoom.ts?t=1', sourceCharPosition: 10 },
            { duration: 40, invoker: 'TimerHandler:setTimeout', sourceFunctionName: 'commit', sourceURL: 'http://localhost:1420/src/App.tsx', sourceCharPosition: 5 },
        ]);
        expect(hot).toHaveLength(2);
        expect(hot[0]).toMatchObject({ count: 2, totalMs: 50, maxMs: 30 });
        expect(hot[0].source).toContain('applyView @ hooks/useCanvasZoom.ts:10');
        expect(hot[1].totalMs).toBe(40);
    });
});

describe('splitLoafEntry', () => {
    it('splits a long frame into script, pre-layout and style/layout time', () => {
        const frame = splitLoafEntry({
            startTime: 100, duration: 80, renderStart: 120, styleAndLayoutStart: 130,
            scripts: [{ duration: 6 }],
        }, '+canvas-viewport-interacting');
        expect(frame).toEqual({
            at: 100, durationMs: 80, scriptMs: 6, preLayoutMs: 10, styleLayoutMs: 50,
            classes: '+canvas-viewport-interacting',
        });
    });
});

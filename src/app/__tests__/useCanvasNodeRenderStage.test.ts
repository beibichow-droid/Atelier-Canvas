import { describe, expect, it } from 'vitest';
import { getCanvasNodeRenderStageSchedule } from '../useCanvasNodeRenderStage';

describe('getCanvasNodeRenderStageSchedule', () => {
    it('allows small canvases to reach full in-view quality', () => {
        expect(getCanvasNodeRenderStageSchedule(15)).toEqual({
            mediumDelay: 300,
            highDelay: 800,
        });
    });

    it('caps larger canvases at medium quality', () => {
        expect(getCanvasNodeRenderStageSchedule(16)).toEqual({
            mediumDelay: 300,
            highDelay: null,
        });
        expect(getCanvasNodeRenderStageSchedule(101)).toEqual({
            mediumDelay: 200,
            highDelay: null,
        });
    });

    it('keeps post-zoom quality upgrades off the first pan handoff window', () => {
        expect(getCanvasNodeRenderStageSchedule(15, { afterZoom: true })).toEqual({
            mediumDelay: 1100,
            highDelay: 1600,
        });
        expect(getCanvasNodeRenderStageSchedule(101, { afterZoom: true })).toEqual({
            mediumDelay: 1000,
            highDelay: null,
        });
    });
});

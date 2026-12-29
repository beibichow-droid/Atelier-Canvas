import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { stripEphemeralGenerationStateFromNodes } from '../projectOpenGenerationReconcile';

describe('shot-breakdown project open reconcile', () => {
    it('resets stale running/grouping status without dropping saved results', () => {
        const idle = stripEphemeralGenerationStateFromNodes([
            {
                id: 'sb-1',
                type: 'shot-breakdown',
                x: 0,
                y: 0,
                width: 380,
                height: 440,
                isGenerating: true,
                settings: { shotBreakdownStatus: 'running', shotBreakdownProgress: 0.25 },
            } as CanvasNode,
            {
                id: 'sb-2',
                type: 'shot-breakdown',
                x: 0,
                y: 0,
                width: 380,
                height: 440,
                isGenerating: false,
                settings: {
                    shotBreakdownStatus: 'grouping',
                    shotBreakdownProgress: 0.82,
                    shotBreakdownResult: { meta: {}, storyboard: [], cameraMoves: [], musicRef: null },
                },
            } as CanvasNode,
        ]);

        expect(idle[0].isGenerating).toBe(false);
        expect(idle[0].settings?.shotBreakdownStatus).toBe('idle');
        expect(idle[0].settings?.shotBreakdownProgress).toBe(0);

        expect(idle[1].isGenerating).toBe(false);
        expect(idle[1].settings?.shotBreakdownStatus).toBe('done');
        expect(idle[1].settings?.shotBreakdownProgress).toBe(1);
    });
});

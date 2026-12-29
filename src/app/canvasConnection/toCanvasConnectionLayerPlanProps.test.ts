import { describe, expect, it } from 'vitest';
import { toCanvasConnectionLayerPlanProps } from './toCanvasConnectionLayerPlanProps';
import type { CanvasConnectionRenderPlan } from './useCanvasConnectionRenderPlan';
import type { Connection } from '../../types';

describe('canvas world connection plan mapping', () => {
    it('maps planner aliases onto the world connection layer', () => {
        const highlight = new Set(['c1']);
        const connection = { id: 'c1' } as Connection;
        const plan: CanvasConnectionRenderPlan = {
            visibleConnections: [connection],
            canvasVisualConnections: [connection],
            boxSelectStraightConnectionIds: highlight,
            highlightConnectionIds: highlight,
            forceStraightConnectionIds: highlight,
            staticConnectionIds: new Set(),
            staticConnections: [],
            connectionRenderTierById: new Map(),
            visibleConnectionLayoutSignature: 'sig',
            flowConnectionIds: new Set(['c1']),
        };
        const props = toCanvasConnectionLayerPlanProps(plan);
        expect(props.visibleConnections).toBe(plan.visibleConnections);
        expect(props.highlightConnectionIds).toBe(highlight);
        expect(props.forceStraightConnectionIds).toBe(highlight);
        expect(props.connectionLayoutSignature).toBe('sig');
        expect(props.flowConnectionIds).toEqual(new Set(['c1']));
        expect(props.staticConnections).toEqual([]);
    });
});

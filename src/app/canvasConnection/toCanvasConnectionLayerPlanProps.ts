import type { CanvasConnectionLayerProps } from '../../components/Canvas/CanvasConnectionLayer';
import type { CanvasConnectionRenderPlan } from './useCanvasConnectionRenderPlan';

export type CanvasConnectionLayerPlanProps = Pick<
    CanvasConnectionLayerProps,
    | 'staticConnections'
    | 'canvasVisualConnections'
    | 'visibleConnections'
    | 'forceStraightConnectionIds'
    | 'highlightConnectionIds'
    | 'staticConnectionIds'
    | 'connectionLayoutSignature'
    | 'connectionRenderTierById'
    | 'flowConnectionIds'
>;

/** World-slot mapping: render plan fields keep their planner names, layer uses layout/highlight aliases. */
export function toCanvasConnectionLayerPlanProps(
    plan: CanvasConnectionRenderPlan,
): CanvasConnectionLayerPlanProps {
    return {
        staticConnections: plan.staticConnections,
        canvasVisualConnections: plan.canvasVisualConnections,
        visibleConnections: plan.visibleConnections,
        forceStraightConnectionIds: plan.forceStraightConnectionIds,
        highlightConnectionIds: plan.highlightConnectionIds,
        staticConnectionIds: plan.staticConnectionIds,
        connectionLayoutSignature: plan.visibleConnectionLayoutSignature,
        connectionRenderTierById: plan.connectionRenderTierById,
        flowConnectionIds: plan.flowConnectionIds,
    };
}

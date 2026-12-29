import { CanvasConnectionLayer, type CanvasConnectionLayerProps } from './CanvasConnectionLayer';
import type { CanvasConnectionRenderPlan } from '../../app/canvasConnection/useCanvasConnectionRenderPlan';
import {
    toCanvasConnectionLayerPlanProps,
    type CanvasConnectionLayerPlanProps,
} from '../../app/canvasConnection/toCanvasConnectionLayerPlanProps';

type CanvasWorldConnectionsProps = { plan: CanvasConnectionRenderPlan } & Omit<
    CanvasConnectionLayerProps,
    keyof CanvasConnectionLayerPlanProps
>;

/** World-stack connection slot: render plan + camera/session chrome. Not a second document store. */
export function CanvasWorldConnections({ plan, ...rest }: CanvasWorldConnectionsProps) {
    return <CanvasConnectionLayer {...rest} {...toCanvasConnectionLayerPlanProps(plan)} />;
}

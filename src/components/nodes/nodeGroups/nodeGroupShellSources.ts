import type { CanvasNodeContentServices } from '../CanvasNodeContentServices';

/** 分组壳只读展示/选中域；子节点正文仍走扁平接线。 */
export function nodeGroupShellSources(services: CanvasNodeContentServices): Pick<
    CanvasNodeContentServices,
    'presentation' | 'interaction'
> {
    return {
        presentation: services.presentation,
        interaction: services.interaction,
    };
}

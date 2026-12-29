import type { CanvasNodeContentServices } from '../nodes/CanvasNodeContentServices';
import type { CanvasNodeRendererRuntime } from './canvasNodeRuntime';

/** 失效策略只读内容域，不把扁平 contentProps 当源。 */
export function canvasNodeInvalidationSources(runtime: CanvasNodeRendererRuntime): Pick<
    CanvasNodeContentServices,
    'generation' | 'presentation' | 'interaction' | 'media'
> {
    const services = runtime.contentServices;
    return {
        generation: services.generation,
        presentation: services.presentation,
        interaction: services.interaction,
        media: services.media,
    };
}

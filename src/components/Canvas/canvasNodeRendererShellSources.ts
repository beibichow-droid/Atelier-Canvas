import type { CanvasNodeContentServices } from '../nodes/CanvasNodeContentServices';
import type { CanvasNodeRendererRuntime } from './canvasNodeRuntime';

/** 节点壳只读内容域；NodeContent 自己按域取字段，分组层才 flatten。 */
export function canvasNodeRendererShellSources(runtime: CanvasNodeRendererRuntime): Pick<
    CanvasNodeContentServices,
    'document' | 'libraries' | 'media' | 'presentation' | 'interaction'
> {
    const services = runtime.contentServices;
    return {
        document: services.document,
        libraries: services.libraries,
        media: services.media,
        presentation: services.presentation,
        interaction: services.interaction,
    };
}

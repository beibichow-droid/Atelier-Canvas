import type { RenderQuality } from '../../../hooks/useVisibleNodes';
import type { CanvasNodeContentServices } from '../CanvasNodeContentServices';
import type { NodeContentProps } from '../NodeContent';

export interface NodeContentGroupProps {
    props: NodeContentProps;
    contentServices: CanvasNodeContentServices;
    displayQuality: RenderQuality;
}

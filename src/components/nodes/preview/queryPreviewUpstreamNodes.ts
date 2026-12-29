import type { CanvasNode, Connection } from '../../../types';
import { createCanvasNodeIndex } from '../../../app/nodeServices/canvasNodeIndex';
import { getCanvasIncomingConnections } from '../../../app/nodeServices/canvasConnectionIndex';

/** 预览按默认入边顺序读取直接来源，保留重复连线和首个同 ID 节点语义。 */
export function queryPreviewUpstreamNodes(nodes: CanvasNode[], connections: Connection[], nodeId: string): CanvasNode[] {
    const incoming = getCanvasIncomingConnections(connections, nodeId);
    const index = createCanvasNodeIndex(nodes).firstById;
    return incoming
        .filter(c => !c.inputType || c.inputType === 'default')
        .map(c => index.get(c.from))
        .filter((node): node is CanvasNode => node != null);
}

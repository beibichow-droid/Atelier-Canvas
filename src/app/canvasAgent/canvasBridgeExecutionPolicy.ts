import type { CanvasAgentPayload } from './canvasAgentActionRuntime';
import type { CanvasBridgeExecutionRuntime, CanvasBridgeQueueInput } from './canvasBridgeExecutionTypes';
import type { ProductionJob } from '../../utils/productionJobQueue';

const QUEUED_ACTIONS = new Set<ProductionJob['action']>([
    'create_node', 'gen_image', 'create_gen_image', 'create_image_series', 'update_node', 'delete_node',
    'cleanup_orphan_nodes', 'connect_nodes', 'connect_multi_refs', 'batch_actions',
]);
const ACTION_LABELS: Partial<Record<ProductionJob['action'], string>> = {
    gen_image: '创建并生成图片', create_node: '创建节点', create_gen_image: '创建生成节点', create_image_series: '创建系列图片',
    update_node: '更新节点', delete_node: '删除节点', cleanup_orphan_nodes: '清理孤立节点',
    connect_nodes: '连接节点', connect_multi_refs: '连接多张参考图', batch_actions: '批量画布操作',
};
export function canvasBridgeQueueInput(action: string, payload: CanvasAgentPayload, actionKey: string,
    requestId: string): CanvasBridgeQueueInput | null {
    if (!actionKey || !QUEUED_ACTIONS.has(action as ProductionJob['action'])) return null;
    return { action: action as ProductionJob['action'], actionKey, requestId,
        nodeId: String(payload.nodeId || payload.id || payload.to || payload.toNodeId || payload.from ||
            payload.fromNodeId || `action-${actionKey.split(':').pop() || action}`).trim(),
        label: ACTION_LABELS[action as ProductionJob['action']] || action };
}
export function assertCanvasBridgeScope(runtime: CanvasBridgeExecutionRuntime, runId: string | null) {
    if (!runtime.isCurrent()) throw new Error('画布项目已切换或正在加载，已停止本次命令的后续处理。');
    if ((runtime.getActiveRun()?.id ?? null) !== runId) throw new Error('生产运行已切换，已停止本次命令的后续处理。');
}

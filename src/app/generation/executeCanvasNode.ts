import type { CanvasNode } from '../../types';
import type { CanvasGenerationBindings } from './canvasGenerationBindings';

const GENERATION_TYPES = new Set([
    'gen-image', 'generate-character-image', 'generate-scene-image', 'gen-video', 'motion-control',
    'generate-character-video', 'generate-scene-video', 'gen-music', 'gen-speech',
]);
/** Annotation requests intentionally carry not-yet-committed nodes and caller-supplied settings. */
export async function dispatchCanvasGenerationRequest(node: CanvasNode, b: CanvasGenerationBindings) {
    const lease = b.document.lease();
    try {
        lease.assertCurrent(); b.noteStarted(node.id); b.visual(node.id, true);
        await b.generate(node);
    } catch (error) { b.report('[CanvasNodeGenerate]', error); }
}
/** Preserve group-play semantics; this entry does not merge Chat preferences. */
export async function executeCanvasNode(nodeId: string, b: CanvasGenerationBindings) {
    const lease = b.document.lease(); lease.assertCurrent();
    const node = b.nodesRef.current.find((item) => item.id === nodeId);
    if (!node) { b.report('[handleExecuteNode] 节点不存在:', nodeId); return; }
    if (GENERATION_TYPES.has(node.type)) {
        const clearedAgentAwait = node.type === 'gen-video' && node.settings?._agentAwaitUserPlay === true;
        if (clearedAgentAwait) b.setNodes((previous) => !lease.isCurrent() ? previous : previous.map((item) =>
            item.id === nodeId ? { ...item, settings: { ...item.settings, _agentAwaitUserPlay: false } } : item));
        const settings: CanvasNode['settings'] = { ...node.settings, _autoCreatedPreviewId: undefined,
            ...(clearedAgentAwait ? { _agentAwaitUserPlay: false } : {}) };
        await b.generate({ ...node, settings });
    } else if (node.type === 'custom-agent' || node.type === 'text-node') {
        const trigger = Date.now();
        b.setNodes((previous) => !lease.isCurrent() ? previous : previous.map((item) =>
            item.id === nodeId ? { ...item, settings: { ...item.settings, _executeTrigger: trigger } } : item));
    } else b.report('[handleExecuteNode] 节点类型不支持执行:', node.type);
}

import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';

/**
 * 工作台对话操作画布的执行桥（与画布 Chat、画布 MCP 同一个 CanvasChatAgentBridge）。
 * 工作台挂载时登记；对话每轮开始时取一次，并锁定当时的画布项目，切换画布后本轮不再改画布。
 */
type Ref = { current: CanvasChatAgentBridge | null };
let bridgeRef: Ref | null = null;

export function registerWorkspaceCanvasBridge(ref: Ref | null): () => void {
    bridgeRef = ref;
    return () => { if (bridgeRef === ref) bridgeRef = null; };
}

export type WorkspaceCanvasAgentPorts = {
    projectId: string | null;
    executeCanvasAction: (input: { action: string; payload: Record<string, unknown> }) => Promise<{ ok: boolean; summary?: string; content?: unknown; error?: string }>;
    readCanvasNode: (nodeId: string) => { status: 'missing' | 'generating' | 'failed' | 'ready'; error?: string };
};

/** 没有画布执行桥时返回 null，对话只用工作区工具。 */
export function workspaceCanvasAgentPorts(): WorkspaceCanvasAgentPorts | null {
    const ref = bridgeRef;
    const bridge = ref?.current;
    if (!ref || !bridge) return null;
    const projectId = bridge.getState().projectId ?? null;
    return {
        projectId,
        executeCanvasAction: async ({ action, payload }) => {
            const current = ref.current;
            if (!current) return { ok: false, error: '画布未连接', summary: '画布未连接' };
            if ((current.getState().projectId ?? null) !== projectId) return { ok: false, error: '画布已切换，本轮不能操作其他画布', summary: '画布已切换' };
            // 读画布状态（节点、选中、视口），与画布 MCP 的 canvas_get_state 相同的快照。
            if (action === 'get_state') {
                const state = current.getState();
                return { ok: true, summary: `画布「${state.projectName}」共 ${state.nodes.length} 个节点`, content: state };
            }
            try {
                const result = await current.executeAction({ action, payload } as Parameters<CanvasChatAgentBridge['executeAction']>[0]);
                return { ok: result.ok !== false, error: result.error, summary: result.ok === false ? (result.error || '画布操作失败') : (result.hint || action), content: result };
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return { ok: false, error: message, summary: message };
            }
        },
        readCanvasNode: nodeId => {
            const node = ref.current?.getState().nodes.find(item => item.id === nodeId);
            if (!node) return { status: 'missing' };
            if (node.isGenerating) return { status: 'generating' };
            if (node.errorMsg) return { status: 'failed', error: String(node.errorMsg) };
            return { status: node.hasOutput ? 'ready' : 'generating' };
        },
    };
}

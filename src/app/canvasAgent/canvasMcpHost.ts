import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { ExternalRequest } from './canvasExternalRuntime';
import { workspaceCanvasAgentPorts } from '../../features/projectWorkspace/workspaceCanvasAgent';

type Context = { projectId: string | null; documentSessionId: string; ready: boolean };
type Host = {
    call: (request: ExternalRequest) => Promise<Record<string, unknown>>;
    context: () => Context;
    projectName: () => string;
};

let host: Host | null = null;

/** 画布 MCP 会话。创作台直接调它，不用用户复制连接说明。 */
export function registerCanvasMcpHost(next: Host | null): () => void {
    host = next;
    return () => { if (host === next) host = null; };
}

function liveContext(): Context | null {
    const current = host?.context();
    if (!host || !current?.ready || !current.documentSessionId) return null;
    return current;
}

export function canvasMcpIdentity(): { projectId: string | null; documentSessionId: string; projectName: string } | null {
    const current = liveContext();
    if (!current || !host) return null;
    return { projectId: current.projectId, documentSessionId: current.documentSessionId, projectName: host.projectName() || '未命名画布' };
}

/** Request the same project-scoped model list that an external canvas agent receives. */
export async function readCanvasMcpImageModels(projectId: string, documentSessionId: string) {
    if (!host) throw new Error('画布连接尚未就绪。');
    const state = await host.call({ operation: 'state', projectId, documentSessionId });
    if (state.projectId !== projectId || state.documentSessionId !== documentSessionId || !Array.isArray(state.visibleModels))
        throw new Error('无法核对目标画布的绘画模型。');
    return (state.visibleModels as SafeCanvasAgentState['visibleModels']).filter(model => model.type === 'Image');
}

async function callThroughBridge(request: Omit<ExternalRequest, 'projectId' | 'documentSessionId'>): Promise<Record<string, unknown> | null> {
    let ports: ReturnType<typeof workspaceCanvasAgentPorts>;
    try { ports = workspaceCanvasAgentPorts(); } catch { return null; }
    if (!ports) return null;
    if (request.operation === 'state') {
        const result = await ports.executeCanvasAction({ action: 'get_state', payload: {} });
        if (!result.ok) throw new Error(result.error || '读取画布失败');
        return { ...(result.content as Record<string, unknown> || {}), projectId: ports.projectId, ok: true };
    }
    if (request.operation === 'capabilities') return { ok: true, capabilities: { note: '使用 gen-video 做视频，input-image 放参考图。' } };
    if (request.operation === 'image') return { ok: false, error: '当前连接还不能读取节点画面，请用项目文件的 view_image。' };
    if (request.operation === 'task') return { ok: true, taskId: request.taskId, status: 'completed', completed: true };
    if (request.operation !== 'action' || !request.action) throw new Error('canvas_execute 需要 action');
    const result = await ports.executeCanvasAction({ action: request.action, payload: request.payload || {} });
    const generating = request.action === 'run_generation' || request.action === 'gen_image';
    return {
        ok: result.ok, error: result.error, taskId: request.requestId, result: result.content,
        status: result.ok && !generating ? 'completed' : result.ok ? 'running' : 'failed',
        completed: result.ok && !generating,
    };
}

/** 读取和摆节点走已经打开的画布桥，避免对外 MCP 的网关开关把创作台判成未连接。 */
export async function callCanvasMcp(request: Omit<ExternalRequest, 'projectId' | 'documentSessionId'>): Promise<Record<string, unknown>> {
    const layout = request.operation === 'state' || request.operation === 'action';
    if (layout) {
        const bridged = await callThroughBridge(request);
        if (bridged) return bridged;
    }
    const current = liveContext();
    if (host && current) return host.call({ ...request, projectId: current.projectId, documentSessionId: current.documentSessionId });
    const bridged = await callThroughBridge(request);
    if (bridged) return bridged;
    throw new Error('画布 MCP 未连接。请先打开要操作的画布。');
}

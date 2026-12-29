import type { ChatAgentToolStep } from '../types';
import type { CanvasAgentAction } from '../app/canvasAgent/canvasAgentActionRuntime';
import type { AgentRunContext, CanvasAgentExecuteResult, CanvasChatAgentBridge, CanvasChatAgentCallbacks } from './canvasChatAgent.service';
import type { ChatAgentGenPrefs } from '../utils/chatAgentGenPrefs';
import { isCanvasAgentConnectionAllowed } from '../config/canvasAgentCapabilities';
import { resolveCanvasAgentCollisionAwarePosition } from '../utils/canvasAgentAutoLayout';
import { ELEMENT_X_GAP } from '../utils/canvasAgentTaskShape';
import { parseGenerationQuantity } from '../utils/chatAgentCreativeIntent';
import { resolveChatAgentIntent } from '../utils/chatAgentIntent';
import { getNodeDefaultSize } from '../utils/nodeFactory';

function nodeFields(text: string) {
    const field = (names: string) => text.match(new RegExp(`(?:${names})(?:设置为|设为|为|是|写成|[:：])\\s*(?:[“"「]([^”"」]*)[”"」]|([^，。；;\\n]+))`, 'iu'));
    const prompt = field('提示词|prompt|内容|文本');
    const name = field('命名|名字|名称|nodeName');
    return { prompt: prompt?.[1] ?? prompt?.[2]?.trim(), name: name?.[1] ?? name?.[2]?.trim(),
        command: text.replace(prompt?.[0] || /$^/u, '').replace(name?.[0] || /$^/u, '') };
}

function requestedNodeType(command: string): string | undefined | null {
    const description = command.match(/(?:创建|新建|新增|添加|建个|建一个)\s*(?:[一二两三四五六七八九十\d]+\s*个)?\s*(?:下游的?\s*)?([^，。；;]*?)节点/iu)?.[1]?.trim();
    if (!description) return undefined;
    if (/^(?:图片生成|生成图片|生成图像|图片|图像|生图|绘图|生成|gen-image)$/iu.test(description)) return 'gen-image';
    if (/^(?:视频生成|生成视频|视频|gen-video)$/iu.test(description)) return 'gen-video';
    if (/^(?:文字|文本|text-node)$/iu.test(description)) return 'text-node';
    if (/^(?:智能体|Agent|custom-agent)$/iu.test(description)) return 'custom-agent';
    return null;
}

export function isCanvasNodeCreationOnlyRequest(text: string): boolean {
    const { command } = nodeFields(text);
    if (!/(?:创建|新建|新增|添加|建个|建一个).{0,36}节点/iu.test(command)) return false;
    if (!/下游|downstream/iu.test(command) && requestedNodeType(command) === null) return false;
    if (/(?:不要|不用|别|无需)\s*(?:创建|新建|新增|添加)|(?:为什么|如何|怎么).{0,16}(?:创建|新建|添加)/u.test(command)) return false;
    const actions = command
        .replace(/(?:不要|不用|无需|不需要|先不要|暂不|先不|别|不)[^，。；;\n]{0,8}(?:生成|生图|出图|运行|执行|发送)[^，。；;\n]*/gu, '')
        .replace(/(?:图片生成|视频生成|生成图片|生成视频|生成|生图|绘图)节点/gu, '节点');
    return !/(?:生成|生图|出图|运行|执行|发送|渲染)/u.test(actions);
}

// Structural edits use only this message and the live canvas. No previous design prompt is a node-creation instruction.
export async function runCanvasNodeCreation(params: {
    userText: string;
    bridge: CanvasChatAgentBridge;
    genPrefs: ChatAgentGenPrefs;
    callbacks: CanvasChatAgentCallbacks;
    signal?: AbortSignal;
    executeAction: (message: CanvasAgentAction) => Promise<CanvasAgentExecuteResult>;
}): Promise<{ content: string; toolSteps: ChatAgentToolStep[]; runContext: AgentRunContext }> {
    const initial = params.bridge.getState();
    const initialIds = new Set(initial.nodes.map((node) => node.id));
    const version = initial.stateVersion ?? initial.updatedAt;
    const intent = { ...resolveChatAgentIntent({ userText: params.userText }),
        taskClass: 'execute' as const, outputKind: 'none' as const, confidence: 'high' as const,
        needsDesignDirectionGate: false, needsProjectPlanGate: false };
    const runContext: AgentRunContext = {
        startedAt: Date.now(), initialStateVersion: version, latestStateVersion: version, intent, loopMode: 'execute',
        userGoal: { originalText: params.userText, summary: '创建节点并核验画布结构', confirmedChoices: [], phase: 'execute' },
        toolCalls: [], userChoices: [], errors: [], completion: { status: 'pending' },
    };
    const toolSteps: ChatAgentToolStep[] = [];
    const requestId = crypto.randomUUID();
    const finish = (status: AgentRunContext['completion']['status'], content: string) => {
        runContext.latestStateVersion = params.bridge.getState().stateVersion ?? initial.updatedAt;
        runContext.completion = { status, condition: content, ...(status === 'verified' ? { verifiedAt: Date.now() } : {}) };
        params.callbacks.onTextUpdate(content);
        params.callbacks.onStatus(status === 'waiting' ? 'waiting_choice' : 'done');
        return { content, toolSteps, runContext };
    };
    const assertCurrent = () => {
        params.signal?.throwIfAborted();
        if (params.bridge.getState().projectId !== initial.projectId) throw new DOMException('画布已切换', 'AbortError');
    };
    const execute = async (action: string, payload: Record<string, unknown>) => {
        assertCurrent();
        const id = `node-edit-${requestId}-${toolSteps.length}`;
        const summary = action === 'create_node' ? '创建空闲节点' : '连接指定源节点与下游节点';
        params.callbacks.onToolStepStart?.({ id, tool: 'execute_canvas_action', action, summary });
        const result = await params.executeAction({ requestId: id, action, payload });
        assertCurrent();
        const step: ChatAgentToolStep = { id, tool: 'execute_canvas_action', action, summary,
            ok: result.ok, status: result.ok ? 'done' : 'error', targetNodeId: result.nodeId };
        toolSteps.push(step);
        params.callbacks.onToolStep(step);
        runContext.toolCalls.push({ toolCallId: id, tool: step.tool, action,
            nodeIds: result.nodeId ? [result.nodeId] : [], ok: result.ok, error: result.error });
        return result;
    };

    const fields = nodeFields(params.userText);
    const downstream = /下游|downstream/iu.test(fields.command);
    const mentions = initial.nodes.filter((node) => [node.id, node.nodeName].some((name) => {
        if (!name) return false;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?<![\\w])${escaped}(?![\\w])`, 'iu').test(fields.command);
    }));
    const selected = initial.nodes.filter((node) => initial.selectedNodeIds?.includes(node.id) || initial.selectedNodeId === node.id);
    // An unresolved explicit name must never silently fall back to another selected node.
    const sourceLabel = fields.command.match(/(?:给|为)\s*(.+?)(?:创建|新建|新增|添加|建个|建一个)/u)?.[1].trim();
    const namedSource = Boolean(sourceLabel && !/^(?:选中|当前|这|该)/u.test(sourceLabel));
    const sources = mentions.length ? mentions : namedSource ? [] : selected;
    const source = downstream && sources.length === 1 ? sources[0] : undefined;
    if (downstream && !source) return finish('waiting', '未找到唯一的源节点。请选中目标节点，或写明画布上的准确节点名。尚未创建节点或提交生成。');
    const typeText = source ? fields.command.replace(source.id, '').replace(source.nodeName || /$^/u, '') : fields.command;
    const requestedType = requestedNodeType(typeText);
    if (requestedType === null) return finish('waiting', '请明确下游节点类型：图片、视频、文字或 Agent。尚未创建节点或提交生成。');
    const type = requestedType ?? (params.genPrefs.mediaType === 'video' ? 'gen-video' : 'gen-image');
    const count = Math.max(1, parseGenerationQuantity(fields.command));
    if (count > 32) return finish('waiting', '单次最多创建 32 个节点，请减少本轮数量。尚未创建节点。');
    if (source && !isCanvasAgentConnectionAllowed(source.type, type) && !(source.type === 'gen-image' && type === 'gen-image')) {
        return finish('waiting', `当前不支持 ${source.type} → ${type} 连线，请指定兼容的下游节点类型。尚未创建节点。`);
    }
    const createdIds: string[] = [];
    params.callbacks.onStatus('thinking', '正在按本轮指令创建节点并检查连线…');
    try {
        for (let index = 0; index < count; index++) {
            const size = getNodeDefaultSize(type);
            const position = source ? resolveCanvasAgentCollisionAwarePosition({
                preferred: { x: source.x + source.width + ELEMENT_X_GAP, y: source.y }, nodeWidth: size.w,
                nodeHeight: size.h, anchor: source, nodes: params.bridge.getState().nodes, keepRightOfAnchor: true,
            }) : {};
            const result = await execute('create_node', { type, forceNew: true, run: false, skipAutoRun: true,
                ...position, ...(fields.name ? { nodeName: fields.name } : {}),
                ...(fields.prompt ? { [type === 'text-node' ? 'content' : 'prompt']: fields.prompt } : {}) });
            const node = params.bridge.getState().nodes.find((item) => item.id === result.nodeId);
            if (!result.ok || !node || initialIds.has(node.id) || createdIds.includes(node.id) || node.type !== type) {
                return finish('incomplete', `节点创建未通过实际画布检查：${result.error || '没有发现本轮新建的目标节点'}。未提交生成，请检查已有改动后继续。`);
            }
            createdIds.push(node.id);
            if (source) {
                const connected = await execute('connect_nodes', { from: source.id, to: node.id, preserveSource: true });
                if (!connected.ok) return finish('incomplete', `节点已创建，但连线失败：${connected.error || '未连接成功'}。未提交生成。`);
            }
        }
        assertCurrent();
        const state = params.bridge.getState();
        const verified = createdIds.length === count && createdIds.every((id) => {
            const node = state.nodes.find((item) => item.id === id);
            return node?.type === type && !node.isGenerating && (!type.startsWith('gen-') || !node.hasOutput) &&
                (!source || state.nodes.some((item) => item.id === source.id) && state.connections.some((edge) => edge.from === source.id && edge.to === id));
        });
        if (!verified) return finish('incomplete', '节点或指定源节点到下游的连线未通过回读检查，不能确认完成。未提交生成，请检查已有改动后继续。');
        return finish('verified', `已创建 ${count} 个${source ? `「${source.nodeName || source.id}」的下游` : ''}节点${source ? '并正确连线' : ''}，已回读画布确认。未运行生成。`);
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        return finish('incomplete', `节点操作未完成：${error instanceof Error ? error.message : String(error)}。请检查已有改动后继续，未重复创建或提交生成。`);
    }
}

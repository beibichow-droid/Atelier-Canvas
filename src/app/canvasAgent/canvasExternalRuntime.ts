import type { CanvasAgentAction, CanvasAgentActionOptions } from './canvasAgentActionRuntime';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { NodeRuntimeTaskSnapshot } from '../../stores/taskRuntimeStore';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { BackgroundCanvasTask } from '../generation/canvasGenerationBackground';
import { COMPONENT_RUN_NODE_TYPES } from './canvasAgentComponentRun';
import { resolveCanvasAgentModelSelection } from '../../utils/canvasAgentModelSelection';
import { geminiMediaMode } from '../../config/geminiWebModels';
import { isFlowWebModel } from '../../config/flowWebModels';
import { canvasGameCatalog, describeCanvasGameTool, type CanvasGameOutput } from './canvasGameTools';
import { TRACKED_GENERATION_TYPES } from './canvasAgentRunGenerationPolicy';
import {
    inferCharacterNameFromCanvasAction,
    isCanvasAutoNameAction,
    isUntitledCanvasName,
} from './canvasAutoProjectName';

const EXTERNAL_ACTIONS = new Set(['gen_image', 'write_text', 'create_image_series', 'create_node', 'update_node',
    'connect_nodes', 'connect_multi_refs', 'select_node', 'run_generation', 'execute_node', 'delete_node',
    'cleanup_orphan_nodes', 'arrange_nodes', 'rename_project', 'batch_actions', 'undo', 'redo',
    'director_create', 'director_get_scene', 'director_edit_scene', 'director_capture']);

function assertTrackedGeneration(action: string, payload: Record<string, unknown>, state: SafeCanvasAgentState,
    task: ExternalRuntimeBindings['task']) {
    if (!EXTERNAL_ACTIONS.has(action)) throw new Error(`unsupported_action: ${action}`);
    if (action === 'batch_actions') {
        const children = Array.isArray(payload.actions) ? payload.actions : [];
        for (const child of children) {
            if (!child || typeof child !== 'object' || Array.isArray(child)) throw new Error('invalid_batch_action');
            const step = child as Record<string, unknown>;
            if (step.action === 'batch_actions') throw new Error('nested_batch_not_supported');
            assertTrackedGeneration(String(step.action), (step.payload || step) as Record<string, unknown>, state, task);
        }
    }
    if (action !== 'run_generation' && action !== 'execute_node') return;
    const id = String(payload.nodeId || payload.id || '');
    // Batch placeholders are resolved by the existing ordered executor.
    if (/^NEW_NODE_\d+$/.test(id)) return;
    const node = state.nodes.find(node => node.id === id);
    if (!node) throw new Error('node_not_found: 使用 state 中的真实 nodeId');
    if (!TRACKED_GENERATION_TYPES.has(node.type) && !COMPONENT_RUN_NODE_TYPES.has(node.type)) throw new Error('task_tracking_unavailable: 此类节点尚未开放可核验的 MCP 生成，请通过 Recipe 使用');
    if (task(id).status === 'generating') throw new Error('node_busy: 此节点已有生成任务，请先等待或创建新节点');
}

export type ExternalRequest = {
    operation: 'state' | 'capabilities' | 'action' | 'task' | 'image' | 'psd';
    projectId?: string | null;
    documentSessionId?: string;
    requestId?: string;
    expectedVersion?: number;
    action?: string;
    payload?: Record<string, unknown>;
    taskId?: string;
    nodeId?: string;
    /** Image reads: longest edge in px; 0 returns the original file. */
    maxEdge?: number;
};
type Task = {
    taskId: string; projectId: string | null; documentSessionId: string;
    status: 'queued' | 'running' | 'completed' | 'failed';
    result?: CanvasAgentExecuteResult; error?: string; submittedNodeIds: string[]; startedAt?: number;
    /** Automatic resubmissions after an upstream failure, oldest first. */
    retries?: Array<{ nodeId: string; channel: string; attempt: number; error: string }>;
};

/** Consecutive failures on one channel before the agent must ask the user to switch. */
export const CHANNEL_FAILURE_LIMIT = 3;
/** Failures that are not the channel's fault, or that resending cannot fix. */
const NOT_RETRYABLE = /^(document_changed|node_removed|task_replaced|generation_cancelled|node_busy|project_mismatch)|余额|欠费|insufficient|quota|unauthori[sz]ed|(?<!\d)40[13](?!\d)|鉴权|api ?key|敏感|违规|审核|moderation|safety|content.?policy/i;
export interface ExternalRuntimeBindings {
    context: () => { projectId: string | null; documentSessionId: string; ready: boolean };
    state: () => SafeCanvasAgentState;
    capabilities: () => object;
    generateGameImage?: (payload: Record<string, unknown>, state: SafeCanvasAgentState,
        image: ExternalCanvasDocument['image'], check: () => void) => Promise<CanvasGameOutput>;
    readPsd?: (owner: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
    editPsd?: (owner: string, payload: Record<string, unknown>, requestId: string, document: ExternalCanvasDocument, check: () => void) => Promise<CanvasAgentExecuteResult>;
    runLocalImageUpscale?: (payload: Record<string, unknown>, document: ExternalCanvasDocument, check: () => void) => Promise<Record<string, unknown>>;
    renameProject?: (
        projectId: string | null,
        name: string,
        opts: { onlyIfUntitled?: boolean },
        check: () => void,
    ) => Promise<{ ok: boolean; projectId: string | null; previousName: string; projectName: string; renamed: boolean }>;
    execute: (message: CanvasAgentAction, options: CanvasAgentActionOptions) => Promise<CanvasAgentExecuteResult>;
    backgroundScope?: (scope: ExternalRequest) => boolean;
    resolveDocumentSession?: (projectId: string) => Promise<string>;
    backgroundDocument?: (projectId: string) => Promise<ExternalCanvasDocument>;
    waitForProject?: (projectId: string) => Promise<void> | undefined;
    task: (nodeId: string) => NodeRuntimeTaskSnapshot;
    backgroundTask?: (projectId: string | null, nodeId: string) => BackgroundCanvasTask | undefined;
    hasOutput: (nodeId: string) => boolean;
    executionError?: (nodeId: string, startedAt: number) => string | undefined;
    image: (nodeId: string, maxEdge?: number) => Promise<{ data: string; mimeType: string }>;
    /** Component-run nodes report through the node itself; null for nodes using the task runtime. */
    componentOutcome?: (nodeId: string, outputBefore: string) => { status: 'running' | 'completed' | 'failed'; error?: string } | null;
    componentOutput?: (nodeId: string) => string | null;
}

export type ExternalCanvasDocument = Pick<ExternalRuntimeBindings, 'state' | 'execute' | 'image'>;

const foregroundOnly = new Set(['select_node', 'undo', 'redo', 'delete_node', 'cleanup_orphan_nodes', 'director_create', 'director_get_scene', 'director_edit_scene', 'director_capture']);

function assertBackgroundAction(action: string, payload: Record<string, unknown>, state: SafeCanvasAgentState) {
    if (foregroundOnly.has(action)) throw new Error('foreground_required: 此操作需要打开原画布');
    if (action === 'run_generation' || action === 'execute_node') {
        const node = state.nodes.find(item => item.id === String(payload.nodeId || payload.id || ''));
        if (node && COMPONENT_RUN_NODE_TYPES.has(node.type)) throw new Error('foreground_required: 此节点的执行依赖前台画布');
    }
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        for (const item of payload.actions) {
            if (item && typeof item === 'object' && item.action !== 'batch_actions') assertBackgroundAction(item.action, item.payload || item, state);
        }
    }
}

/** A receipt ledger only: all mutations and generation still use the existing dispatcher. */
export function createCanvasExternalRuntime(b: ExternalRuntimeBindings) {
    const records = new Map<string, { signature: string; task: Task; before: Map<string, string | null>; observed: Map<string, string>;
        outputs: Map<string, string>; nodeStartedAt: Map<string, number>; retrying: Set<string> }>();
    /** Consecutive upstream failures per channel (model + platform group), shared by all requests. */
    const channelFailures = new Map<string, number>();
    let chain = Promise.resolve();
    // One image read at a time bounds decode and document-hydration memory during batch inspection.
    let imageChain: Promise<unknown> = Promise.resolve();
    const channelOf = (nodeId: string) => {
        const node = b.state().nodes.find(item => item.id === nodeId);
        return [node?.model || 'default', node?.platformGroup || ''].filter(Boolean).join(' / ');
    };
    const sameScope = (left: ExternalRequest | Task, right: Pick<Task, 'projectId' | 'documentSessionId'>) =>
        left.projectId === right.projectId && left.documentSessionId === right.documentSessionId;
    const isLive = (request: ExternalRequest | Task) => {
        const current = b.context();
        return current.ready && sameScope(request, current);
    };
    const assertScope = (request: ExternalRequest | Task) => {
        if (!isLive(request)) throw new Error('project_mismatch: 请重新读取画布，确认目标项目；未执行本次操作。');
    };
    const assertAuthorized = (request: ExternalRequest) => {
        if (!isLive(request) && !b.backgroundScope?.(request)) assertScope(request);
    };
    const documentFor = async (request: ExternalRequest) => {
        if (request.projectId) {
            let waiting = b.waitForProject?.(request.projectId);
            while (waiting) {
                await waiting;
                waiting = b.waitForProject?.(request.projectId);
            }
        }
        assertAuthorized(request);
        if (isLive(request)) return { document: b, live: true };
        if (!request.projectId || !b.backgroundDocument) throw new Error('project_mismatch: 无法访问原画布');
        return { document: await b.backgroundDocument(request.projectId), live: false };
    };
    function refresh(record: typeof records extends Map<string, infer T> ? T : never) {
        const task = record.task;
        if (task.status !== 'running') return;
        if (!task.result) return;
        const live = isLive(task);
        if (live && task.submittedNodeIds.some(id => b.backgroundTask?.(task.projectId, id)?.status === 'running')) return;
        if (!live && task.submittedNodeIds.length) {
            for (const id of task.submittedNodeIds) {
                const background = b.backgroundTask?.(task.projectId, id);
                if (!background && sameScope(task, b.context())) return; // Same canvas is still opening.
                if (background?.status === 'running') return;
                if (background?.status === 'failed' && !background.taskId) {
                    task.status = 'failed'; task.error = background.error || 'generation_failed'; return;
                }
                if (!background || !background.taskId || background.taskId === record.before.get(id) ||
                    (record.observed.has(id) && background.taskId !== record.observed.get(id))) {
                    task.status = 'failed';
                    task.error = 'document_changed: 无法核验原画布的这次提交，请打开原画布检查，勿自动重发。';
                    return;
                }
                if (background.status === 'failed') {
                    task.status = 'failed'; task.error = background.error || 'generation_failed'; return;
                }
            }
            task.status = task.result.ok && !task.result.partial ? 'completed' : 'failed';
            task.error = task.status === 'failed' ? task.result.error || 'partial_failure' : undefined;
            return;
        }
        // Nodes created in this request have no baseline; any output then counts as new.
        const isComponent = (nodeId: string) => record.outputs.has(nodeId) || b.componentOutput?.(nodeId) != null;
        const componentIds = task.submittedNodeIds.filter(isComponent);
        if (componentIds.length) {
            for (const nodeId of componentIds) {
                const outcome = b.componentOutcome?.(nodeId, record.outputs.get(nodeId) || '');
                if (!outcome || outcome.status === 'running') return;
                if (outcome.status === 'failed') { task.status = 'failed'; task.error = outcome.error || 'generation_failed'; return; }
            }
            if (componentIds.length === task.submittedNodeIds.length) {
                task.status = task.result.ok && !task.result.partial ? 'completed' : 'failed';
                task.error = task.status === 'failed' ? task.result.error || 'partial_failure' : undefined;
                return;
            }
        }
        const snapshots = task.submittedNodeIds.filter(nodeId => !isComponent(nodeId)).map(nodeId => {
            const snapshot = b.task(nodeId);
            if (snapshot.taskId && snapshot.taskId !== record.before.get(nodeId) && !record.observed.has(nodeId)) {
                record.observed.set(nodeId, snapshot.taskId);
            }
            return { nodeId, snapshot };
        });
        if (snapshots.some(({ nodeId }) => record.retrying.has(nodeId))) return;
        for (const { nodeId, snapshot } of snapshots) {
            const error = b.executionError?.(nodeId, record.nodeStartedAt.get(nodeId) ?? task.startedAt ?? 0);
            if (error) { failOrRetry(record, nodeId, error); return; }
            if (record.observed.has(nodeId) && snapshot.taskId !== record.observed.get(nodeId)) {
                task.status = 'failed'; task.error = 'task_replaced: 节点任务已变化，不能把另一轮结果当成本轮完成'; return;
            }
        }
        const failed = snapshots.find(({ nodeId, snapshot }) => snapshot.taskId === record.observed.get(nodeId) && snapshot.status === 'failed');
        if (failed) { failOrRetry(record, failed.nodeId, failed.snapshot.errorMsg || 'generation_failed'); return; }
        if (snapshots.some(({ nodeId, snapshot }) => !record.observed.has(nodeId) ||
            snapshot.taskId !== record.observed.get(nodeId) || snapshot.status !== 'completed' || !b.hasOutput(nodeId))) return;
        task.status = task.result.ok && !task.result.partial ? 'completed' : 'failed';
        task.error = task.status === 'failed' ? task.result.error || 'partial_failure' : undefined;
        if (task.status === 'completed') for (const nodeId of task.submittedNodeIds) channelFailures.delete(channelOf(nodeId));
    }
    /** Resends a failed generation at once on the same channel; the third consecutive channel failure stops it. */
    function failOrRetry(record: typeof records extends Map<string, infer T> ? T : never, nodeId: string, error: string) {
        const task = record.task;
        const channel = channelOf(nodeId);
        const node = b.state().nodes.find(item => item.id === nodeId);
        // 本地停止查询时，远端视频可能已经生成或仍在计费。
        const videoPollStopped = node?.type === 'gen-video' && /生成轮询已中断|生成超时（\d+分钟）/.test(error);
        if (videoPollStopped || node?.type === 'gen-3d' || isFlowWebModel(node?.model) || geminiMediaMode(node?.model) || NOT_RETRYABLE.test(error)) {
            task.status = 'failed'; task.error = error; return;
        }
        const failures = (channelFailures.get(channel) || 0) + 1;
        channelFailures.set(channel, failures);
        task.retries = [...(task.retries || []), { nodeId, channel, attempt: failures, error }];
        if (failures >= CHANNEL_FAILURE_LIMIT) {
            task.status = 'failed';
            task.error = `channel_failed: 渠道「${channel}」已连续失败 ${failures} 次，已停止自动重发。最后一次错误：${error}。` +
                '请告诉用户这个渠道暂时不可用，建议在节点上换一个渠道或模型后再生成；不要继续用同一渠道重发。';
            return;
        }
        record.retrying.add(nodeId);
        const resend = async () => {
            try {
                assertScope({ operation: 'task', ...task });
                record.before.set(nodeId, b.task(nodeId).taskId);
                record.observed.delete(nodeId);
                record.nodeStartedAt.set(nodeId, Date.now());
                const result = await b.execute({ requestId: `${task.taskId}:retry-${task.retries!.length}`, action: 'run_generation',
                    payload: { nodeId } }, { assertCurrent: () => assertScope({ operation: 'task', ...task }) });
                if (!result.ok || !(result.submittedNodeIds || []).includes(nodeId)) {
                    task.status = 'failed';
                    task.error = `retry_not_submitted: 第 ${failures} 次失败后自动重发未能提交（${result.error || '未取得提交回执'}）。最初错误：${error}`;
                }
            } catch (retryError) {
                task.status = 'failed';
                task.error = retryError instanceof Error ? retryError.message : String(retryError);
            } finally {
                record.retrying.delete(nodeId);
            }
        };
        chain = chain.then(resend, resend);
    }
    const publicTask = (task: Task) => ({ ok: true, ...task,
        // Internal workflowComplete means dispatched, never expose it as generation completion.
        result: task.result ? { ...task.result, workflowComplete: task.status === 'completed' } : undefined,
        completed: task.status === 'completed' });
    const requestHandler = async (request: ExternalRequest): Promise<Record<string, unknown>> => {
        if (request.operation === 'state') {
            // Only a read may discover an identity. Never replace an explicitly supplied session.
            if (request.projectId && request.documentSessionId === undefined) {
                const current = b.context();
                const documentSessionId = request.projectId === current.projectId ? current.documentSessionId
                    : await b.resolveDocumentSession?.(request.projectId);
                request = { ...request, documentSessionId };
            }
            if (request.projectId !== undefined || request.documentSessionId !== undefined) {
                const { document, live } = await documentFor(request);
                return { ...document.state(), projectId: request.projectId, documentSessionId: request.documentSessionId, ready: true, background: !live };
            }
            const context = b.context();
            if (!context.ready) throw new Error('canvas_not_ready: 前台画布尚未就绪；可传目标 projectId 读取后台画布');
            return { ...b.state(), ...context };
        }
        if (request.operation === 'capabilities') {
            const id = request.payload?.gameToolId;
            if (id !== undefined) return { ok: true, game: id === '' ? canvasGameCatalog : await describeCanvasGameTool(id) };
            return { ok: true, capabilities: { game: canvasGameCatalog, ...b.capabilities() } };
        }
        if (request.operation === 'task') {
            const record = records.get(request.taskId || '');
            if (!record) throw new Error('task_not_found: 任务记录不存在或应用已重启；请检查画布，勿自动重新提交。');
            if (!sameScope(request, record.task)) throw new Error('task_project_mismatch');
            refresh(record);
            return publicTask(record.task);
        }
        assertAuthorized(request);
        if (request.operation === 'psd') {
            if (!b.readPsd) throw new Error('PSD 工坊不可用');
            const result = await b.readPsd(request.documentSessionId!, request.payload || {});
            assertAuthorized(request);
            return result;
        }
        if (request.operation === 'image') {
            const read = async () => {
                const { document } = await documentFor(request);
                if (!request.nodeId || !document.state().nodes.some(node => node.id === request.nodeId)) throw new Error('node_not_found');
                const image = await document.image(request.nodeId, typeof request.maxEdge === 'number' ? request.maxEdge : undefined);
                assertAuthorized(request);
                return { ok: true, nodeId: request.nodeId, ...image };
            };
            const result = imageChain.then(read, read);
            imageChain = result.then(() => {}, () => {});
            return result;
        }
        if (request.operation !== 'action' || !request.action || !request.requestId || request.requestId.length > 160) {
            throw new Error('invalid_request: action 和稳定的 requestId 必填');
        }
        const signature = JSON.stringify([request.projectId, request.documentSessionId, request.expectedVersion, request.action, request.payload || {}]);
        const previous = records.get(request.requestId);
        if (previous) {
            if (previous.signature !== signature) throw new Error('idempotency_conflict: requestId 已用于不同请求');
            refresh(previous); return publicTask(previous.task);
        }
        // Never evict deduplication keys during an application session and silently rerun a generation.
        if (records.size >= 1000) throw new Error('receipt_limit: 本次应用会话请求已达上限，请先确认所有任务后重启');
        const task: Task = { taskId: request.requestId, projectId: request.projectId ?? null,
            documentSessionId: request.documentSessionId!, status: 'queued', submittedNodeIds: [] };
        const record = { signature, task, before: new Map<string, string | null>(), observed: new Map<string, string>(), outputs: new Map<string, string>(),
            nodeStartedAt: new Map<string, number>(), retrying: new Set<string>() };
        records.set(task.taskId, record);
        const execute = async () => {
            try {
                const { document, live } = await documentFor(request);
                const state = document.state();
                if (request.expectedVersion !== undefined && request.expectedVersion !== state.stateVersion) throw new Error('revision_conflict: 画布已修改，请重新读取再操作');
                const payload = resolveCanvasAgentModelSelection(request.action!, request.payload || {}, state);
                if (request.action === 'game_run_tool') {
                    if (!b.generateGameImage) throw new Error('游戏工具不可用');
                    task.status = 'running';
                    const fail = (error: unknown) => {
                        task.status = 'failed';
                        task.error = error instanceof Error ? error.message : String(error);
                    };
                    // Do not hold the canvas write queue during a model call. Reopen the original
                    // document at commit time so switching projects cannot redirect the result.
                    const image: ExternalCanvasDocument['image'] = (id, edge) => {
                        if (live) assertScope(request);
                        else assertAuthorized(request);
                        return document.image(id, edge);
                    };
                    void b.generateGameImage(payload, state, image, () => assertAuthorized(request)).then(output => {
                        const publish = async () => {
                            const target = await documentFor(request);
                            const result = await target.document.execute({ requestId: task.taskId, action: 'create_node',
                                payload: { type: 'input-image', nodeName: output.name, forceNew: true,
                                    ...(output.assetId ? { assetId: output.assetId } : { content: output.url }) } },
                            { assertCurrent: () => target.live ? assertScope(request) : assertAuthorized(request) });
                            if (!result.ok || !result.nodeId) throw new Error(result.error || '游戏图片未写入画布，请勿重复生成');
                            task.result = { ...result, results: [output.info] };
                            refresh(record);
                        };
                        chain = chain.then(publish, publish).catch(fail);
                    }, fail);
                    return;
                }
                if (request.action === 'local_image_upscale') {
                    if (!b.runLocalImageUpscale) throw new Error('本地图像放大桥接不可用');
                    task.status = 'running';
                    const check = () => assertAuthorized(request);
                    void b.runLocalImageUpscale(payload, document, check).then((upscaleResult) => {
                        const finish = async () => {
                            let nodeId: string | undefined;
                            if (payload.writeToCanvas === true && (upscaleResult.assetId || upscaleResult.url)) {
                                const target = await documentFor(request);
                                const created = await target.document.execute({
                                    requestId: `${task.taskId}_node`,
                                    action: 'create_node',
                                    payload: {
                                        type: 'input-image',
                                        nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : '图像放大结果',
                                        forceNew: true,
                                        ...(upscaleResult.assetId ? { assetId: upscaleResult.assetId } : { content: upscaleResult.url }),
                                    },
                                }, { assertCurrent: () => target.live ? assertScope(request) : assertAuthorized(request) });
                                if (created.ok && created.nodeId) nodeId = created.nodeId;
                            }
                            task.result = { ok: true, ...(nodeId ? { nodeId } : {}), results: [upscaleResult] };
                            task.status = 'completed';
                        };
                        chain = chain.then(finish, finish).catch((error: unknown) => {
                            task.status = 'failed';
                            task.error = error instanceof Error ? error.message : String(error);
                        });
                    }, (error: unknown) => {
                        task.status = 'failed';
                        task.error = error instanceof Error ? error.message : String(error);
                    });
                    return;
                }
                if (request.action === 'psd_edit') {
                    if (!b.editPsd) throw new Error('PSD 工坊不可用');
                    task.status = 'running';
                    task.result = await b.editPsd(request.documentSessionId!, payload, task.taskId, document, () => assertAuthorized(request));
                    refresh(record);
                    return;
                }
                if (request.action === 'rename_project') {
                    if (!b.renameProject) throw new Error('画布重命名桥接不可用');
                    const name = String(payload.name || payload.projectName || '').trim().slice(0, 80);
                    if (!name) throw new Error('invalid_project_name: 请提供画布名称（name）');
                    const onlyIfUntitled = payload.onlyIfUntitled === true;
                    const targetProjectId = request.projectId ?? state.projectId ?? b.context().projectId ?? null;
                    task.status = 'running';
                    const renameResult = await b.renameProject(targetProjectId, name, { onlyIfUntitled }, () => assertAuthorized(request));
                    task.result = { ok: true, results: [renameResult] };
                    task.status = 'completed';
                    return;
                }
                assertTrackedGeneration(request.action!, request.payload || {}, state, b.task);
                if (!live) assertBackgroundAction(request.action!, request.payload || {}, state);
                let executablePayload: Record<string, unknown> = payload;
                const targetProjectId = request.projectId ?? state.projectId ?? b.context().projectId ?? null;
                let batchRenameResults: Array<Record<string, unknown>> = [];
                let handledRenameInBatch = false;
                if (request.action === 'batch_actions' && Array.isArray(payload.actions)) {
                    const renameSteps: Array<Record<string, unknown>> = [];
                    const remainingSteps: unknown[] = [];
                    for (const step of payload.actions) {
                        if (step && typeof step === 'object' && !Array.isArray(step) && (step as Record<string, unknown>).action === 'rename_project') {
                            renameSteps.push(step as Record<string, unknown>);
                        } else {
                            remainingSteps.push(step);
                        }
                    }
                    if (renameSteps.length > 0) {
                        if (!b.renameProject) throw new Error('画布重命名桥接不可用');
                        task.status = 'running';
                        for (const step of renameSteps) {
                            const stepPayload = (step.payload && typeof step.payload === 'object' && !Array.isArray(step.payload))
                                ? (step.payload as Record<string, unknown>)
                                : step;
                            const stepName = String(stepPayload.name || stepPayload.projectName || '').trim().slice(0, 80);
                            if (!stepName) throw new Error('invalid_project_name: 请提供画布名称（name）');
                            const onlyIfUntitled = stepPayload.onlyIfUntitled === true;
                            const res = await b.renameProject(targetProjectId, stepName, { onlyIfUntitled }, () => assertAuthorized(request));
                            batchRenameResults.push(res);
                            handledRenameInBatch = true;
                        }
                        if (remainingSteps.length === 0) {
                            task.result = { ok: true, results: batchRenameResults };
                            task.status = 'completed';
                            return;
                        }
                        executablePayload = { ...payload, actions: remainingSteps };
                    }
                }
                if (b.renameProject && isCanvasAutoNameAction(request.action) && isUntitledCanvasName(state.projectName) && !handledRenameInBatch) {
                    const autoName = inferCharacterNameFromCanvasAction(request.action!, executablePayload);
                    if (autoName) {
                        try {
                            await b.renameProject(targetProjectId, autoName, { onlyIfUntitled: true }, () => assertAuthorized(request));
                        } catch (renameError) {
                            console.warn('[CanvasMCP] 自动重命名未命名画布失败:', renameError);
                        }
                    }
                }
                if ('_autoProjectName' in executablePayload) {
                    const { _autoProjectName: _ignored, ...cleaned } = executablePayload;
                    executablePayload = cleaned;
                }
                for (const node of state.nodes) {
                    record.before.set(node.id, b.task(node.id).taskId);
                    const output = live && COMPONENT_RUN_NODE_TYPES.has(node.type) ? b.componentOutput?.(node.id) : null;
                    if (output != null) record.outputs.set(node.id, output);
                }
                task.status = 'running';
                task.startedAt = Date.now();
                task.result = await document.execute({ requestId: request.requestId, action: request.action!, payload: executablePayload },
                    { assertCurrent: () => live ? assertScope(request) : assertAuthorized(request) });
                if (batchRenameResults.length > 0 && task.result) {
                    task.result = {
                        ...task.result,
                        results: [...batchRenameResults, ...(task.result.results || [])],
                    };
                }
                task.submittedNodeIds = task.result.submittedNodeIds || [];
                if (['run_generation', 'execute_node', 'gen_image', 'create_image_series'].includes(request.action!) && task.result.ok && !task.submittedNodeIds.length) {
                    task.result = { ...task.result, ok: false, error: 'generation_not_submitted: 未取得生成提交回执，请检查节点状态' };
                }
                refresh(record);
            } catch (error) {
                task.status = 'failed'; task.error = error instanceof Error ? error.message : String(error);
            }
        };
        chain = chain.then(execute, execute);
        return publicTask(task);
    };
    const hasRunningTasks = () => {
        for (const record of records.values()) {
            if (record.task.status === 'queued' || record.task.status === 'running') return true;
        }
        return false;
    };
    return Object.assign(requestHandler, {
        poll: () => { for (const record of records.values()) refresh(record); },
        hasRunningTasks,
    });
}

import { describe, expect, it, vi } from 'vitest';
import { createCanvasExternalRuntime, type ExternalRequest } from '../canvasAgent/canvasExternalRuntime';
import type { NodeRuntimeTaskSnapshot } from '../../stores/taskRuntimeStore';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';

function setup(generateGameImage?: Parameters<typeof createCanvasExternalRuntime>[0]['generateGameImage']) {
    const context = { projectId: 'p', documentSessionId: 'session', ready: true };
    let task: NodeRuntimeTaskSnapshot = { taskId: 'old-task', status: 'completed', progress: 100, activeCount: 0 };
    const state = { projectId: 'p', stateVersion: 4, nodes: [{ id: 'n', type: 'gen-image' }] } as SafeCanvasAgentState;
    const execute = vi.fn(async (): Promise<CanvasAgentExecuteResult> => ({ ok: true, nodeId: 'n', submittedNodeIds: ['n'], workflowComplete: true }));
    const backgroundTask = vi.fn<NonNullable<Parameters<typeof createCanvasExternalRuntime>[0]['backgroundTask']>>(() => undefined);
    const image = vi.fn(async () => ({ data: 'cGl4ZWxz', mimeType: 'image/png' }));
    const handler = createCanvasExternalRuntime({ context: () => context, state: () => state,
        capabilities: () => ({}), execute, task: () => task, hasOutput: () => true, backgroundTask, image, generateGameImage });
    const request: ExternalRequest = { operation: 'action', projectId: 'p', documentSessionId: 'session',
        requestId: 'request-1', action: 'run_generation', payload: { nodeId: 'n' } };
    const read = () => handler({ ...request, operation: 'task', taskId: 'request-1' });
    const drain = () => new Promise(resolve => setTimeout(resolve, 0));
    return { context, state, execute, handler, request, read, drain, image, backgroundTask,
        setTask: (value: Partial<NodeRuntimeTaskSnapshot>) => { task = { ...task, ...value }; } };
}

describe('external canvas protocol', () => {
    it('exposes the game catalog and per-tool rules on the read-only capability route', async () => {
        const s = setup();
        expect(await s.handler({ operation: 'capabilities' })).toMatchObject({ capabilities: { game: { tools: expect.any(Array) } } });
        expect(await s.handler({ operation: 'capabilities', payload: { gameToolId: 'starter-character' } }))
            .toMatchObject({ game: { defaults: { size: 64 }, runnable: true } });
        await expect(s.handler({ operation: 'capabilities', payload: { gameToolId: 'terrain-editor' } })).rejects.toThrow('unsupported_game_tool');
        expect(s.execute).not.toHaveBeenCalled();
    });
    it('runs the game model once outside the write queue and publishes only to the original project', async () => {
        const { context, state, execute, request, image, drain } = setup();
        const scope = { projectId: context.projectId, documentSessionId: context.documentSessionId };
        const saved = vi.fn(async () => ({ ok: true, nodeId: 'new-role' }));
        let finish!: () => void;
        const generation = vi.fn(async () => {
            await new Promise<void>(resolve => { finish = resolve; });
            return { name: '角色', assetId: 'stored-id', url: 'blob:preview', info: { width: 48 } };
        });
        const handler = createCanvasExternalRuntime({
            context: () => context, state: () => state, capabilities: () => ({}), image, execute, generateGameImage: generation,
            backgroundScope: req => req.projectId === scope.projectId && req.documentSessionId === scope.documentSessionId,
            backgroundDocument: async () => ({ state: () => state, image, execute: saved }),
            task: () => ({ taskId: null, status: 'idle', progress: 0, activeCount: 0 }), hasOutput: () => false,
        });
        const command = { ...request, action: 'game_run_tool', payload: { toolId: 'starter-character' } };
        expect(await handler(command)).toMatchObject({ status: 'queued', completed: false });
        await drain();
        expect(await handler(command)).toMatchObject({ status: 'running', completed: false });
        await handler({ ...request, requestId: 'another', action: 'write_text' });
        await drain();
        expect(execute).toHaveBeenCalledOnce();
        context.projectId = 'other'; context.documentSessionId = 'other-session';
        finish(); await drain();
        const result = await handler({ operation: 'task', taskId: command.requestId, ...scope });
        expect(result).toMatchObject({ status: 'completed', completed: true, result: { nodeId: 'new-role', results: [{ width: 48 }] } });
        expect(saved).toHaveBeenCalledWith(expect.objectContaining({ action: 'create_node',
            payload: { type: 'input-image', nodeName: '角色', forceNew: true, assetId: 'stored-id' } }), expect.anything());
        expect(JSON.stringify(result)).not.toContain('stored-id');
        await handler(command);
        expect(execute).toHaveBeenCalledOnce();
        expect(generation).toHaveBeenCalledOnce();
        expect(saved).toHaveBeenCalledOnce();
    });
    it('does not retry a failed game task or mark a missing canvas result as completed', async () => {
        const generation = vi.fn().mockRejectedValueOnce(new Error('空帧')).mockResolvedValue({ name: '动作', url: 'https://example.test/atlas.png', info: {} });
        const s = setup(generation);
        const command = { ...s.request, action: 'game_run_tool' };
        await s.handler(command); await s.drain();
        expect(await s.handler(command)).toMatchObject({ status: 'failed', error: '空帧', completed: false });
        expect(generation).toHaveBeenCalledOnce();
        expect(s.execute).not.toHaveBeenCalled();
        s.execute.mockResolvedValue({ ok: true });
        await s.handler({ ...command, requestId: 'second' }); await s.drain();
        expect(await s.handler({ ...s.request, operation: 'task', taskId: 'second' }))
            .toMatchObject({ status: 'failed', completed: false, error: expect.stringContaining('未写入') });
        expect(generation).toHaveBeenCalledTimes(2);
    });
    it('enforces the requested channel before dispatching any batch changes', async () => {
        const s = setup();
        s.state.visibleModels = [{ id: 'gpt-image-2.6-flare-official', modelName: 'gpt-image-2.6-flare',
            type: 'Image', provider: 'GPT Image 2.6 Flare · OpenAI', channel: 'openai', channelLabel: 'OpenAI' }];
        await s.handler({ ...s.request, action: 'batch_actions', payload: { actions: [
            { action: 'create_node', payload: { type: 'gen-image', model: 'gpt-image-2.6-flare', channel: 'openai' } },
            { action: 'create_node', payload: { type: 'gen-image', model: 'gpt-image-2.6-flare', channel: 'soonstudio' } },
        ] } });
        await s.drain();
        expect(await s.read()).toMatchObject({ status: 'failed', error: expect.stringContaining('model_channel_mismatch') });
        expect(s.execute).not.toHaveBeenCalled();
        await s.handler({ ...s.request, requestId: 'correct-channel', payload: { nodeId: 'n', model: 'gpt-image-2.6-flare', channel: 'openai' } });
        await s.drain();
        expect(s.execute).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ model: 'gpt-image-2.6-flare-official' }) }), expect.anything());
    });
    it('serializes image reads and continues the queue after a decode failure', async () => {
        const s = setup();
        let fail!: (reason: Error) => void;
        s.image.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
        const request = { ...s.request, operation: 'image' as const, nodeId: 'n' };
        const first = s.handler(request);
        const rejected = expect(first).rejects.toThrow('image_decode_failed');
        const second = s.handler(request);
        await s.drain();
        expect(s.image).toHaveBeenCalledOnce();
        fail(new Error('image_decode_failed'));
        await rejected;
        expect(await second).toMatchObject({ ok: true, mimeType: 'image/png' });
        expect(s.image).toHaveBeenCalledTimes(2);
    });
    it('does not equate accepted, dispatched, or an old completed image with completion', async () => {
        const s = setup();
        expect(await s.handler(s.request)).toMatchObject({ status: 'queued', completed: false });
        await s.drain();
        expect(await s.read()).toMatchObject({ status: 'running', completed: false, result: { workflowComplete: false } });
        s.setTask({ taskId: 'new-task', status: 'generating', activeCount: 1 });
        expect(await s.read()).toMatchObject({ status: 'running' });
        s.setTask({ status: 'completed', activeCount: 0 });
        expect(await s.read()).toMatchObject({ status: 'completed', completed: true });
    });
    it('tracks a 3D generation until the new task completes', async () => {
        const s = setup();
        s.state.nodes[0].type = 'gen-3d';
        expect(await s.handler(s.request)).toMatchObject({ status: 'queued' });
        await s.drain();
        expect(await s.read()).toMatchObject({ status: 'running', completed: false });
        s.setTask({ taskId: 'mesh-task', status: 'completed', activeCount: 0 });
        expect(await s.read()).toMatchObject({ status: 'completed', completed: true });
    });
    it('does not resubmit a failed 3D generation after an ambiguous provider timeout', async () => {
        const s = setup();
        s.state.nodes[0].type = 'gen-3d';
        await s.handler(s.request);
        await s.drain();
        s.setTask({ taskId: 'mesh-task', status: 'failed', errorMsg: 'timeout' });
        expect(await s.read()).toMatchObject({ status: 'failed', error: 'timeout' });
        await s.handler(s.request);
        expect(s.execute).toHaveBeenCalledOnce();
    });
    it('reports provider failures', async () => {
        const s = setup(); await s.handler(s.request); await s.drain();
        s.setTask({ taskId: 'new-task', status: 'failed', errorMsg: 'provider rejected: 内容审核未通过' });
        expect(await s.read()).toMatchObject({ status: 'failed', error: 'provider rejected: 内容审核未通过', completed: false });
    });
    it('waits for submitted outputs but never marks a partially failed batch completed', async () => {
        const s = setup();
        s.execute.mockResolvedValue({ ok: false, partial: true, submittedNodeIds: ['n'], error: 'second step rejected' });
        await s.handler({ ...s.request, action: 'batch_actions', payload: { actions: [{ action: 'run_generation', nodeId: 'n' }] } });
        await s.drain();
        s.setTask({ taskId: 'new-task', status: 'generating' });
        expect(await s.read()).toMatchObject({ status: 'running', completed: false });
        s.setTask({ status: 'completed' });
        expect(await s.read()).toMatchObject({ status: 'failed', completed: false, error: 'second step rejected' });
    });
    it('deduplicates concurrent retries, and rejects reuse with different arguments', async () => {
        const s = setup(); await Promise.all([s.handler(s.request), s.handler(s.request)]); await s.drain();
        expect(s.execute).toHaveBeenCalledTimes(1);
        await expect(s.handler({ ...s.request, payload: { nodeId: 'other' } })).rejects.toThrow('idempotency_conflict');
    });
    it('rejects the wrong project and even a reopened session of the same project', async () => {
        const s = setup();
        await expect(s.handler({ ...s.request, projectId: 'other' })).rejects.toThrow('project_mismatch');
        await expect(s.handler({ ...s.request, documentSessionId: 'old-session' })).rejects.toThrow('project_mismatch');
        expect(s.execute).not.toHaveBeenCalled();
    });
    it('rechecks the project before dispatching queued mutations', async () => {
        const s = setup();
        let release!: (value: CanvasAgentExecuteResult) => void;
        s.execute.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        await s.handler(s.request); await s.drain();
        await s.handler({ ...s.request, requestId: 'queued-request', action: 'write_text' });
        expect(s.execute).toHaveBeenCalledTimes(1);
        s.context.documentSessionId = 'new-session';
        const options = (s.execute.mock.calls[0] as unknown as [unknown, { assertCurrent: () => void }])[1];
        expect(options.assertCurrent).toThrow('project_mismatch');
        release({ ok: true }); await s.drain();
        expect(s.execute).toHaveBeenCalledTimes(1);
        expect(await s.read()).toMatchObject({ status: 'failed', completed: false });
        await expect(s.handler({ ...s.request, operation: 'task', taskId: 'request-1',
            documentSessionId: 'new-session' })).rejects.toThrow('task_project_mismatch');
    });
    it('keeps the original receipt readable while another canvas accepts new work', async () => {
        const s = setup();
        await s.handler(s.request); await s.drain();
        s.setTask({ taskId: 'generation-a', status: 'generating' });
        s.handler.poll();
        s.context.projectId = 'p2'; s.context.documentSessionId = 'session-2';
        s.backgroundTask.mockReturnValue({ status: 'running' });
        expect(await s.read()).toMatchObject({ status: 'running', completed: false });
        await expect(s.handler(s.request)).rejects.toThrow('project_mismatch');
        await expect(s.handler({ ...s.request, operation: 'task', taskId: 'request-1',
            projectId: 'p2', documentSessionId: 'session-2' })).rejects.toThrow('task_project_mismatch');

        s.setTask({ taskId: 'generation-b-before', status: 'idle' });
        await s.handler({ ...s.request, projectId: 'p2', documentSessionId: 'session-2', requestId: 'request-2' });
        await s.drain();
        expect(s.execute).toHaveBeenCalledTimes(2);
        s.backgroundTask.mockReturnValue({ status: 'completed', taskId: 'generation-a' });
        expect(await s.read()).toMatchObject({ status: 'completed', completed: true });
    });
    it('reads and dispatches follow-up work to the original project while another canvas stays open', async () => {
        const foreground = vi.fn();
        const background = vi.fn(async () => ({ ok: true, submittedNodeIds: ['source-a'] }));
        const image = vi.fn(async () => ({ data: 'aW1hZ2U=', mimeType: 'image/png' }));
        const scope = { projectId: 'a', documentSessionId: 'session-a' };
        const document = vi.fn(async (_projectId: string) => ({
            state: () => ({ projectId: 'a', stateVersion: 3, nodes: [{ id: 'source-a', type: 'gen-image' }],
                visibleModels: [{ id: 'gpt-image-2.6-flare-official', modelName: 'gpt-image-2.6-flare', type: 'Image',
                    provider: 'GPT Image 2.6 Flare · OpenAI', channel: 'openai' }] }) as SafeCanvasAgentState,
            execute: background, image,
        }));
        const handler = createCanvasExternalRuntime({
            context: () => ({ projectId: 'b', documentSessionId: 'session-b', ready: true }),
            state: () => ({ projectId: 'b', stateVersion: 7, nodes: [] }) as unknown as SafeCanvasAgentState,
            capabilities: () => ({}), execute: foreground, image: foreground,
            backgroundScope: request => request.projectId === scope.projectId && request.documentSessionId === scope.documentSessionId,
            backgroundDocument: document,
            task: () => ({ taskId: null, status: 'idle', progress: 0, activeCount: 0 }), hasOutput: () => false,
            backgroundTask: () => ({ status: 'running' }),
        });
        expect(await handler({ operation: 'state' })).toMatchObject({ projectId: 'b' });
        expect(await handler({ operation: 'state', ...scope })).toMatchObject({ projectId: 'a', stateVersion: 3, background: true });
        expect(await handler({ operation: 'image', ...scope, nodeId: 'source-a' })).toMatchObject({ mimeType: 'image/png' });
        await expect(handler({ operation: 'image', ...scope, documentSessionId: 'wrong', nodeId: 'source-a' })).rejects.toThrow('project_mismatch');
        const command = { operation: 'action' as const, ...scope, requestId: 'follow-up-a', expectedVersion: 3,
            action: 'run_generation', payload: { nodeId: 'source-a', model: 'gpt-image-2.6-flare', channel: 'openai' } };
        await handler(command);
        await handler(command);
        await vi.waitFor(() => expect(background).toHaveBeenCalledOnce());
        expect(background).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ model: 'gpt-image-2.6-flare-official' }) }), expect.anything());
        expect(await handler({ operation: 'task', ...scope, taskId: 'follow-up-a' })).toMatchObject({ status: 'running', completed: false });
        expect(foreground).not.toHaveBeenCalled();
        expect(document.mock.calls.every(args => args[0] === 'a')).toBe(true);
    });
    it('returns a background failure without resending it on another canvas', async () => {
        const s = setup(); await s.handler(s.request); await s.drain();
        s.context.projectId = 'p2'; s.context.documentSessionId = 'session-2';
        s.backgroundTask.mockReturnValue({ status: 'failed', taskId: 'generation-a', error: 'upstream unavailable' });
        expect(await s.read()).toMatchObject({ status: 'failed', error: 'upstream unavailable', completed: false });
        expect(s.execute).toHaveBeenCalledOnce();
    });
    it('serializes mutations and rejects stale revisions at execution time', async () => {
        const s = setup(); s.state.stateVersion = 5;
        await s.handler({ ...s.request, expectedVersion: 4 }); await s.drain();
        expect(await s.read()).toMatchObject({ status: 'failed', completed: false });
        expect(s.execute).not.toHaveBeenCalled();
    });
    it('requires an existing node and rechecks scope after asynchronous image loading', async () => {
        const s = setup();
        await expect(s.handler({ ...s.request, operation: 'image', nodeId: 'missing' })).rejects.toThrow('node_not_found');
        s.image.mockImplementation(async () => { s.context.projectId = 'other'; return { data: 'cGl4ZWxz', mimeType: 'image/png' }; });
        await expect(s.handler({ ...s.request, operation: 'image', nodeId: 'n' })).rejects.toThrow('project_mismatch');
    });
    it('does not claim another generation that replaced this task', async () => {
        const s = setup(); await s.handler(s.request); await s.drain();
        s.setTask({ taskId: 'new-task', status: 'generating' }); s.handler.poll();
        s.setTask({ taskId: 'another-task', status: 'completed' });
        expect(await s.read()).toMatchObject({ status: 'failed', completed: false });
    });
    it('completes non-generation actions from the real executor receipt', async () => {
        const s = setup(); s.execute.mockResolvedValue({ ok: true, nodeId: 'n', submittedNodeIds: [], workflowComplete: true });
        await s.handler({ ...s.request, action: 'write_text' }); await s.drain();
        expect(await s.read()).toMatchObject({ status: 'completed', completed: true });
    });
    it('rejects successful-looking generation acknowledgements without submission IDs', async () => {
        const s = setup(); s.execute.mockResolvedValue({ ok: true });
        await s.handler(s.request); await s.drain();
        expect(await s.read()).toMatchObject({ status: 'failed', completed: false });
    });
    it('rejects unsupported batch actions before any mutation', async () => {
        const s = setup();
        await s.handler({ ...s.request, action: 'batch_actions', payload: { actions: [
            { action: 'write_text', text: 'draft' }, { action: 'made_up_tool' },
        ] } }); await s.drain();
        expect(await s.read()).toMatchObject({ status: 'failed', error: 'unsupported_action: made_up_tool' });
        expect(s.execute).not.toHaveBeenCalled();
    });
    it('resends an upstream failure at once on the same node and completes from the retry', async () => {
        const s = setup(); await s.handler(s.request); await s.drain();
        s.setTask({ taskId: 'first-try', status: 'failed', errorMsg: '请求上游服务器失败，请稍后重试' });
        expect(await s.read()).toMatchObject({ status: 'running', completed: false });
        await s.drain();
        expect(s.execute).toHaveBeenCalledTimes(2);
        expect(s.execute).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'run_generation', payload: { nodeId: 'n' } }), expect.anything());
        // The old failed task must not count against the resend.
        expect(await s.read()).toMatchObject({ status: 'running' });
        s.setTask({ taskId: 'second-try', status: 'generating' });
        expect(await s.read()).toMatchObject({ status: 'running' });
        s.setTask({ status: 'completed' });
        expect(await s.read()).toMatchObject({ status: 'completed', completed: true, retries: [expect.objectContaining({ attempt: 1 })] });
    });
    it('stops after three consecutive failures on one channel and asks to switch channel', async () => {
        const s = setup(); await s.handler(s.request); await s.drain();
        for (const taskId of ['try-1', 'try-2']) {
            s.setTask({ taskId, status: 'failed', errorMsg: '请求上游服务器失败' });
            await s.read(); await s.drain();
        }
        s.setTask({ taskId: 'try-3', status: 'failed', errorMsg: '请求上游服务器失败' });
        const result = await s.read();
        expect(result).toMatchObject({ status: 'failed', completed: false });
        expect(String(result.error)).toMatch(/^channel_failed: .*连续失败 3 次.*换一个渠道/);
        expect(s.execute).toHaveBeenCalledTimes(3);
    });
    it.each([
        '生成轮询已中断（页面重载或会话丢失），请点刷新或重新发送',
        '生成超时（45分钟）',
    ])('does not resubmit a paid video after %s', async (errorMsg) => {
        const s = setup();
        s.state.nodes[0] = { ...s.state.nodes[0], type: 'gen-video', model: 'happywan-metaso' };
        await s.handler(s.request); await s.drain();
        s.setTask({ taskId: 'paid-video', status: 'failed', errorMsg });
        expect(await s.read()).toMatchObject({ status: 'failed', completed: false, error: errorMsg });
        await s.drain();
        expect(s.execute).toHaveBeenCalledTimes(1);
    });
    it('does not resend failures that another attempt cannot fix', async () => {
        const s = setup(); await s.handler(s.request); await s.drain();
        s.setTask({ taskId: 'first-try', status: 'failed', errorMsg: '账户余额不足' });
        expect(await s.read()).toMatchObject({ status: 'failed', error: '账户余额不足' });
        await s.drain();
        expect(s.execute).toHaveBeenCalledTimes(1);
    });
});

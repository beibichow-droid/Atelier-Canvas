import { describe, expect, it, vi } from 'vitest';
import { executeCanvasNode, dispatchCanvasGenerationRequest } from '../generation/executeCanvasNode';
import { createProductionGenerationDispatch } from '../generation/productionGenerationDispatch';
import { generationDispatchRuntime, generationGate } from './generationDispatchTestRuntime';

describe('canvas generation dispatch domain', () => {
    it('does not overwrite unrendered Agent nodes or force a React publish before provider dispatch', async () => {
        const { b, job } = generationDispatchRuntime();
        const live = b.nodesRef.current;
        // During a batched Agent command (or a drag), React has not received these nodes yet.
        b.setNodes = vi.fn((update) => {
            b.nodesRef.current = typeof update === 'function' ? update([]) : update;
        });
        b.generate = vi.fn(async () => {
            expect(b.nodesRef.current).toBe(live);
            expect(b.nodesRef.current.find((node) => node.id === job.nodeId)).toBe(live[0]);
        });
        await createProductionGenerationDispatch(() => b).dispatch(job);
        expect(b.generate).toHaveBeenCalledOnce();
        expect(b.setNodes).not.toHaveBeenCalled();
        expect(b.nodesRef.current).toBe(live);
    });
    it.each(['gen-image', 'gen-video', 'motion-control', 'generate-character-image', 'generate-scene-image',
        'generate-character-video', 'generate-scene-video', 'gen-music', 'gen-speech'])('keeps %s group playback settings and clears the shared preview', async (type) => {
        const { b } = generationDispatchRuntime(); b.nodesRef.current[0].type = type;
        b.preferencesRef.current = { auto: false, mediaType: 'image', modelId: 'different-model', resolution: '2K' };
        await executeCanvasNode('node', b);
        expect(b.generate).toHaveBeenCalledWith(expect.objectContaining({ type, settings: {
            model: 'gemini-3.1-flash-image-preview', resolution: '4K', _autoCreatedPreviewId: undefined,
        } }));
    });
    it('video group-play clears the waiting gate while preserving model and other settings', async () => {
        const { b } = generationDispatchRuntime();
        b.nodesRef.current[0] = { ...b.nodesRef.current[0], type: 'gen-video',
            settings: { _agentAwaitUserPlay: true, model: 'video-model', turbo: true } };
        await executeCanvasNode('node', b);
        expect(b.nodesRef.current[0].settings?._agentAwaitUserPlay).toBe(false);
        expect(b.generate).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({
            _agentAwaitUserPlay: false, model: 'video-model', turbo: true,
        }) }));
    });
    it.each(['text-node', 'custom-agent'])('triggers %s through existing settings without media generation', async (type) => {
        const { b } = generationDispatchRuntime(); b.nodesRef.current[0].type = type;
        await executeCanvasNode('node', b);
        expect(b.nodesRef.current[0].settings?._executeTrigger).toEqual(expect.any(Number));
        expect(b.generate).not.toHaveBeenCalled();
    });
    it('guards delayed React updaters against project switching', async () => {
        const { b } = generationDispatchRuntime(); b.nodesRef.current[0].type = 'text-node';
        const callbacks: any[] = []; b.setNodes = (callback) => { callbacks.push(callback); };
        await executeCanvasNode('node', b); b.document.commit('b', false);
        const next = [{ ...b.nodesRef.current[0], content: 'new project' }];
        expect(callbacks[0](next)).toBe(next);
    });
    it('retains unsupported/missing-node no-op behavior', async () => {
        const { b } = generationDispatchRuntime(); b.nodesRef.current[0].type = 'preview';
        await executeCanvasNode('node', b); await executeCanvasNode('missing', b);
        expect(b.generate).not.toHaveBeenCalled(); expect(b.report).toHaveBeenCalledTimes(2);
    });
    it('accepts a not-yet-committed annotation node and contains generator rejection', async () => {
        const { b } = generationDispatchRuntime(); const node = { ...b.nodesRef.current[0], id: 'new' };
        vi.mocked(b.generate).mockRejectedValue(new Error('offline'));
        await dispatchCanvasGenerationRequest(node, b);
        expect(b.generate).toHaveBeenCalledWith(node); expect(b.noteStarted).toHaveBeenCalledWith('new');
        expect(b.report).toHaveBeenCalledWith('[CanvasNodeGenerate]', expect.objectContaining({ message: 'offline' }));
    });
    it.each(['foreign', 'missing', 'loading'])('rejects %s queued work without changing nodes or visuals', async (kind) => {
        const { b, job } = generationDispatchRuntime();
        if (kind === 'foreign') job.projectId = 'b';
        if (kind === 'missing') job.nodeId = 'missing';
        if (kind === 'loading') b.document.commit('project-a', true);
        await expect(createProductionGenerationDispatch(() => b).dispatch(job)).rejects.toThrow();
        expect(b.generate).not.toHaveBeenCalled(); expect(b.visual).not.toHaveBeenCalled();
        expect(b.setNodes).not.toHaveBeenCalled(); expect(b.dispatchRef.current.size).toBe(0);
    });
    it('reads fresh refs, preserves exact Recipe 4K settings and does not overwrite other nodes', async () => {
        const { b, job } = generationDispatchRuntime();
        b.nodesRef.current[0].settings!._recipeExactSettings = true;
        b.preferencesRef.current = { auto: false, mediaType: 'image', resolution: '2K', modelId: 'different' };
        const other = { ...b.nodesRef.current[0], id: 'other' }; b.nodesRef.current.push(other);
        await createProductionGenerationDispatch(() => b).dispatch(job);
        expect(b.generate).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({
            model: 'gemini-3.1-flash-image-preview', resolution: '4K', _recipeExactSettings: true, _autoCreatedPreviewId: undefined,
        }) }));
        expect(b.setNodes).not.toHaveBeenCalled();
        expect(b.nodesRef.current[1]).toBe(other); expect(b.dispatchRef.current.size).toBe(0);
    });
    it('skips queue generate when the node still has no prompt', async () => {
        const { b, job } = generationDispatchRuntime();
        b.nodesRef.current[0].prompt = '';
        b.nodesRef.current[0].settings = { ...(b.nodesRef.current[0].settings || {}), text: '' };
        await expect(createProductionGenerationDispatch(() => b).dispatch(job)).rejects.toThrow('提示词未就绪');
        expect(b.generate).not.toHaveBeenCalled();
        expect(b.visual).not.toHaveBeenCalled();
    });
    it('skips queue generate when the agent already dispatched the same node', async () => {
        const { b, job } = generationDispatchRuntime();
        b.dispatchRef.current.add('node');
        await createProductionGenerationDispatch(() => b).dispatch(job);
        expect(b.generate).not.toHaveBeenCalled();
    });

    it('applies Chat preferences for non-Recipe queue dispatch', async () => {
        const { b, job } = generationDispatchRuntime();
        b.preferencesRef.current = { auto: false, mediaType: 'image', resolution: '2K' };
        await createProductionGenerationDispatch(() => b).dispatch(job);
        expect(b.generate).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({ resolution: '2K' }) }));
    });
    it('old completion cannot remove a new project dispatch marker with the same node ID', async () => {
        const { b, job } = generationDispatchRuntime(), first = generationGate(), second = generationGate();
        vi.mocked(b.generate).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const queue = createProductionGenerationDispatch(() => b);
        const old = queue.dispatch(job);
        b.document.commit('b', false); queue.reset();
        expect(b.dispatchRef.current.has('node')).toBe(false);
        const next = queue.dispatch({ ...job, projectId: 'b', id: 'new-job' });
        first.resolve(); await old; expect(b.dispatchRef.current.has('node')).toBe(true);
        second.resolve(); await next; expect(b.dispatchRef.current.has('node')).toBe(false);
    });
    it('keeps the marker until all same-session dispatches settle and propagates errors to the queue', async () => {
        const { b, job } = generationDispatchRuntime(), first = generationGate(), second = generationGate();
        vi.mocked(b.generate).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const queue = createProductionGenerationDispatch(() => b);
        const a = queue.dispatch(job), c = queue.dispatch({ ...job, id: 'second' });
        first.resolve(); await a; expect(b.dispatchRef.current.has('node')).toBe(true);
        const rejected = expect(c).rejects.toThrow('failed'); second.reject(new Error('failed')); await rejected;
        expect(b.dispatchRef.current.size).toBe(0);
    });
});

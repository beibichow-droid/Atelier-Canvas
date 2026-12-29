import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCanvasExternalRuntime } from './canvasExternalRuntime';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('unopened canvas connections', () => {
    it('restores the copied scope after restart and discovers a never-opened project without touching the foreground', async () => {
        const storage = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value) });
        const previous = await import('./canvasAgentDocumentSession');
        const copiedSession = previous.stableDocumentSessionId('saved-a');
        vi.resetModules(); // No in-memory record of ever opening A in this app session.
        const { stableDocumentSessionId, matchesCanvasDocumentSession } = await import('./canvasAgentDocumentSession');
        const foreground = vi.fn();
        const execute = vi.fn(async () => ({ ok: true, submittedNodeIds: ['image-a'] }));
        const image = vi.fn(async () => ({ data: 'aW1hZ2U=', mimeType: 'image/png' }));
        const resolveDocumentSession = vi.fn(async (id: string) => {
            if (!['saved-a', 'new-c'].includes(id)) throw new Error('project_not_found');
            return stableDocumentSessionId(id);
        });
        let finished = false;
        const handler = createCanvasExternalRuntime({
            // No ready foreground canvas is necessary for an explicit background request.
            context: () => ({ projectId: null, documentSessionId: 'home', ready: false }),
            state: foreground, execute: foreground, image: foreground, capabilities: () => ({}),
            backgroundScope: request => matchesCanvasDocumentSession(request.projectId, request.documentSessionId),
            resolveDocumentSession,
            backgroundDocument: async projectId => ({
                state: () => ({ projectId, stateVersion: 1, nodes: [{ id: 'image-a', type: 'gen-image' }] }) as SafeCanvasAgentState,
                execute, image,
            }),
            task: () => ({ taskId: null, status: 'idle', progress: 0, activeCount: 0 }), hasOutput: () => false,
            backgroundTask: () => ({ status: finished ? 'completed' : 'running', taskId: 'provider-a' }),
        });
        const scope = { projectId: 'saved-a', documentSessionId: copiedSession };
        expect(await handler({ operation: 'state', ...scope })).toMatchObject({ ...scope, background: true, ready: true });
        expect(resolveDocumentSession).not.toHaveBeenCalled();
        expect(await handler({ operation: 'image', ...scope, nodeId: 'image-a' })).toMatchObject({ data: 'aW1hZ2U=' });
        const command = { operation: 'action' as const, ...scope, requestId: 'unopened-a', action: 'run_generation', payload: { nodeId: 'image-a' } };
        await handler(command); await handler(command);
        await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce());
        expect(await handler({ operation: 'task', ...scope, taskId: command.requestId })).toMatchObject({ completed: false });
        finished = true;
        expect(await handler({ operation: 'task', ...scope, taskId: command.requestId })).toMatchObject({ completed: true });

        const firstRead = await handler({ operation: 'state', projectId: 'new-c' });
        expect(firstRead).toMatchObject({ projectId: 'new-c', background: true, documentSessionId: expect.any(String) });
        expect(await handler({ operation: 'state', projectId: 'new-c' })).toEqual(firstRead);
        await expect(handler({ operation: 'state', ...scope, documentSessionId: 'wrong' })).rejects.toThrow('project_mismatch');
        await expect(handler({ operation: 'state', projectId: 'missing' })).rejects.toThrow('project_not_found');
        await expect(handler({ ...command, documentSessionId: undefined, requestId: 'unscoped' })).rejects.toThrow('project_mismatch');
        expect(foreground).not.toHaveBeenCalled();
        expect(execute).toHaveBeenCalledOnce();
    });

    it('keeps identities stable if browser storage is unavailable, without accepting unknown sessions', async () => {
        vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
        const { stableDocumentSessionId, matchesCanvasDocumentSession } = await import('./canvasAgentDocumentSession');
        expect(matchesCanvasDocumentSession('unknown', 'invented')).toBe(false);
        const id = stableDocumentSessionId('saved-a');
        expect(stableDocumentSessionId('saved-a')).toBe(id);
        expect(matchesCanvasDocumentSession('saved-a', id)).toBe(true);
        expect(matchesCanvasDocumentSession('saved-b', id)).toBe(false);
    });
});

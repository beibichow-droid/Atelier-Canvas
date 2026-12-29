import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    requestAgentRuntimeApproval,
    getAgentRuntimeApproval,
    resolveAgentRuntimeApproval,
} from '../agentRuntimeApprovalStore';
import {
    loadAgentRuntimePermission,
    saveAgentRuntimePermission,
} from '../../utils/agentRuntimePermission';

function installMemoryLocalStorage() {
    const store = new Map<string, string>();
    const memory: Storage = {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: (key) => store.get(key) ?? null,
        key: (index) => [...store.keys()][index] ?? null,
        removeItem: (key) => {
            store.delete(key);
        },
        setItem: (key, value) => {
            store.set(key, String(value));
        },
    };
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: memory,
    });
}

describe('agentRuntimeApprovalStore', () => {
    it('queues approvals and cancelling a waiting task leaves the active request intact', async () => {
        const request = { title: 'test', summary: 'echo test', tool: 'run_command', risk: 'high' as const };
        const first = requestAgentRuntimeApproval({ ...request, id: 'first' });
        const controller = new AbortController();
        const second = requestAgentRuntimeApproval({ ...request, id: 'second' }, controller.signal);
        const third = requestAgentRuntimeApproval({ ...request, id: 'third' });
        expect(getAgentRuntimeApproval()?.id).toBe('first');
        controller.abort();
        await expect(second).resolves.toBe('deny');
        expect(getAgentRuntimeApproval()?.id).toBe('first');
        resolveAgentRuntimeApproval('first', 'allow_once');
        await expect(first).resolves.toBe('allow_once');
        expect(getAgentRuntimeApproval()?.id).toBe('third');
        resolveAgentRuntimeApproval('third', 'deny');
        await expect(third).resolves.toBe('deny');
        expect(getAgentRuntimeApproval()).toBeNull();
    });
    beforeEach(() => {
        installMemoryLocalStorage();
        saveAgentRuntimePermission({ skillSources: {} });
    });

    afterEach(() => {
        Reflect.deleteProperty(globalThis, 'localStorage');
    });

    it('persists canvas access only for an explicit canvas grant', async () => {
        const result = requestAgentRuntimeApproval({
            id: 'canvas-approval',
            title: 'Skill 调用画布需要批准',
            summary: 'create_node',
            tool: 'execute_canvas_action',
            risk: 'medium',
            skillId: 'skill-poster',
            persistentGrant: {
                kind: 'skill_canvas_access',
                skillId: 'skill-poster',
            },
        });
        resolveAgentRuntimeApproval('canvas-approval', 'allow_skill');
        await expect(result).resolves.toBe('allow_skill');
        expect(loadAgentRuntimePermission().skillSources['skill-poster']?.canvasAccess).toBe('allow');
    });

    it('does not grant canvas access for a file approval', async () => {
        const result = requestAgentRuntimeApproval({
            id: 'file-approval',
            title: '越过工作区需要批准',
            summary: 'write_file',
            tool: 'write_file',
            risk: 'medium',
            skillId: 'skill-poster',
        });
        resolveAgentRuntimeApproval('file-approval', 'allow_skill');
        await expect(result).resolves.toBe('allow_skill');
        expect(loadAgentRuntimePermission().skillSources['skill-poster']?.canvasAccess).toBeUndefined();
    });
});

it('allows the rest of a conversation after 每次允许 and releases its queued requests', async () => {
    const { ensureAgentToolApproved, getAgentRuntimeApproval, resolveAgentRuntimeApproval, revokeAgentSessionAllowed } = await import('../agentRuntimeApprovalStore');
    const ask = (sessionKey: string) => ensureAgentToolApproved({ decision: 'ask', title: 't', summary: 's', tool: 'list_dir', risk: 'medium', sessionKey });
    const first = ask('thread-a'), second = ask('thread-a'), other = ask('thread-b');
    resolveAgentRuntimeApproval(getAgentRuntimeApproval()!.id, 'allow_session');
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(getAgentRuntimeApproval()?.sessionKey).toBe('thread-b');
    await expect(ask('thread-a')).resolves.toBe(true);
    resolveAgentRuntimeApproval(getAgentRuntimeApproval()!.id, 'deny');
    await expect(other).resolves.toBe(false);
    revokeAgentSessionAllowed('thread-a');
});

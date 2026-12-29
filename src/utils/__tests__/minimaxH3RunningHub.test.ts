import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
    MINIMAX_H3_RH_WORKFLOW_ID,
    createBundledMinimaxH3RhLibraryItem,
    ensureBundledMinimaxH3RhWorkflow,
    isMinimaxH3RhWorkflowId,
    minimaxH3RhComfySettings,
} from '../../config/minimaxH3RunningHub';

function installMemoryLocalStorage() {
    const store = new Map<string, string>();
    const memory: Storage = {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: (key) => (store.has(key) ? store.get(key)! : null),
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
    return memory;
}

describe('minimaxH3RunningHub', () => {
    beforeEach(() => {
        installMemoryLocalStorage();
    });
    afterEach(() => {
        Reflect.deleteProperty(globalThis, 'localStorage');
    });

    it('recognizes the Infinite-Canvas MiniMax H3 workflow id', () => {
        expect(isMinimaxH3RhWorkflowId(MINIMAX_H3_RH_WORKFLOW_ID)).toBe(true);
        expect(isMinimaxH3RhWorkflowId(' 2084608321469898754 ')).toBe(true);
        expect(isMinimaxH3RhWorkflowId('other')).toBe(false);
    });

    it('defaults new Comfy nodes to the international RunningHub host', () => {
        expect(minimaxH3RhComfySettings()).toEqual({
            workflowId: MINIMAX_H3_RH_WORKFLOW_ID,
            rhUseOverseas: true,
        });
    });

    it('seeds the library once and does not duplicate or reinsert after delete', () => {
        const first = ensureBundledMinimaxH3RhWorkflow([]);
        expect(first).toHaveLength(1);
        expect(first[0].webappId).toBe(MINIMAX_H3_RH_WORKFLOW_ID);
        expect(first[0].rhUseOverseas).toBe(true);

        const second = ensureBundledMinimaxH3RhWorkflow(first);
        expect(second).toHaveLength(1);

        const afterDelete = ensureBundledMinimaxH3RhWorkflow([]);
        expect(afterDelete).toHaveLength(0);
    });

    it('keeps an existing user copy instead of adding a second bundled card', () => {
        const existing = [{ ...createBundledMinimaxH3RhLibraryItem(), id: 'user-copy' }];
        const next = ensureBundledMinimaxH3RhWorkflow(existing);
        expect(next).toHaveLength(1);
        expect(next[0].id).toBe('user-copy');
    });
});

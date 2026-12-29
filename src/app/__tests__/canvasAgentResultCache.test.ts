import { describe, expect, it } from 'vitest';
import { createCanvasAgentResultCache } from '../canvasAgent/canvasAgentResultCache';

describe('canvas agent result cache', () => {
    it('scopes identical request IDs to the originating project, including delayed completions', async () => {
        const cache = createCanvasAgentResultCache();
        let activeProject = 'a';
        const originProject = activeProject;
        const pending = Promise.resolve({ ok: true, nodeId: 'node-a' });
        activeProject = 'b';
        cache.set(originProject, 'same-id', await pending);
        expect(cache.get(activeProject, 'same-id')).toBeUndefined();
        cache.set(activeProject, 'same-id', { ok: true, nodeId: 'node-b' });
        expect(cache.get('a', 'same-id')?.nodeId).toBe('node-a');
        expect(cache.get('b', 'same-id')?.nodeId).toBe('node-b');
    });

    it('separates null projects and delimiter-containing identifiers', () => {
        const cache = createCanvasAgentResultCache();
        cache.set(null, 'r', { ok: true, nodeId: 'unsaved' });
        cache.set('null', 'r', { ok: true, nodeId: 'saved' });
        cache.set('a:b', 'c', { ok: true, nodeId: 'first' });
        cache.set('a', 'b:c', { ok: true, nodeId: 'second' });
        expect(cache.get(null, 'r')?.nodeId).toBe('unsaved');
        expect(cache.get('null', 'r')?.nodeId).toBe('saved');
        expect(cache.get('a:b', 'c')?.nodeId).toBe('first');
        expect(cache.get('a', 'b:c')?.nodeId).toBe('second');
    });

    it('keeps only the latest 100 inserted receipts globally', () => {
        const cache = createCanvasAgentResultCache();
        for (let i = 0; i < 101; i++) cache.set(`p-${i % 2}`, String(i), { ok: true });
        expect(cache.get('p-0', '0')).toBeUndefined();
        expect(cache.get('p-1', '1')).toEqual({ ok: true });
        expect(cache.get('p-0', '100')).toEqual({ ok: true });
    });

    it('copies top-level receipt fields on both writes and reads, including failures', () => {
        const cache = createCanvasAgentResultCache();
        const original = { ok: false, error: 'failed' };
        cache.set('p', 'r', original);
        original.error = 'changed';
        const read = cache.get('p', 'r')!;
        expect(read.error).toBe('failed');
        read.ok = true;
        expect(cache.get('p', 'r')?.ok).toBe(false);
    });

    it('ignores empty request IDs and keeps FIFO order when overwriting a receipt', () => {
        const cache = createCanvasAgentResultCache(2);
        cache.set('p', '', { ok: true });
        expect(cache.get('p', '')).toBeUndefined();
        cache.set('p', '1', { ok: false });
        cache.set('p', '2', { ok: true });
        cache.set('p', '1', { ok: true });
        cache.set('p', '3', { ok: true });
        expect(cache.get('p', '1')).toBeUndefined();
        expect(cache.get('p', '2')).toEqual({ ok: true });
    });
});

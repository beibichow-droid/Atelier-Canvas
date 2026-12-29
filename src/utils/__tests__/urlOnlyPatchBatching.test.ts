import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { applyUrlOnlyPatchToNode, flushPendingUrlOnlyPatches } from '../globalOssMaterial';

function makeSetter(initial: CanvasNode[]) {
    let state = initial;
    const calls: number[] = [];
    const setNodes = (action: SetStateAction<CanvasNode[]>) => {
        calls.push(1);
        state = typeof action === 'function' ? action(state) : action;
    };
    return { setNodes, calls, get: () => state };
}

const node = (id: string, settings: Record<string, unknown> = {}): CanvasNode =>
    ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: '', settings }) as unknown as CanvasNode;

describe('URL-only patch batching', () => {
    afterEach(() => {
        flushPendingUrlOnlyPatches();
        vi.useRealTimers();
    });

    it('merges patches for many nodes into a single setNodes call', async () => {
        vi.useFakeTimers();
        const s = makeSetter([node('a'), node('b'), node('c')]);
        applyUrlOnlyPatchToNode('a', s.setNodes, { content: 'https://x/a.webp' });
        applyUrlOnlyPatchToNode('b', s.setNodes, { content: 'https://x/b.webp' });
        expect(s.calls).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(60);
        expect(s.calls).toHaveLength(1);
        expect(s.get().map(n => n.content)).toEqual(['https://x/a.webp', 'https://x/b.webp', '']);
    });

    it('applies repeated patches to the same node in arrival order and merges settings', () => {
        const s = makeSetter([node('a', { keep: 1, uploading: true })]);
        applyUrlOnlyPatchToNode('a', s.setNodes, { content: 'first', settings: { uploading: false } as never });
        applyUrlOnlyPatchToNode('a', s.setNodes, { content: 'second', settings: { thumb: 't' } as never });
        flushPendingUrlOnlyPatches();
        const [a] = s.get();
        expect(a.content).toBe('second');
        expect(a.settings).toEqual({ keep: 1, uploading: false, thumb: 't' });
        expect((a as { _contentAssetId?: string })._contentAssetId).toBeUndefined();
    });

    it('keeps the same array when no queued node exists anymore', () => {
        const initial = [node('a')];
        const s = makeSetter(initial);
        applyUrlOnlyPatchToNode('gone', s.setNodes, { content: 'x' });
        flushPendingUrlOnlyPatches();
        expect(s.get()).toBe(initial);
    });
});

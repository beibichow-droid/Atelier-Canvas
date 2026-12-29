import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';

vi.mock('../../components/nodes/genImageVideo/GenCompactImageVideoNodeEntry', () => ({
    GenCompactImageVideoNodeEntry: ({ node }: { node: CanvasNode }) =>
        createElement('div', { 'data-compact-gen-mounted': node.id }),
}));

vi.mock('../../components/nodes/genImageVideo/GenFullImageVideoNodeEntry', () => ({
    GenFullImageVideoNodeEntry: ({ node }: { node: CanvasNode }) =>
        createElement('div', { 'data-full-gen-mounted': node.id }),
}));

const prefetchBottomToolbarSpy = vi.fn();
vi.mock('../../components/nodes/genImageVideo/GenFullBottomToolbarLazy', () => ({
    prefetchGenFullBottomToolbar: () => prefetchBottomToolbarSpy(),
}));

vi.mock('../../components/nodes/nodeGroups/CoreNodesGroup', () => ({
    CoreNodesGroup: () => createElement('div', { 'data-core-group-mounted': 'true' }),
}));

import {
    clearCompactGenPromptAutoOpen,
    consumeCompactGenPromptAutoOpen,
    hasPendingCompactGenPromptAutoOpen,
    rearmCompactGenPromptAutoOpen,
    requestCompactGenPromptAutoOpen,
} from '../compactGenPromptAutoOpen';
import {
    GenImageVideoNodeRouter,
    isCompactGenNodeChunkReady,
    preloadGenImageVideoNodeChunks,
} from '../../components/nodes/genImageVideo/GenImageVideoNodeRouter';
import {
    getLoadedNodeGroupComponent,
    loadCoreNodesGroup,
} from '../../components/nodes/nodeGroups/lazyNodeGroups';

afterEach(() => {
    clearCompactGenPromptAutoOpen('node-fast-1');
    prefetchBottomToolbarSpy.mockClear();
    vi.useRealTimers();
});

describe('compactGenPromptOpen fast path', () => {
    it('peeks pending auto-open intent without consuming it and respects TTL', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-26T10:00:00Z'));

        expect(hasPendingCompactGenPromptAutoOpen('node-fast-1')).toBe(false);

        rearmCompactGenPromptAutoOpen('node-fast-1');
        // 多次窥探不消耗（兼容 React StrictMode 双渲染）
        expect(hasPendingCompactGenPromptAutoOpen('node-fast-1')).toBe(true);
        expect(hasPendingCompactGenPromptAutoOpen('node-fast-1')).toBe(true);
        expect(consumeCompactGenPromptAutoOpen('node-fast-1')).toBe(true);
        expect(hasPendingCompactGenPromptAutoOpen('node-fast-1')).toBe(false);

        // 超过 TTL（3000ms）后视为过期
        rearmCompactGenPromptAutoOpen('node-fast-1');
        vi.advanceTimersByTime(3500);
        expect(hasPendingCompactGenPromptAutoOpen('node-fast-1')).toBe(false);
    });

    it('requests auto-open and dispatches event when window exists', () => {
        const dispatched: string[] = [];
        const prevWindow = (globalThis as { window?: unknown }).window;
        (globalThis as { window?: unknown }).window = {
            dispatchEvent: (ev: { detail?: { nodeId?: string } }) => {
                if (ev?.detail?.nodeId) dispatched.push(ev.detail.nodeId);
            },
        };
        try {
            requestCompactGenPromptAutoOpen('node-fast-1');
            expect(hasPendingCompactGenPromptAutoOpen('node-fast-1')).toBe(true);
            expect(dispatched).toEqual(['node-fast-1']);
        } finally {
            (globalThis as { window?: unknown }).window = prevWindow;
        }
    });

    it('synchronously renders compact gen node once chunks are preloaded and prefetches bottom toolbar in parallel', async () => {
        preloadGenImageVideoNodeChunks();
        await vi.waitFor(() => {
            expect(isCompactGenNodeChunkReady()).toBe(true);
            expect(prefetchBottomToolbarSpy).toHaveBeenCalledTimes(1);
        });

        const html = renderToStaticMarkup(
            createElement(GenImageVideoNodeRouter, {
                node: {
                    id: 'gen-sync-1',
                    type: 'gen-image',
                    x: 0,
                    y: 0,
                    width: 240,
                    height: 240,
                    settings: { compactImageWidget: true },
                } as unknown as CanvasNode,
            } as unknown as React.ComponentProps<typeof GenImageVideoNodeRouter>),
        );
        expect(html).toContain('data-compact-gen-mounted="gen-sync-1"');
    });

    it('caches CoreNodesGroup synchronously after loadCoreNodesGroup resolves', async () => {
        await loadCoreNodesGroup();
        const SyncCore = getLoadedNodeGroupComponent('core');
        expect(SyncCore).not.toBeNull();
        expect(getLoadedNodeGroupComponent('media')).toBeNull();
    });
});

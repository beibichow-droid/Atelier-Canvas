import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { useTaskRefresh } from '../useTaskRefresh';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => vi.clearAllMocks());
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({
    assetStore: { init: async () => {}, getAssetUrl: async () => undefined },
}));

it('restores the original Soon MJ region, group and speed without resubmitting or polling other relays', async () => {
    const item = {
        id: 'h1', type: 'image', status: 'generating', remoteTaskId: 'task-1', mjMode: 'relax',
        apiConfig: { modelId: 'mj-v6', baseUrl: 'https://api-us.soonstudio.ai', apiKey: 'saved-key', soonChannelGroup: 'art' },
    } as HistoryItem;
    const other = { ...item, id: 'h2', apiConfig: { modelId: 'mj-v6', baseUrl: 'https://ai.comfly.org', apiKey: 'other-key' } };
    let refresh!: ReturnType<typeof useTaskRefresh>;
    function Test() {
        refresh = useTaskRefresh({
            apiConfigs: [], globalApiKey: 'new-key', setHistory: vi.fn(), setNodes: vi.fn(), connections: [],
        });
        return null;
    }
    renderToStaticMarkup(<Test />);
    vi.mocked(fetchWithTauriProxy).mockResolvedValue(Response.json({ status: 'IN_PROGRESS', progress: '30%' }));
    vi.useFakeTimers();
    try {
        refresh.autoRefreshInFlightImageTasksOnMount([item, other]);
        await vi.runAllTimersAsync();
        expect(fetchWithTauriProxy).toHaveBeenCalledOnce();
        expect(fetchWithTauriProxy).toHaveBeenCalledWith('https://api-us.soonstudio.ai/mj-relax/mj/task/task-1/fetch', {
            headers: { Authorization: 'Bearer saved-key', 'x-studio-channel-group': 'art', 'x-studio-request-model': 'Midjourney' },
        });
    } finally {
        vi.useRealTimers();
    }
});

it('polls Soon Midjourney-v9 tasks via /v1/images/tasks/{id} with Midjourney-v9 header and reads all data.urls', async () => {
    const urls = [
        'https://cdn.soon.test/v9-1.png',
        'https://cdn.soon.test/v9-2.png',
        'https://cdn.soon.test/v9-3.png',
        'https://cdn.soon.test/v9-4.png',
    ];
    const item = {
        id: 'h-v9', type: 'image', status: 'generating', remoteTaskId: 'v9-task-1',
        apiConfig: {
            modelId: 'mj-v6',
            baseUrl: 'https://api-hk.soonstudio.ai',
            apiKey: 'v9-key',
            soonChannelGroup: 'default',
            soonRequestModel: 'Midjourney-v9',
        },
    } as HistoryItem;
    const historyState: HistoryItem[] = [item];
    const setHistory = vi.fn((updater: HistoryItem[] | ((prev: HistoryItem[]) => HistoryItem[])) => {
        const next = typeof updater === 'function' ? updater(historyState) : updater;
        historyState.splice(0, historyState.length, ...next);
    });
    let refresh!: ReturnType<typeof useTaskRefresh>;
    function Test() {
        refresh = useTaskRefresh({
            apiConfigs: [], globalApiKey: 'other-key', setHistory, setNodes: vi.fn(), connections: [],
        });
        return null;
    }
    renderToStaticMarkup(<Test />);
    vi.mocked(fetchWithTauriProxy).mockResolvedValue(
        Response.json({ status: 'SUCCESS', data: { url: urls[0], urls } }),
    );
    vi.useFakeTimers();
    try {
        refresh.autoRefreshInFlightImageTasksOnMount([item]);
        await vi.runAllTimersAsync();
        expect(fetchWithTauriProxy).toHaveBeenCalledOnce();
        expect(fetchWithTauriProxy).toHaveBeenCalledWith('https://api-hk.soonstudio.ai/v1/images/tasks/v9-task-1', {
            headers: {
                Authorization: 'Bearer v9-key',
                'x-studio-channel-group': 'default',
                'x-studio-request-model': 'Midjourney-v9',
            },
        });
        expect(historyState[0].status).toBe('completed');
        expect(historyState[0].url).toBe(urls[0]);
        expect(historyState[0].mjImages).toEqual(urls);
    } finally {
        vi.useRealTimers();
    }
});

import { expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { historyPanelClientToWorld, mergeHistoryPanelContextItem } from './historyPanelContextMenu';

it('converts history panel client coords with the current camera', () => {
    expect(
        historyPanelClientToWorld(140, 90, { left: 20, top: 10 }, { x: 40, y: 20, zoom: 2 }),
    ).toEqual({ worldX: 40, worldY: 30 });
    expect(historyPanelClientToWorld(1, 1, null, { x: 0, y: 0, zoom: 1 })).toEqual({
        worldX: 0,
        worldY: 0,
    });
});

it('keeps stored id and prefers card-side cover fields', () => {
    const fresh = {
        id: 'h1',
        url: 'stored.png',
        thumbnailUrl: 'stored-thumb.png',
        _assetId: 'asset-stored',
    } as HistoryItem;
    const item = {
        id: 'card',
        url: 'card.png',
        thumbnailUrl: 'card-thumb.png',
        _assetId: 'asset-card',
    } as HistoryItem;
    expect(mergeHistoryPanelContextItem(fresh, item)).toMatchObject({
        id: 'h1',
        url: 'card.png',
        thumbnailUrl: 'card-thumb.png',
        _assetId: 'asset-card',
    });
});

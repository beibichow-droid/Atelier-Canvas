import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { HistoryItem } from '../../types';
vi.mock('../../utils/globalOssMaterial', () => ({
    pickHistoryOssThumbUrl: (item: HistoryItem) => item._ossThumbnailUrl,
    pickHistoryMjSlotThumbUrl: (item: HistoryItem, index: number) => item.mjThumbnails?.[index],
    readHistoryHybridListThumbnail: vi.fn(),
}));
import { entryFor, pendingEntries, rankVisualItems, visualItems } from './materialSearch';
const item = (id: string, extra = {}): HistoryItem => ({ id, type: 'image', status: 'completed', ...extra } as HistoryItem);

describe('visual material search boundary', () => {
    it('allows every frontend search command in the native main-window capability', () => {
        const service = readFileSync('src/features/materialSearch/materialSearch.ts', 'utf8');
        const permissions = readFileSync('src-tauri/permissions/app-commands.toml', 'utf8');
        const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
        const commands = [...service.matchAll(/'(material_search_\w+)'/g)].map(match => match[1]);
        expect(commands).toHaveLength(8);
        for (const command of commands) expect(permissions).toContain(`"${command}"`);
        expect(config.app.security.capabilities.some((cap: { windows?: string[]; permissions?: unknown[] }) => cap.windows?.includes('main') && cap.permissions?.includes('allow-eagle-and-proxy'))).toBe(true);
    });
    it('indexes only finished images and video covers', () => {
        const rows = [item('image'), item('video', { type: 'video' }), item('audio', { type: 'audio' }), item('failed', { status: 'failed' }), item('running', { status: 'generating' })];
        expect(visualItems(rows).map(row => row.id)).toEqual(['image', 'video']);
    });
    it('reindexes changed covers and selected MJ images, but not prompt changes', () => {
        const old = item('one', { _ossThumbnailUrl: 'https://example.com/thumbnails/1.webp' });
        expect(pendingEntries([item('one', { ...old, prompt: 'new' })], [entryFor(old)])).toEqual([]);
        expect(pendingEntries([item('one', { ...old, _ossThumbnailUrl: 'https://example.com/thumbnails/2.webp' })], [entryFor(old)])).toHaveLength(1);
        const mj = item('mj', { mjImages: ['one', 'two'], mjThumbnails: ['a', 'b'], selectedMjImageIndex: 0 });
        expect(entryFor(mj).fingerprint).not.toBe(entryFor({ ...mj, selectedMjImageIndex: 1 }).fingerprint);
    });
    it('keeps the original records and applies filters before the result limit', () => {
        const favorite = item('favorite');
        const hits = Array.from({ length: 50 }, (_, i) => ({ id: String(i), score: 1 - i / 100 }));
        hits.push({ id: 'favorite', score: .2 });
        expect(rankVisualItems([favorite], hits)).toEqual([favorite]);
        expect(rankVisualItems([favorite], hits)[0]).toBe(favorite);
        expect(rankVisualItems([item('deleted')], hits)).toEqual([]);
    });
});

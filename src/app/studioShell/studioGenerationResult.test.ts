import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { buildStudioGenerationReference } from './studioGeneration';
import { parseStudioGenerationWorkspace } from './studioGenerationStorage';
import { isStudioResultFavorite, studioResultHistory, toggleStudioResultFavorite } from './studioGenerationResult';

const entries: CompactGenResultEntry[] = ['first', 'second'].map(id => ({
    id, assetId: `asset-${id}`, createdAt: 1, mediaType: 'image', content: `blob:thumb-${id}`,
    originalUrl: `https://media.example/${id}.png`, thumbnailUrl: `blob:thumb-${id}`, generatedImages: [],
}));
const node: CanvasNode = { id: 'output', type: 'gen-image', x: 0, y: 0, width: 300, height: 200,
    content: entries[0].content, settings: { model: 'image-model', apiKey: 'must-not-transfer',
        studioGeneration: { sessionId: 'session', roundId: 'round', createdAt: 123, prompt: '原始提示词 @2', references: [] } } };

describe('single Studio result actions', () => {
    it('sends the second original and asset without copying the first slot or credentials', () => {
        const item = studioResultHistory(node, entries[1], 'Image model');
        expect(item).toMatchObject({ id: 'asset-second', _assetId: 'asset-second', url: entries[1].originalUrl,
            thumbnailUrl: entries[1].thumbnailUrl, prompt: '原始提示词 @2', sourceNodeId: node.id });
        expect(JSON.stringify(item)).not.toContain('first');
        expect(JSON.stringify(item)).not.toContain('must-not-transfer');
    });
    it('keeps OSS originals, video covers and audio types distinct', () => {
        const video = { ...entries[1], mediaType: 'video' as const, ossRemoteUrl: 'https://media.example/second.mp4', videoPosterUrl: 'https://media.example/poster.jpg', globalOssUrlOnly: true };
        expect(studioResultHistory({ ...node, type: 'gen-video' }, video, 'Video')).toMatchObject({ type: 'video', url: video.ossRemoteUrl, videoPosterUrl: video.videoPosterUrl, _globalOssUrlOnly: true });
        expect(studioResultHistory({ ...node, type: 'gen-music' }, entries[1], 'Music')).toMatchObject({ type: 'audio', audioUrl: entries[1].originalUrl });
    });
    it('persists only the selected favorite and keeps it stable when the display URL changes', () => {
        const favorite = toggleStudioResultFavorite(node, entries[1], entries);
        const restored = parseStudioGenerationWorkspace(JSON.stringify({ version: 1, nodes: [favorite], connections: [], updatedAt: 1 }))!.nodes[0];
        expect(isStudioResultFavorite(restored, entries[0])).toBe(false);
        expect(isStudioResultFavorite(restored, { ...entries[1], id: 'new-display-id', content: 'blob:restored' })).toBe(true);
        expect(toggleStudioResultFavorite(restored, entries[1], entries).settings?.studioGenerationFavorite).toBe(false);
        expect(node.settings?.studioGenerationFavorite).toBeUndefined();
    });
    it('migrates a legacy whole-node favorite without dropping sibling favorites', () => {
        const updated = toggleStudioResultFavorite({ ...node, settings: { ...node.settings, studioGenerationFavorite: true } }, entries[1], entries);
        expect(isStudioResultFavorite(updated, entries[0])).toBe(true);
        expect(isStudioResultFavorite(updated, entries[1])).toBe(false);
    });
    it('does not carry favorites into a frozen reference', () => {
        const source = toggleStudioResultFavorite(node, entries[1], entries);
        const ref = buildStudioGenerationReference({ source, entry: entries[1], id: 'reference', existingNodes: [] });
        expect(ref.settings?.studioGenerationFavoriteIds).toBeUndefined();
        expect(ref.settings?.studioGenerationFavorite).toBeUndefined();
        expect(ref.settings?.studioGeneration).toBeUndefined();
    });
});

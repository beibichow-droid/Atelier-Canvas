import { describe, expect, it } from 'vitest';
import type { ChatAgentReferenceAsset, ChatFile } from '../../types';
import {
    applyReferencePlanRolesToAssets,
    chatFileToAgentReferenceAsset,
    collectChatAgentReferenceAssetsByMessageId,
    collectChatAgentReferenceAssetsForUi,
} from '../chatAgentReferenceAssets';

function imageFile(name: string, extra: Partial<ChatFile> = {}): ChatFile {
    return {
        name,
        type: 'image/png',
        isImage: true,
        preview: extra.preview ?? `https://cdn.example/${name}-thumb.webp`,
        url: extra.url ?? `https://cdn.example/${name}.png`,
        _assetId: extra._assetId,
        ...extra,
    };
}

function asset(index: number, name: string, extra: Partial<ChatAgentReferenceAsset> = {}): ChatAgentReferenceAsset {
    return {
        index,
        name,
        preview: extra.preview ?? `https://cdn.example/${name}-thumb.webp`,
        url: extra.url ?? `https://cdn.example/${name}.png`,
        role: extra.role ?? 'primary',
        ...extra,
    };
}

describe('chatAgentReferenceAssets', () => {
    it('builds a reference asset from a chat image file', () => {
        expect(chatFileToAgentReferenceAsset(imageFile('bear.png', { _assetId: 'asset-1' }), 1)).toEqual({
            index: 1,
            name: 'bear.png',
            preview: 'https://cdn.example/bear.png-thumb.webp',
            url: 'https://cdn.example/bear.png.png',
            assetId: 'asset-1',
            role: 'primary',
        });
    });

    it('inherits previous user attachments when a follow-up has no files', () => {
        const assets = collectChatAgentReferenceAssetsForUi(
            [
                { id: 'u1', role: 'user', files: [imageFile('cold.png')] },
                {
                    id: 'a1',
                    role: 'assistant',
                    agentReferenceAssets: [asset(1, 'cold.png')],
                },
                { id: 'u2', role: 'user', files: [] },
                { id: 'a2', role: 'assistant' },
            ],
            'a2',
        );
        expect(assets).toHaveLength(1);
        expect(assets[0]?.index).toBe(1);
        expect(assets[0]?.name).toBe('cold.png');
        expect(assets[0]?.preview).toContain('cold.png');
    });

    it('lets a later user attachment replace the same slot without rewriting earlier assistant snapshots', () => {
        const byId = collectChatAgentReferenceAssetsByMessageId([
            { id: 'u1', role: 'user', files: [imageFile('first.png')] },
            { id: 'a1', role: 'assistant' },
            { id: 'u2', role: 'user', files: [imageFile('second.png')] },
            { id: 'a2', role: 'assistant' },
        ]);
        expect(byId.get('a1')?.[0]?.name).toBe('first.png');
        expect(byId.get('a2')?.[0]?.name).toBe('second.png');
    });

    it('keeps a previous second image when the follow-up only attaches one new file', () => {
        const assets = collectChatAgentReferenceAssetsForUi([
            { id: 'u1', role: 'user', files: [imageFile('a.png'), imageFile('b.png')] },
            { id: 'a1', role: 'assistant' },
            { id: 'u2', role: 'user', files: [imageFile('c.png')] },
        ]);
        expect(assets.map((item) => item.name)).toEqual(['c.png', 'b.png']);
    });

    it('preserves assetId from user files when an assistant snapshot only has a preview', () => {
        const assets = collectChatAgentReferenceAssetsForUi([
            { id: 'u1', role: 'user', files: [imageFile('cold.png', { _assetId: 'local-1' })] },
            {
                id: 'a1',
                role: 'assistant',
                agentReferenceAssets: [asset(1, 'cold.png')],
            },
        ]);
        expect(assets[0]?.assetId).toBe('local-1');
        expect(assets[0]?.preview).toContain('cold.png');
    });

    it('applies visible reference-plan roles onto inherited assets', () => {
        const withRoles = applyReferencePlanRolesToAssets(
            [asset(1, 'style.png'), asset(2, 'char.png')],
            [
                { imageIndex: 1, role: 'style' },
                { imageIndex: 2, role: 'character' },
            ],
        );
        expect(withRoles.map((item) => item.role)).toEqual(['style', 'character']);
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    collectBoxSelectChatMediaNodes,
    collectNewShotBreakdownChatChips,
    filterNewBoxSelectChatNodes,
    sortCanvasNodesLeftToRight,
} from '../chatCanvasBoxSelectAttach';

vi.mock('../boxSelectDragChrome', () => ({
    resolveNodeWorldPosition: (_id: string, fallback: { x: number; y: number }) => fallback,
}));

function node(
    partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>,
): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 120,
        height: 80,
        ...partial,
    } as CanvasNode;
}

describe('chatCanvasBoxSelectAttach', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('sorts selected canvas nodes left to right, then top to bottom', () => {
        const sorted = sortCanvasNodesLeftToRight([
            node({ id: 'c', type: 'input-image', x: 400, y: 10 }),
            node({ id: 'a', type: 'gen-image', x: 40, y: 80 }),
            node({ id: 'b', type: 'gen-video', x: 40, y: 10 }),
        ]);
        expect(sorted.map((n) => n.id)).toEqual(['b', 'a', 'c']);
    });

    it('keeps only attachable media nodes from the box selection', () => {
        const nodes = [
            node({ id: 'img', type: 'input-image', x: 300, content: 'https://cdn.example/a.png' }),
            node({ id: 'text', type: 'text-node', x: 10, content: '规则' }),
            node({ id: 'gen', type: 'gen-image', x: 80, content: 'https://cdn.example/b.jpg' }),
            node({ id: 'agent', type: 'custom-agent', x: 20 }),
        ];
        const collected = collectBoxSelectChatMediaNodes(['text', 'img', 'gen', 'missing'], nodes);
        expect(collected.map((n) => n.id)).toEqual(['gen', 'img']);
    });

    it('skips canvas nodes already in the composer, including a second identical box-select', () => {
        const left = node({
            id: 'img-a',
            type: 'input-image',
            x: 10,
            settings: { _localCacheAssetId: 'asset-a' },
        });
        const right = node({
            id: 'img-b',
            type: 'input-image',
            x: 200,
            settings: { _localCacheAssetId: 'asset-b' },
        });
        const first = filterNewBoxSelectChatNodes([left, right], []);
        expect(first.map((n) => n.id)).toEqual(['img-a', 'img-b']);

        const alreadyAttached = first.map((n) => ({
            name: `${n.id}.png`,
            _canvasNodeId: n.id,
            _assetId: (n.settings as { _localCacheAssetId?: string })._localCacheAssetId,
        })) as unknown as File[];
        expect(filterNewBoxSelectChatNodes([left, right], alreadyAttached)).toEqual([]);
    });

    it('dedupes two canvas copies that share the same asset or OSS URL', () => {
        const original = node({
            id: 'img-1',
            type: 'input-image',
            x: 10,
            content: 'https://oss.example/images/a.png',
            settings: { _localCacheAssetId: 'asset-shared', _ossRemoteUrl: 'https://oss.example/images/a.png' },
        });
        const copy = node({
            id: 'img-2',
            type: 'input-image',
            x: 220,
            content: 'https://oss.example/images/a.png?x-oss-process=image/resize,w_256',
            settings: { _localCacheAssetId: 'asset-shared', _ossRemoteUrl: 'https://oss.example/images/a.png' },
        });
        expect(filterNewBoxSelectChatNodes([original, copy], []).map((n) => n.id)).toEqual(['img-1']);
    });

    it('does nothing when Chat is closed', async () => {
        vi.doMock('../chatPanelOpenStore', () => ({
            getIsChatOpen: () => false,
        }));
        const setFiles = vi.fn();
        vi.doMock('../chatComposerStore', () => ({
            getChatComposerFiles: () => [],
            setChatComposerFiles: setFiles,
        }));
        const { attachBoxSelectedCanvasNodesToChat } = await import('../chatCanvasBoxSelectAttach');
        await attachBoxSelectedCanvasNodesToChat(
            ['img'],
            [node({ id: 'img', type: 'input-image', content: 'https://cdn.example/a.png' })],
        );
        expect(setFiles).not.toHaveBeenCalled();
    });

    it('local cache mode prefers assetId and keeps OSS URL as sidecar', async () => {
        vi.doMock('../canvasStorageMode', () => ({
            isCanvasLocalCacheMode: () => true,
        }));
        vi.doMock('../globalOssMaterial', () => ({
            collectInputImageOssOriginalCandidates: () => ['https://oss.example/images/a.png'],
            getInputImageOssRemoteUrl: () => 'https://oss.example/images/a.png',
            getInputImagePrimaryAssetId: () => 'asset-local-1',
            getInputImageDisplayUrl: () => 'https://oss.example/thumbnails/a.webp',
            getGenNodeOssOriginalUrl: () => null,
            getGenNodeOssDisplayUrl: () => null,
            isGlobalOssUrlOnlyNode: () => false,
            isOssPublicHttpUrl: (u: string) => /^https?:\/\//.test(u),
            OSS_REMOTE_URL_SETTING_KEY: '_ossRemoteUrl',
        }));
        vi.doMock('../canvasNodeThumbUrl', () => ({
            getCanvasNodeThumbSyncUrl: () => 'https://oss.example/thumbnails/a.webp',
        }));
        vi.doMock('../chatLocalMedia', () => ({
            acceptChatListDisplayUrl: (url?: string) => url,
            buildChatComposerMediaFromUrl: vi.fn(),
        }));
        vi.doMock('../image', () => ({
            isVideoUrl: () => false,
        }));
        vi.doMock('../genNodeOutputUrl', () => ({
            getGenImageVideoOutputUrlAndAssetId: () => null,
        }));
        const { resolveCanvasNodeChatMediaSource } = await import('../chatCanvasBoxSelectAttach');
        const source = await resolveCanvasNodeChatMediaSource(
            node({
                id: 'img',
                type: 'input-image',
                nodeName: '角色A',
                content: 'blob:http://local/1',
                settings: { _localCacheAssetId: 'asset-local-1' },
            }),
        );
        expect(source?.assetId).toBe('asset-local-1');
        expect(source?.ossRemoteUrl).toBe('https://oss.example/images/a.png');
        expect(source?.name).toBe('角色A.png');
    });

    it('OSS mode skips local assetId and sends the public original URL', async () => {
        vi.doMock('../canvasStorageMode', () => ({
            isCanvasLocalCacheMode: () => false,
        }));
        vi.doMock('../globalOssMaterial', () => ({
            collectInputImageOssOriginalCandidates: () => ['https://oss.example/images/a.png'],
            getInputImageOssRemoteUrl: () => 'https://oss.example/images/a.png',
            getInputImagePrimaryAssetId: () => 'asset-local-1',
            getInputImageDisplayUrl: () => 'https://oss.example/thumbnails/a.webp',
            getGenNodeOssOriginalUrl: () => null,
            getGenNodeOssDisplayUrl: () => null,
            isGlobalOssUrlOnlyNode: () => true,
            isOssPublicHttpUrl: (u: string) => /^https?:\/\//.test(u),
            OSS_REMOTE_URL_SETTING_KEY: '_ossRemoteUrl',
        }));
        vi.doMock('../canvasNodeThumbUrl', () => ({
            getCanvasNodeThumbSyncUrl: () => 'https://oss.example/thumbnails/a.webp',
        }));
        vi.doMock('../chatLocalMedia', () => ({
            acceptChatListDisplayUrl: (url?: string) => url,
            buildChatComposerMediaFromUrl: vi.fn(),
        }));
        vi.doMock('../image', () => ({
            isVideoUrl: () => false,
        }));
        vi.doMock('../genNodeOutputUrl', () => ({
            getGenImageVideoOutputUrlAndAssetId: () => null,
        }));
        const { resolveCanvasNodeChatMediaSource } = await import('../chatCanvasBoxSelectAttach');
        const source = await resolveCanvasNodeChatMediaSource(
            node({
                id: 'img',
                type: 'input-image',
                content: 'https://oss.example/thumbnails/a.webp',
                settings: { _localCacheAssetId: 'asset-local-1' },
            }),
        );
        expect(source?.assetId).toBeUndefined();
        expect(source?.sourceUrl).toBe('https://oss.example/images/a.png');
        expect(source?.ossRemoteUrl).toBe('https://oss.example/images/a.png');
    });

    it('treats BGM cards as audio even when the source URL looks like mp4', async () => {
        vi.doMock('../canvasStorageMode', () => ({
            isCanvasLocalCacheMode: () => false,
        }));
        vi.doMock('../globalOssMaterial', () => ({
            collectInputImageOssOriginalCandidates: () => ['https://oss.example/videos/a.mp4'],
            getInputImageOssRemoteUrl: () => 'https://oss.example/videos/a.mp4',
            getInputImagePrimaryAssetId: () => '',
            getInputImageDisplayUrl: () => 'https://oss.example/thumbnails/a.webp',
            getGenNodeOssOriginalUrl: () => null,
            getGenNodeOssDisplayUrl: () => null,
            isGlobalOssUrlOnlyNode: () => true,
            isOssPublicHttpUrl: (u: string) => /^https?:\/\//.test(u),
            OSS_REMOTE_URL_SETTING_KEY: '_ossRemoteUrl',
        }));
        vi.doMock('../canvasNodeThumbUrl', () => ({
            getCanvasNodeThumbSyncUrl: () => 'https://oss.example/thumbnails/a.webp',
        }));
        vi.doMock('../chatLocalMedia', () => ({
            acceptChatListDisplayUrl: (url?: string) => url,
            buildChatComposerMediaFromUrl: vi.fn(),
        }));
        vi.doMock('../image', () => ({
            isVideoUrl: () => true,
        }));
        vi.doMock('../genNodeOutputUrl', () => ({
            getGenImageVideoOutputUrlAndAssetId: () => null,
        }));
        const { resolveCanvasNodeChatMediaSource } = await import('../chatCanvasBoxSelectAttach');
        const source = await resolveCanvasNodeChatMediaSource(
            node({
                id: 'bgm',
                type: 'input-image',
                nodeName: 'BGM01｜全段',
                content: 'https://oss.example/videos/a.mp4',
                settings: { mediaType: 'audio', shotBreakdownRole: 'music' },
            }),
        );
        expect(source?.isAudio).toBe(true);
        expect(source?.isVideo).toBe(false);
        expect(source?.isImage).toBe(false);
        expect(source?.mimeType).toBe('audio/mpeg');
        expect(source?.seededPreview).toBeUndefined();
    });

    it('collects a 逐帧拉片 chip from box-selected output cards', async () => {
        const { parseShotBreakdownResult } = await import('../shotBreakdown');
        const result = parseShotBreakdownResult(
            JSON.stringify({
                storyboard: [{ scene: '室内', content: '驻足' }],
                cameraMoves: [],
                musicRef: null,
            }),
            {
                videoName: 'demo.mp4',
                durationSec: 8,
                dims: { storyboard: true, cameraMoves: false, musicRef: false },
            },
        );
        const source = node({
            id: 'sb1',
            type: 'shot-breakdown',
            settings: { shotBreakdownResult: result },
        });
        const still = node({
            id: 's1',
            type: 'input-image',
            x: 200,
            settings: { shotBreakdownSourceNodeId: 'sb1' },
        });
        const chips = collectNewShotBreakdownChatChips(['s1'], [source, still], []);
        expect(chips.map((n) => n.id)).toEqual(['sb1']);
        const already = [{ name: '逐帧拉片.md', _chipKind: 'shot-breakdown', _canvasNodeId: 'sb1' }] as unknown as File[];
        expect(collectNewShotBreakdownChatChips(['s1'], [source, still], already)).toEqual([]);
    });
});

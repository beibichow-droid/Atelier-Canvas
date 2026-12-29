import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { prepareNodeForDuplicate } from '../nodeDuplicate';

describe('prepareNodeForDuplicate', () => {
    it('does not carry the previous video result onto the Alt-copied node', () => {
        const source = {
            id: 'video-4',
            type: 'gen-video',
            x: 0,
            y: 0,
            width: 360,
            height: 640,
            content: 'https://cdn.example/camp.mp4',
            videoPosterUrl: 'https://cdn.example/camp.jpg',
            settings: {
                modelId: 'sora',
                ratio: '9:16',
                _localVideoPlaybackUrl: 'https://cdn.example/camp.mp4',
                _canvasDisplayPreviewUrl: 'https://cdn.example/camp.jpg',
                _useCanvasPreviewDisplay: true,
                generatedImages: [{ url: 'https://cdn.example/camp.mp4', thumbUrl: 'https://cdn.example/camp.jpg' }],
                _contentAssetId: 'task-1',
                _assetId: 'task-1',
                previewOssRemoteUrl: 'https://cdn.example/camp.mp4',
                _sourceRemoteResultUrl: 'https://cdn.example/camp-src.mp4',
                previewMjOssRemoteUrls: ['https://cdn.example/camp.mp4'],
            },
        } as unknown as CanvasNode;

        const copy = prepareNodeForDuplicate({ ...source, id: 'video-5' });

        expect(copy.content).toBe('');
        expect(copy.videoPosterUrl).toBeUndefined();
        expect(copy.settings?.modelId).toBe('sora');
        expect(copy.settings?.ratio).toBe('9:16');
        expect(copy.settings?._localVideoPlaybackUrl).toBeUndefined();
        expect(copy.settings?._canvasDisplayPreviewUrl).toBeUndefined();
        expect(copy.settings?._useCanvasPreviewDisplay).toBeUndefined();
        expect(copy.settings?.generatedImages).toBeUndefined();
        expect(copy.settings?._contentAssetId).toBeUndefined();
        expect(copy.settings?.previewOssRemoteUrl).toBeUndefined();
        expect(copy.settings?._sourceRemoteResultUrl).toBeUndefined();
        expect(copy.settings?.previewMjOssRemoteUrls).toBeUndefined();
        expect(copy.width).toBe(360);
        expect(copy.height).toBe(640);
    });

    it('does not copy a hidden upstream prompt into the new node prompt box', () => {
        const text = {
            id: 'text-a',
            type: 'text-node',
            x: 0,
            y: 0,
            width: 200,
            height: 80,
            settings: { text: '提示词由上游节点提供的正文' },
        } as unknown as CanvasNode;
        const source = {
            id: 'video-4',
            type: 'gen-video',
            x: 200,
            y: 0,
            width: 360,
            height: 640,
            prompt: '提示词由上游节点提供的正文',
            settings: { modelId: 'sora', ratio: '9:16' },
        } as unknown as CanvasNode;
        const connections: Connection[] = [{ id: 'c1', from: 'text-a', to: 'video-4' }];

        const copy = prepareNodeForDuplicate(
            { ...source, id: 'video-5' },
            { connections, nodes: [text, source], sourceId: 'video-4' },
        );

        expect(copy.prompt).toBe('');
        expect(copy.settings?.modelId).toBe('sora');
    });

    it('keeps a user-only prompt when upstream text is also connected', () => {
        const text = {
            id: 'text-a',
            type: 'text-node',
            x: 0,
            y: 0,
            width: 200,
            height: 80,
            settings: { text: '上游正文' },
        } as unknown as CanvasNode;
        const source = {
            id: 'video-4',
            type: 'gen-video',
            x: 200,
            y: 0,
            width: 360,
            height: 640,
            prompt: '用户自己补的一句',
            settings: { modelId: 'sora' },
        } as unknown as CanvasNode;
        const connections: Connection[] = [{ id: 'c1', from: 'text-a', to: 'video-4' }];

        const copy = prepareNodeForDuplicate(
            { ...source, id: 'video-5' },
            { connections, nodes: [text, source], sourceId: 'video-4' },
        );

        expect(copy.prompt).toBe('用户自己补的一句');
    });

    it('closes the prompt panel on text and audio duplicates', () => {
        const text = prepareNodeForDuplicate({
            id: 'text-2',
            type: 'text-node',
            x: 0,
            y: 0,
            settings: { textNodeComposerOpen: true },
        } as unknown as CanvasNode);
        const speech = prepareNodeForDuplicate({
            id: 'speech-2',
            type: 'gen-speech',
            x: 0,
            y: 0,
            settings: { speechComposerOpen: true, speechPromptOpen: true },
        } as unknown as CanvasNode);
        expect(text.settings?.textNodeComposerOpen).toBeUndefined();
        expect(speech.settings?.speechComposerOpen).toBeUndefined();
        expect(speech.settings?.speechPromptOpen).toBeUndefined();
    });
});

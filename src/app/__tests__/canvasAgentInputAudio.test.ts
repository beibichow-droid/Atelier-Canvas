import { describe, expect, it, vi } from 'vitest';
import {
    isCanvasAgentInputAudioPayload,
    resolveCanvasAgentInputAudio,
    type CanvasAgentInputAudioIO,
} from '../canvasAgent/canvasAgentInputAudio';
import { prepareCanvasAgentCreateNode } from '../canvasAgent/canvasAgentCreateNodePolicy';
import { resolveCanvasAgentNode } from '../canvasAgent/canvasAgentActionRuntime';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';
import { INPUT_IMAGE_AUDIO_STRIP_SIZE } from '../../utils/inputImageAudioStrip';

function io(overrides: Partial<CanvasAgentInputAudioIO> = {}): CanvasAgentInputAudioIO {
    return {
        isOss: () => false,
        isOssUrl: (url) => url.startsWith('https://oss/'),
        loadBlob: vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' })),
        upload: vi.fn(async () => ({ remoteUrl: 'https://oss/Music/a.mp3', displayUrl: 'https://oss/Music/a.mp3', mediaType: 'audio' as const })),
        ossPatch: (result, extra) => ({ content: result.displayUrl, settings: { mediaType: 'audio', _ossRemoteUrl: result.remoteUrl, ...extra } }),
        saveLocal: vi.fn(async () => true),
        createObjectUrl: () => 'blob:local-audio',
        createAssetId: () => 'audio-asset',
        ...overrides,
    };
}

describe('canvas agent input audio', () => {
    it('detects audio by mediaType, data url or extension', () => {
        expect(isCanvasAgentInputAudioPayload('input-image', { settings: { mediaType: 'audio' } })).toBe(true);
        expect(isCanvasAgentInputAudioPayload('input-image', { content: 'data:audio/mpeg;base64,AA' })).toBe(true);
        expect(isCanvasAgentInputAudioPayload('input-image', { content: 'D:/voice/a.wav' })).toBe(true);
        expect(isCanvasAgentInputAudioPayload('input-image', { content: 'D:\img\a.png' })).toBe(false);
        expect(isCanvasAgentInputAudioPayload('gen-image', { settings: { mediaType: 'audio' } })).toBe(false);
    });

    it('stores local audio in the asset cache so the saved node keeps its media', async () => {
        const ports = io();
        const result = await resolveCanvasAgentInputAudio(
            { content: 'data:audio/mpeg;base64,AA', nodeName: '配音原声', settings: { mediaType: 'audio' } }, ports);
        expect(ports.saveLocal).toHaveBeenCalledWith('audio-asset', expect.any(Blob), expect.stringContaining('.mp3'));
        expect(result?.content).toBe('blob:local-audio');
        expect(result?.settings).toMatchObject({ mediaType: 'audio', musicTitle: '配音原声', _localCacheAssetId: 'audio-asset' });
        expect(result?._contentAssetId).toBe('audio-asset');
    });

    it('uploads to OSS Music/ in global OSS mode', async () => {
        const ports = io({ isOss: () => true });
        const result = await resolveCanvasAgentInputAudio({ content: 'C:/a/voice.mp3' }, ports);
        expect(ports.upload).toHaveBeenCalled();
        expect(result?.content).toBe('https://oss/Music/a.mp3');
        expect(result?.settings).toMatchObject({ mediaType: 'audio', audioUrl: 'https://oss/Music/a.mp3', musicTitle: 'voice' });
    });

    it('creates the audio strip size and keeps the source out of prompt', async () => {
        const nodes: never[] = [];
        const plan = await prepareCanvasAgentCreateNode('create_node', {
            type: 'input-image', content: 'blob:mcp-audio', nodeName: '配音', settings: { mediaType: 'audio' },
        }, {
            mutations: { getNodes: () => nodes, resolveNode: (v) => resolveCanvasAgentNode(v, nodes), generateId: () => 'n1' },
            sessionCreatedGeneratedNodeIds: new Set(), forceNewGeneratedNode: false,
            layoutState: createCanvasAgentAutoLayoutState(), selectedNodeId: null,
            getViewportCenter: () => ({ x: 0, y: 0 }),
            buildSettings: (payload) => ({ ...((payload.settings as object) || {}) }),
            mergeGenerationPreferences: (s) => s,
            resolveInputImage: vi.fn(async () => null), hasInputImageAssets: () => false, reportInputImageError: vi.fn(),
            resolveInputAudio: async () => ({ content: 'blob:stored', settings: { mediaType: 'audio', _localCacheAssetId: 'a1' }, nodeName: '配音', _contentAssetId: 'a1' }),
        });
        expect(plan.size).toEqual({ width: INPUT_IMAGE_AUDIO_STRIP_SIZE.width, height: INPUT_IMAGE_AUDIO_STRIP_SIZE.height });
        expect(plan.normalizeMediaNodeSize).toBe(true);
        expect(plan.payloadForNode.content).toBe('blob:stored');
        expect(plan.payloadForNode.prompt).toBe('配音');
        expect(plan.resolvedPrompt).toBe('配音');
    });
});

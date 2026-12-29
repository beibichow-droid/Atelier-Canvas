import { describe, expect, it, vi, beforeEach } from 'vitest';
import { buildSharedCanvasSnapshot } from '../canvasShareSnapshot';
import type { CanvasNode } from '../../types';

const savedProjects: Array<{ id: string; name: string; payload: string; nodeCount: number }> = [];
const savedBlobs: Array<{ projectId: string; key: string; blob: Blob }> = [];

vi.mock('../projectFileStore', () => ({
    generateProjectId: () => 'proj_test_copy',
    saveProjectAssetBlobToFilesystem: vi.fn(async (projectId: string, key: string, blob: Blob) => {
        savedBlobs.push({ projectId, key, blob });
    }),
    saveProjectToFilesystem: vi.fn(async (id: string, name: string, payload: string, nodeCount: number) => {
        savedProjects.push({ id, name, payload, nodeCount });
    }),
}));

vi.mock('../projectAssetManifest', () => ({
    PROJECT_ASSET_REF: '__atelierAssetRef',
    saveProjectAssetManifest: vi.fn(async () => {}),
}));

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const mod = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...mod,
        isMediaHostingConfigured: () => true,
        loadMediaHostingOssConfig: () => ({}),
    };
});

vi.mock('../globalOssMaterial', () => ({
    uploadGlobalMaterialImage: vi.fn(async (file: File) => ({
        remoteUrl: `https://viewer-oss.example.com/images/${file.name}`,
        displayUrl: `https://viewer-oss.example.com/thumbnails/${file.name}.jpg`,
    })),
    uploadGlobalMaterialVideo: vi.fn(async (file: File) => ({
        remoteUrl: `https://viewer-oss.example.com/videos/${file.name}`,
        displayUrl: `https://viewer-oss.example.com/thumbnails/${file.name}.jpg`,
    })),
    uploadGlobalMaterialAudio: vi.fn(async (file: File) => ({
        remoteUrl: `https://viewer-oss.example.com/audio/${file.name}`,
        displayUrl: `https://viewer-oss.example.com/audio/${file.name}`,
    })),
}));

vi.mock('../tauriProxy', () => ({
    isTauriEnvironment: () => false,
}));

import { importSharedCanvasProject } from '../canvasShareImport';

describe('importSharedCanvasProject', () => {
    beforeEach(() => {
        savedProjects.length = 0;
        savedBlobs.length = 0;
        vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { 'content-type': 'video/mp4' },
        })));
    });

    it('preserves video model, mode, resolution, duration, videoMeta, and whitelisted displaySettings when saving a local or OSS copy', async () => {
        const sourceNodes = [
            {
                id: 'vid_1',
                type: 'gen-video',
                x: 100,
                y: 200,
                width: 320,
                height: 480,
                nodeName: '生成视频_1',
                prompt: '粤语对口型',
                content: 'https://sharer.example.com/videos/v1.mp4',
                videoMeta: { duration: 28, w: 720, h: 1280 },
                settings: {
                    model: 'wan-3.0',
                    videoMode: 'omni',
                    ratio: '9:16',
                    resolution: '720P',
                    duration: '25',
                    veoFramesMode: false,
                    quality: 'high',
                    wanAudio: true,
                    seedanceVolcCameraFixed: true,
                    klingV3ShotType: 'customize',
                    promptExtend: true,
                    apiKey: 'sk-should-never-enter-snapshot-123456',
                },
            },
        ] as unknown as CanvasNode[];

        const { snapshot } = buildSharedCanvasSnapshot({
            projectName: '十万次心跳',
            nodes: sourceNodes,
            connections: [],
            groups: [],
            view: { x: 0, y: 0, zoom: 1 },
        });

        await importSharedCanvasProject(snapshot, 'local');
        const localPayload = JSON.parse(savedProjects[0].payload) as { nodes: CanvasNode[] };
        const localNode = localPayload.nodes[0];
        const localSettings = localNode.settings as Record<string, unknown>;
        expect(localNode.previewType).toBe('video');
        expect(localNode.videoMeta).toEqual({ duration: 28, w: 720, h: 1280 });
        expect(localSettings._isSharedPreviewNode).toBeUndefined();
        expect(localSettings.model).toBe('wan-3.0');
        expect(localSettings.videoMode).toBe('omni');
        expect(localSettings.ratio).toBe('9:16');
        expect(localSettings.resolution).toBe('720P');
        expect(localSettings.duration).toBe('25s');
        expect(localSettings.veoFramesMode).toBe(false);
        expect(localSettings.quality).toBe('high');
        expect(localSettings.wanAudio).toBe(true);
        expect(localSettings.seedanceVolcCameraFixed).toBe(true);
        expect(localSettings.klingV3ShotType).toBe('customize');
        expect(localSettings.promptExtend).toBe(true);
        expect(localSettings.selectedMjImageIndex).toBe(0);
        expect(localSettings.apiKey).toBeUndefined();

        await importSharedCanvasProject(snapshot, 'oss');
        const ossPayload = JSON.parse(savedProjects[1].payload) as { nodes: CanvasNode[] };
        const ossNode = ossPayload.nodes[0];
        const ossSettings = ossNode.settings as Record<string, unknown>;
        expect(ossNode.previewType).toBe('video');
        expect(ossNode.videoMeta).toEqual({ duration: 28, w: 720, h: 1280 });
        expect(ossSettings._isSharedPreviewNode).toBeUndefined();
        expect(ossSettings.model).toBe('wan-3.0');
        expect(ossSettings.resolution).toBe('720P');
        expect(ossSettings.duration).toBe('25s');
        expect(ossSettings.wanAudio).toBe(true);
        expect(ossSettings.selectedMjImageIndex).toBe(0);
    });
});

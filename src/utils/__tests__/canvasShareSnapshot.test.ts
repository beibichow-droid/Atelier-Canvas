import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    assertSnapshotNoSecrets,
    buildSharedCanvasSnapshot,
    hydrateSharedCanvasSnapshot,
    parseSharedCanvasSnapshot,
} from '../canvasShareSnapshot';

describe('canvasShareSnapshot', () => {
    it('exports layout, prompts, groups, connections, and public URLs while stripping secrets and local paths', () => {
        const nodes = [
            {
                id: 'raw_node_1',
                type: 'gen-image',
                x: 100,
                y: 120,
                width: 320,
                height: 360,
                nodeName: '主视觉',
                prompt: '极简暗色摄影棚光影，玻璃质感',
                content: 'https://cdn.example.com/images/main.png',
                _localFilePath: 'C:\\Users\\alice\\cache\\main.png',
                errorMsg: 'secret debug info',
                settings: {
                    ratio: '16:9',
                    _ossRemoteUrl: 'https://cdn.example.com/images/main.png',
                    _ossThumbnailUrl: 'https://cdn.example.com/thumbnails/main.jpg',
                    apiConfig: {
                        modelId: 'flux-pro',
                        baseUrl: 'https://private-gateway.example.com',
                        apiKey: 'sk-supersecretvalue1234567890',
                    },
                    localFilePath: 'C:\\Users\\alice\\secret.png',
                    cleanupToken: 'tok_abcdef123456',
                    photoCraftCloudProject: { key: 'k', scope: 's', sha256: 'h', size: 1 },
                },
            },
            {
                id: 'raw_node_2',
                type: 'text-node',
                x: 520,
                y: 140,
                width: 280,
                height: 180,
                content: '分镜说明：镜头缓慢推进',
                settings: {
                    textNodeDisplayText: '分镜说明：镜头缓慢推进',
                },
            },
            {
                id: 'raw_node_3',
                type: 'input-image',
                x: 100,
                y: 540,
                width: 240,
                height: 240,
                content: 'blob:http://localhost:5173/abc-123',
            },
        ] as unknown as CanvasNode[];

        const result = buildSharedCanvasSnapshot(
            {
                projectName: '秋季海报',
                nodes,
                connections: [{ id: 'c_raw', from: 'raw_node_1', to: 'raw_node_2' }],
                groups: [{ id: 'g_raw', name: '第一组', color: '#5da691', nodeIds: ['raw_node_1', 'raw_node_2'] }],
                view: { x: 10, y: 20, zoom: 0.8 },
            },
            {
                bucket: 'my-private-bucket-name',
                accessKeyId: 'QINIUAK1234567890',
                accessKeySecret: 'QINIUSK0987654321',
                qiniuDomain: 'cdn.example.com',
            },
        );

        const text = new TextDecoder().decode(result.jsonBytes);
        expect(text).not.toContain('sk-supersecretvalue');
        expect(text).not.toContain('private-gateway');
        expect(text).not.toContain('C:\\\\Users');
        expect(text).not.toContain('cleanupToken');
        expect(text).not.toContain('photoCraftCloudProject');
        expect(text).not.toContain('secret debug info');
        expect(text).not.toContain('raw_node_1');

        expect(result.nodeCount).toBe(3);
        expect(result.mediaCount).toBe(1);
        expect(result.skippedLocalMediaCount).toBe(1);

        const parsed = parseSharedCanvasSnapshot(text);
        expect(parsed.projectName).toBe('秋季海报');
        expect(parsed.nodes[0].prompt).toBe('极简暗色摄影棚光影，玻璃质感');
        expect(parsed.nodes[0].media[0]).toEqual({
            kind: 'image',
            url: 'https://cdn.example.com/images/main.png',
            thumbUrl: 'https://cdn.example.com/thumbnails/main.jpg',
        });
        expect(parsed.nodes[1].text).toBe('分镜说明：镜头缓慢推进');
        expect(parsed.connections[0]).toMatchObject({ from: 'n1', to: 'n2' });
        expect(parsed.groups[0]).toMatchObject({ name: '第一组', nodeIds: ['n1', 'n2'] });
    });

    it('blocks publishing if a secret key or local path leaks into prompt text', () => {
        expect(() =>
            assertSnapshotNoSecrets('{"prompt":"key=sk-1234567890abcdefghijklmnop"}'),
        ).toThrow('隐私安全拦截');

        expect(() =>
            assertSnapshotNoSecrets('{"prompt":"path C:\\\\Users\\\\bob\\\\a.png"}'),
        ).toThrow('隐私安全拦截');

        expect(() =>
            assertSnapshotNoSecrets('{"prompt":"AK=QINIUAK12345678"}', {
                accessKeyId: 'QINIUAK12345678',
            }),
        ).toThrow('AccessKey');

        expect(() =>
            assertSnapshotNoSecrets('{"prompt":"bucket=atelier-secret-bkt"}', {
                bucket: 'atelier-secret-bkt',
                qiniuDomain: 'cdn.example.com',
            }),
        ).toThrow('Bucket');
    });

    it('classifies playable video and audio nodes accurately and upgrades legacy snapshots', () => {
        const nodes = [
            {
                id: 'vid_1',
                type: 'gen-video',
                x: 0,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_1',
                prompt: '缓慢推镜',
                content: 'https://cdn.example.com/videos/clip1.mp4',
                videoPosterUrl: 'https://cdn.example.com/thumbnails/clip1.jpg',
                settings: { _ossRemoteUrl: 'https://cdn.example.com/videos/clip1.mp4' },
            },
            {
                id: 'aud_1',
                type: 'gen-music',
                x: 400,
                y: 0,
                width: 320,
                height: 160,
                nodeName: '音频-P1',
                content: 'https://cdn.example.com/Music/part1.mp3',
                settings: { musicTitle: '十万次心跳 P1', duration: 24.05 },
            },
        ] as unknown as CanvasNode[];

        const built = buildSharedCanvasSnapshot({
            projectName: 'MV',
            nodes,
            connections: [],
            groups: [],
            view: { x: 0, y: 0, zoom: 1 },
        });
        expect(built.snapshot.nodes[0].media[0]).toEqual({
            kind: 'video',
            url: 'https://cdn.example.com/videos/clip1.mp4',
            thumbUrl: 'https://cdn.example.com/thumbnails/clip1.jpg',
        });
        expect(built.snapshot.nodes[1].media[0]).toEqual({
            kind: 'audio',
            url: 'https://cdn.example.com/Music/part1.mp3',
        });

        // 旧快照中 audio 误标为 image 时，解析也应自动纠偏为 audio
        const legacy = JSON.stringify({
            version: 1,
            createdAt: 1,
            updatedAt: 1,
            projectName: 'Legacy',
            view: { x: 0, y: 0, zoom: 1 },
            nodes: [
                {
                    id: 'n1',
                    type: 'preview',
                    x: 0,
                    y: 0,
                    width: 240,
                    height: 120,
                    media: [{ kind: 'image', url: 'https://cdn.example.com/audio/demo.mp3' }],
                },
            ],
            connections: [],
            groups: [],
        });
        expect(parseSharedCanvasSnapshot(legacy).nodes[0].media[0].kind).toBe('audio');
    });

    it('recovers playable video URLs from previewOssRemoteUrl, extensionless /videos/, vframe URLs, and OSS index resolver', () => {
        const nodes = [
            {
                id: 'vid_preview_remote',
                type: 'gen-video',
                x: 0,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_3',
                content: 'https://cdn.example.com/thumbnails/cover3.jpg',
                videoPosterUrl: 'https://cdn.example.com/thumbnails/cover3.jpg',
                settings: {
                    previewOssRemoteUrl: 'https://cdn.example.com/videos/clip3',
                    generatedImages: [
                        { fullUrl: 'asset://localhost/local.mp4', thumbUrl: 'https://cdn.example.com/thumbnails/cover3.jpg' },
                    ],
                },
            },
            {
                id: 'vid_vframe_only',
                type: 'gen-video',
                x: 400,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_vframe',
                content: 'https://cdn.example.com/videos/clip4.mp4?vframe/jpg/offset/1/w/512',
            },
            {
                id: 'vid_indexed_thumb',
                type: 'gen-video',
                x: 800,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_index',
                content: 'https://cdn.example.com/thumbnails/clip5.jpg',
            },
            {
                id: 'vid_poster_jpg_in_videos_dir',
                type: 'gen-video',
                x: 1200,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_poster_only',
                content: 'https://cdn.example.com/videos/poster_only.jpg',
            },
        ] as unknown as CanvasNode[];

        const built = buildSharedCanvasSnapshot(
            {
                projectName: '十万次心跳',
                nodes,
                connections: [],
                groups: [],
                view: { x: 0, y: 0, zoom: 1 },
            },
            undefined,
            {
                resolveOriginalUrl: (posterUrl) =>
                    posterUrl.endsWith('/thumbnails/clip5.jpg') ? 'https://cdn.example.com/videos/clip5.mp4' : null,
            },
        );

        expect(built.snapshot.nodes[0].media[0]).toEqual({
            kind: 'video',
            url: 'https://cdn.example.com/videos/clip3',
            thumbUrl: 'https://cdn.example.com/thumbnails/cover3.jpg',
        });
        expect(built.snapshot.nodes[1].media[0]).toEqual({
            kind: 'video',
            url: 'https://cdn.example.com/videos/clip4.mp4',
            thumbUrl: 'https://cdn.example.com/videos/clip4.mp4?vframe/jpg/offset/1/w/512',
        });
        expect(built.snapshot.nodes[2].media[0]).toEqual({
            kind: 'video',
            url: 'https://cdn.example.com/videos/clip5.mp4',
            thumbUrl: 'https://cdn.example.com/thumbnails/clip5.jpg',
        });
        expect(built.snapshot.nodes[3].media[0]).toEqual({
            kind: 'video-poster',
            url: 'https://cdn.example.com/videos/poster_only.jpg',
        });

        const legacyVframeSnapshot = JSON.stringify({
            version: 1,
            createdAt: 1,
            updatedAt: 1,
            projectName: 'LegacyVideo',
            view: { x: 0, y: 0, zoom: 1 },
            nodes: [
                {
                    id: 'n1',
                    type: 'gen-video',
                    x: 0,
                    y: 0,
                    width: 320,
                    height: 480,
                    media: [
                        {
                            kind: 'video-poster',
                            url: 'https://cdn.example.com/videos/legacy.mp4?vframe/jpg/offset/1/w/512',
                        },
                    ],
                },
                {
                    id: 'n2',
                    type: 'gen-video',
                    x: 400,
                    y: 0,
                    width: 320,
                    height: 480,
                    media: [
                        { kind: 'video-poster', url: 'https://cdn.example.com/thumbnails/p.jpg' },
                        { kind: 'video', url: 'https://cdn.example.com/videos/real.mp4' },
                    ],
                },
            ],
            connections: [],
            groups: [],
        });
        const parsed = parseSharedCanvasSnapshot(legacyVframeSnapshot);
        expect(parsed.nodes[0].media[0]).toEqual({
            kind: 'video',
            url: 'https://cdn.example.com/videos/legacy.mp4',
            thumbUrl: 'https://cdn.example.com/videos/legacy.mp4?vframe/jpg/offset/1/w/512',
        });
        expect(parsed.nodes[1].selectedMediaIndex).toBe(1);
    });

    it('sanitizes resolution labels strictly to pixel dimensions', () => {
        const nodes = [
            {
                id: 'img_res',
                type: 'gen-image',
                x: 0,
                y: 0,
                width: 320,
                height: 480,
                content: 'https://cdn.example.com/images/a.png',
                settings: { previewActualSize: '1440 x 2560' },
            },
            {
                id: 'vid_res',
                type: 'gen-video',
                x: 400,
                y: 0,
                width: 320,
                height: 480,
                content: 'https://cdn.example.com/videos/a.mp4',
                videoMeta: { duration: 5, w: 1080, h: 1920 },
                settings: { previewActualSize: 'sk-should-not-pass-through' },
            },
        ] as unknown as CanvasNode[];
        const built = buildSharedCanvasSnapshot({
            projectName: 'Resolution',
            nodes,
            connections: [],
            groups: [],
            view: { x: 0, y: 0, zoom: 1 },
        });
        expect(built.snapshot.nodes[0].resolution).toBe('1440×2560');
        expect(built.snapshot.nodes[1].resolution).toBe('1080×1920');
    });

    it('exports _sourceRemoteResultUrl, safe display settings, and hydrates back into real CanvasNodes', () => {
        const nodes = [
            {
                id: 'aud_real',
                type: 'gen-music',
                x: 0,
                y: 0,
                width: 320,
                height: 120,
                nodeName: '音频-P1',
                content: 'https://cdn.example.com/audio/p1.mp3',
                settings: { musicTitle: '十万次心跳 P1', duration: 24.05 },
            },
            {
                id: 'vid_source_remote',
                type: 'gen-video',
                x: 420,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_3',
                prompt: '严格以 @音频1 驱动粤语逐字精准对口型',
                content: 'https://cdn.example.com/thumbnails/vid3.jpg',
                videoPosterUrl: 'https://cdn.example.com/thumbnails/vid3.jpg',
                videoMeta: { duration: 25, w: 720, h: 1280 },
                settings: {
                    _sourceRemoteResultUrl: 'https://cdn.example.com/videos/vid3.mp4',
                    model: 'wan-3.0',
                    videoMode: 'omni',
                    resolution: '720P',
                    ratio: '9:16',
                    duration: '25',
                    veoFramesMode: false,
                    apiConfig: { apiKey: 'sk-secret-must-never-leak-123456' },
                },
            },
        ] as unknown as CanvasNode[];

        const built = buildSharedCanvasSnapshot({
            projectName: '十万次心跳',
            nodes,
            connections: [{ id: 'c1', from: 'aud_real', to: 'vid_source_remote', inputType: 'default' }],
            groups: [{ id: 'g1', name: 'MV', color: '#5da691', nodeIds: ['aud_real', 'vid_source_remote'] }],
            view: { x: 10, y: 20, zoom: 0.7 },
        });
        const videoSnap = built.snapshot.nodes[1];
        expect(videoSnap.media[0]).toEqual({
            kind: 'video',
            url: 'https://cdn.example.com/videos/vid3.mp4',
            thumbUrl: 'https://cdn.example.com/thumbnails/vid3.jpg',
        });
        expect(videoSnap.model).toBe('wan-3.0');
        expect(videoSnap.videoMode).toBe('omni');
        expect(videoSnap.videoResolution).toBe('720P');
        expect(videoSnap.duration).toBe('25s');
        expect(videoSnap.videoMeta).toEqual({ duration: 25, w: 720, h: 1280 });
        expect(built.snapshot.nodes[0].duration).toBe(24.05);

        const hydrated = hydrateSharedCanvasSnapshot(built.snapshot);
        expect(hydrated.nodes).toHaveLength(2);
        expect(hydrated.connections).toHaveLength(1);
        expect(hydrated.groups).toHaveLength(1);
        expect(hydrated.nodes[1].content).toBe('https://cdn.example.com/videos/vid3.mp4');
        expect(hydrated.nodes[1].previewType).toBe('video');
        expect((hydrated.nodes[1].settings as Record<string, unknown>)._isSharedPreviewNode).toBe(true);
        expect((hydrated.nodes[1].settings as Record<string, unknown>).model).toBe('wan-3.0');
        expect((hydrated.nodes[1].settings as Record<string, unknown>).resolution).toBe('720P');
        expect((hydrated.nodes[1].settings as Record<string, unknown>).duration).toBe('25s');
        expect((hydrated.nodes[1].settings as Record<string, unknown>).apiConfig).toBeUndefined();
    });

    it('preserves whitelisted provider displaySettings, normalizes bare video duration, and avoids generatedImages TDZ', () => {
        const nodes = [
            {
                id: 'vid_happywan',
                type: 'gen-video',
                x: 0,
                y: 0,
                width: 320,
                height: 480,
                nodeName: '生成视频_1',
                content: 'https://cdn.example.com/videos/hw1.mp4',
                videoMeta: { duration: 25, w: 720, h: 1280 },
                settings: {
                    model: 'wan-3.0',
                    ratio: '9:16',
                    resolution: '720P（低价版）',
                    seedance25WorkflowMode: 'reference',
                    seedanceOutputFormat: 'mp4',
                    wanAudio: true,
                    veoFramesMode: false,
                    generatedImages: [
                        // 故意不提供 thumbUrl / videoPosterUrl，覆盖此前 thumb 读取 playable 的 TDZ 崩溃分支
                        { fullUrl: 'https://cdn.example.com/videos/hw1.mp4' },
                    ],
                    apiKey: 'sk-secret-key-must-be-dropped-999999',
                },
            },
        ] as unknown as CanvasNode[];

        const built = buildSharedCanvasSnapshot({
            projectName: 'HappyWan 测试',
            nodes,
            connections: [],
            groups: [],
            view: { x: 0, y: 0, zoom: 1 },
        });
        expect(built.snapshot.nodes[0].duration).toBe('25s');
        expect(built.snapshot.nodes[0].videoResolution).toBe('720P（低价版）');
        expect(built.snapshot.nodes[0].displaySettings).toEqual({
            seedance25WorkflowMode: 'reference',
            seedanceOutputFormat: 'mp4',
            wanAudio: true,
        });

        // 模拟被篡改的远端 JSON 注入非白名单键或带地址值
        const tampered = JSON.stringify({
            ...built.snapshot,
            nodes: [
                {
                    ...built.snapshot.nodes[0],
                    duration: 25,
                    displaySettings: {
                        ...built.snapshot.nodes[0].displaySettings,
                        customVideoMode: 'https://evil.example.com/steal',
                        apiKey: 'sk-evil-1234567890123456',
                    },
                },
            ],
        });
        const parsed = parseSharedCanvasSnapshot(tampered);
        expect(parsed.nodes[0].displaySettings).toEqual({
            seedance25WorkflowMode: 'reference',
            seedanceOutputFormat: 'mp4',
            wanAudio: true,
        });

        const hydrated = hydrateSharedCanvasSnapshot(parsed);
        const st = hydrated.nodes[0].settings as Record<string, unknown>;
        expect(st.model).toBe('wan-3.0');
        expect(st.ratio).toBe('9:16');
        expect(st.resolution).toBe('720P（低价版）');
        expect(st.duration).toBe('25s');
        expect(st.seedance25WorkflowMode).toBe('reference');
        expect(st.seedanceOutputFormat).toBe('mp4');
        expect(st.wanAudio).toBe(true);
        expect(st.customVideoMode).toBeUndefined();
        expect(st.apiKey).toBeUndefined();
    });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    getGenNodeOssVideoPlaybackUrl,
    isOssVideoFrameProcessUrl,
    probeRemoteUrlLooksLikeImageNotVideo,
} from '../globalOssMaterial';
import type { CanvasNode } from '../../types';
const nativeProbe = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke: nativeProbe, convertFileSrc: (s: string) => s }));

describe('probeRemoteUrlLooksLikeImageNotVideo', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('uses a bounded native probe on desktop without browser CORS requests', async () => {
        vi.stubGlobal('window', { __TAURI__: {} });
        const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
        nativeProbe.mockResolvedValue({ contentType: 'video/mp4', bytes: [0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109] });
        expect(await probeRemoteUrlLooksLikeImageNotVideo('https://cdn.example.com/videos/test.mp4')).toBe(false);
        expect(nativeProbe).toHaveBeenCalledWith('probe_remote_media_prefix', { url: 'https://cdn.example.com/videos/test.mp4' });
        expect(fetchMock).not.toHaveBeenCalled();
        nativeProbe.mockResolvedValue({ contentType: 'video/mp4', bytes: [255, 216, 255, 224, 0, 0, 0, 0, 0, 0, 0, 0] });
        expect(await probeRemoteUrlLooksLikeImageNotVideo('https://cdn.example.com/videos/fake.mp4')).toBe(true);
        nativeProbe.mockRejectedValue(new Error('offline'));
        expect(await probeRemoteUrlLooksLikeImageNotVideo('https://cdn.example.com/videos/offline.mp4')).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('treats Qiniu vframe process URLs as image posters', async () => {
        const frame =
            'https://cdn.example.com/canvas-materials/videos/task.mp4?vframe/jpg/offset/1/w/512';
        expect(isOssVideoFrameProcessUrl(frame)).toBe(true);
        expect(await probeRemoteUrlLooksLikeImageNotVideo(frame)).toBe(true);
    });

    it('detects videos/*.mp4 that HEAD as image/jpeg (fake rehost)', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: RequestInfo, init?: RequestInit) => {
                const method = String(init?.method || 'GET').toUpperCase();
                if (method === 'HEAD') {
                    return {
                        ok: true,
                        status: 200,
                        headers: {
                            get: (name: string) => {
                                const key = name.toLowerCase();
                                if (key === 'content-type') return 'image/jpeg';
                                if (key === 'content-length') return '27681';
                                return null;
                            },
                        },
                    };
                }
                return {
                    ok: true,
                    status: 206,
                    arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]).buffer,
                    headers: { get: () => null },
                };
            }),
        );
        const fake =
            'http://tjgrkjtqn.hn-bkt.clouddn.com/canvas-materials/videos/1786215635493-qrfcsfbb-143293-5-726t7tpp9.mp4';
        expect(await probeRemoteUrlLooksLikeImageNotVideo(fake)).toBe(true);
    });

    it('accepts real mp4 via ftyp magic even if HEAD says video/mp4', async () => {
        // ISO BMFF: size(4) + 'ftyp'
        const ftyp = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_input: RequestInfo, init?: RequestInit) => {
                const method = String(init?.method || 'GET').toUpperCase();
                if (method === 'HEAD') {
                    return {
                        ok: true,
                        status: 200,
                        headers: {
                            get: (name: string) => {
                                const key = name.toLowerCase();
                                if (key === 'content-type') return 'video/mp4';
                                if (key === 'content-length') return '2456789';
                                return null;
                            },
                        },
                    };
                }
                return {
                    ok: true,
                    status: 206,
                    arrayBuffer: async () => ftyp.buffer,
                    headers: { get: () => null },
                };
            }),
        );
        const play = 'https://demo.qiniucdn.com/canvas-materials/videos/real-clip.mp4';
        expect(await probeRemoteUrlLooksLikeImageNotVideo(play)).toBe(false);
    });

    it('skips browser CORS probe for vidgen.x.ai result mp4', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const play =
            'https://vidgen.x.ai/xai-vidgen-bucket/xai-video-ebad699d-d44c-97e5-841a-3344cddc6fbb.mp4';
        expect(await probeRemoteUrlLooksLikeImageNotVideo(play)).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('recoverPlayableVideoUrlFromOssProcess', () => {
    it('keeps Expires/Signature when stripping snapshot process', async () => {
        const { recoverPlayableVideoUrlFromOssProcess } = await import('../globalOssMaterial');
        const signed =
            'https://my-bucket.oss-cn-guangzhou.aliyuncs.com/canvas-materials/videos/a.mp4?Expires=9&Signature=sig';
        const snapshot = `${signed}&x-oss-process=video/snapshot,t_1000,f_jpg,w_512,h_0,m_fast`;
        expect(recoverPlayableVideoUrlFromOssProcess(snapshot)).toBe(signed);
    });
});

describe('getGenNodeOssVideoPlaybackUrl rejects soft vframe posters', () => {
    it('prefers _ossRemoteUrl over thumbUrl soft CDN frame', () => {
        // qiniucdn 测试域会被 repair 成 http
        const play = 'http://demo.qiniucdn.com/canvas-materials/videos/clip.mp4';
        const soft = `${play}?vframe/jpg/offset/1/w/512`;
        const node = {
            id: 'v1',
            type: 'gen-video',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            content: soft,
            settings: {
                _ossRemoteUrl: play,
                _ossThumbnailUrl: soft,
                generatedImages: [{ fullUrl: play, thumbUrl: soft }],
            },
        } as CanvasNode;
        expect(getGenNodeOssVideoPlaybackUrl(node)).toBe(play);
    });

    it('never returns soft vframe as playback when remote missing', () => {
        const soft =
            'http://demo.qiniucdn.com/canvas-materials/videos/clip.mp4?vframe/jpg/offset/1/w/512';
        const node = {
            id: 'v2',
            type: 'gen-video',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            content: soft,
            settings: {
                generatedImages: [{ thumbUrl: soft, fullUrl: soft }],
            },
        } as CanvasNode;
        expect(getGenNodeOssVideoPlaybackUrl(node)).toBeNull();
    });
});

describe('empty Alt-copy gen-video does not inherit history posters by play URL', () => {
    it('ignores same OSS play URL when the copy has no own generated output', async () => {
        const { pickHistoryOssVideoPosterForNode, genNodeHasOwnGeneratedOutput } = await import(
            '../globalOssMaterial'
        );
        const play = 'https://cdn.example.com/canvas-materials/videos/camp.mp4';
        const poster = 'https://cdn.example.com/canvas-materials/thumbnails/camp.jpg';
        const copy = {
            id: 'video-copy',
            type: 'gen-video',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            content: '',
            settings: {
                previewOssRemoteUrl: play,
            },
        } as CanvasNode;
        expect(genNodeHasOwnGeneratedOutput(copy)).toBe(false);
        expect(
            pickHistoryOssVideoPosterForNode(
                [
                    {
                        id: 'task-1',
                        type: 'video',
                        sourceNodeId: 'video-original',
                        url: play,
                        _ossRemoteUrl: play,
                        videoPosterUrl: poster,
                        status: 'completed',
                        progress: 100,
                        time: '',
                        modelName: 'sora',
                    } as import('../../types').HistoryItem,
                ],
                copy,
            ),
        ).toBe('');
    });
});

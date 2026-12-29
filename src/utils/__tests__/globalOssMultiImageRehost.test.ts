import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    tauri: true,
    provider: 'qiniu' as 'qiniu' | 'aliyun-oss' | 'pos' | 'cloudinary',
    qiniuTransferMock: vi.fn(),
    genericTransferMock: vi.fn(),
}));

vi.mock('../openAiImageHosting', () => ({
    takeNativeHostedOpenAiImage: () => null,
}));

vi.mock('../tauriProxy', () => ({
    isTauriEnvironment: () => state.tauri,
    fetchWithTauriProxy: vi.fn(),
}));

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        isGlobalOssUploadEnabled: () => true,
        loadMediaHostingOssConfig: () => ({
            globalUploadEnabled: true,
            provider: state.provider,
            bucket: 'bucket',
            endpoint: 'z0',
            accessKeyId: 'ak',
            accessKeySecret: 'sk',
            qiniuDomain: 'https://qiaodoumayijiang.online',
            pathPrefix: 'canvas-materials',
        }),
        getMediaHostingProvider: () => state.provider,
        transferRemoteImageUrlToGlobalMaterialQiniuWithThumb: (...args: unknown[]) =>
            state.qiniuTransferMock(...args),
        transferRemoteUrlToGlobalMaterialHosting: (...args: unknown[]) =>
            state.genericTransferMock(...args),
    };
});

import {
    canConcurrentlyRehostRemoteImagesInNativeBackend,
    resolveGenImageUrlsViaGlobalOss,
} from '../globalOssMaterial';

describe('resolveGenImageUrlsViaGlobalOss native concurrency', () => {
    beforeEach(() => {
        state.tauri = true;
        state.provider = 'qiniu';
        state.qiniuTransferMock.mockReset();
        state.genericTransferMock.mockReset();
    });

    it('detects when native Rust concurrency is safe vs when WebView serial mode must be kept', () => {
        const httpsUrls = [
            'https://cdn.soonstudio.ai/mj/0.png',
            'https://cdn.soonstudio.ai/mj/1.png',
            'https://cdn.soonstudio.ai/mj/2.png',
            'https://cdn.soonstudio.ai/mj/3.png',
        ];
        expect(canConcurrentlyRehostRemoteImagesInNativeBackend(httpsUrls)).toBe(true);

        state.provider = 'aliyun-oss';
        expect(canConcurrentlyRehostRemoteImagesInNativeBackend(httpsUrls)).toBe(true);

        state.provider = 'pos';
        expect(canConcurrentlyRehostRemoteImagesInNativeBackend(httpsUrls)).toBe(false);

        state.provider = 'cloudinary';
        expect(canConcurrentlyRehostRemoteImagesInNativeBackend(httpsUrls)).toBe(false);

        state.provider = 'qiniu';
        expect(canConcurrentlyRehostRemoteImagesInNativeBackend([httpsUrls[0]])).toBe(false);
        expect(
            canConcurrentlyRehostRemoteImagesInNativeBackend([
                httpsUrls[0],
                'data:image/png;base64,AAAA',
            ]),
        ).toBe(false);

        state.tauri = false;
        expect(canConcurrentlyRehostRemoteImagesInNativeBackend(httpsUrls)).toBe(false);
    });

    it('rehosts 4 Qiniu HTTPS images concurrently while preserving output order and slot-0 early display callback', async () => {
        const urls = [0, 1, 2, 3].map((i) => `https://cdn.soonstudio.ai/mj-v9/${i}.png`);
        let inFlight = 0;
        let peakInFlight = 0;
        const resolvers: Array<() => void> = [];

        state.qiniuTransferMock.mockImplementation(
            (
                sourceUrl: string,
                _fileName: string,
                _mime: string,
                onThumbReady?: (ready: { displayUrl: string; imageWidth: number; imageHeight: number }) => void,
            ) => {
                inFlight += 1;
                peakInFlight = Math.max(peakInFlight, inFlight);
                const idx = urls.indexOf(sourceUrl);
                const thumbUrl = `https://qiaodoumayijiang.online/canvas-materials/thumbnails/t-${idx}-list.jpg`;
                const remoteUrl = `https://qiaodoumayijiang.online/canvas-materials/images/img-${idx}.png`;
                onThumbReady?.({ displayUrl: thumbUrl, imageWidth: 1024, imageHeight: 1024 });
                return new Promise((resolve) => {
                    resolvers[idx] = () => {
                        inFlight -= 1;
                        resolve({
                            remoteUrl,
                            displayUrl: thumbUrl,
                            thumbnailAttempted: true,
                            imageWidth: 1024,
                            imageHeight: 1024,
                        });
                    };
                });
            },
        );

        const readyCalls: Array<{ index?: number; displayUrl: string }> = [];
        const promise = resolveGenImageUrlsViaGlobalOss(urls, 'task-v9', {
            onDisplayReady: (partial) => {
                readyCalls.push({ index: partial.index, displayUrl: partial.displayUrl });
            },
        });

        // Wait until all 4 native transfers have been kicked off in parallel
        for (let tick = 0; tick < 50 && resolvers.filter(Boolean).length < 4; tick += 1) {
            await new Promise((resolve) => setTimeout(resolve, 2));
        }
        expect(peakInFlight).toBe(4);

        // Complete in reverse order (3 -> 2 -> 1 -> 0) to verify index order preservation
        resolvers[3]();
        resolvers[2]();
        resolvers[1]();
        resolvers[0]();

        const pairs = await promise;
        expect(pairs).not.toBeNull();
        expect(pairs!.map((p) => p.remoteUrl)).toEqual([
            'https://qiaodoumayijiang.online/canvas-materials/images/img-0.png',
            'https://qiaodoumayijiang.online/canvas-materials/images/img-1.png',
            'https://qiaodoumayijiang.online/canvas-materials/images/img-2.png',
            'https://qiaodoumayijiang.online/canvas-materials/images/img-3.png',
        ]);
        expect(readyCalls).toEqual([
            {
                index: 0,
                displayUrl: 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/t-0-list.jpg',
            },
        ]);
    });

    it('keeps non-Tauri / non-native providers serial (peak in-flight = 1)', async () => {
        state.tauri = false;
        state.provider = 'qiniu';
        const urls = [0, 1, 2].map((i) => `https://cdn.soonstudio.ai/mj-v9/serial-${i}.png`);
        let inFlight = 0;
        let peakInFlight = 0;

        state.qiniuTransferMock.mockImplementation(async (sourceUrl: string) => {
            inFlight += 1;
            peakInFlight = Math.max(peakInFlight, inFlight);
            const idx = urls.indexOf(sourceUrl);
            await new Promise((resolve) => setTimeout(resolve, 10));
            inFlight -= 1;
            return {
                remoteUrl: `https://qiaodoumayijiang.online/canvas-materials/images/serial-${idx}.png`,
                displayUrl: `https://qiaodoumayijiang.online/canvas-materials/thumbnails/serial-${idx}-list.jpg`,
                thumbnailAttempted: true,
                imageWidth: 1024,
                imageHeight: 1024,
            };
        });

        const pairs = await resolveGenImageUrlsViaGlobalOss(urls, 'task-serial');
        expect(peakInFlight).toBe(1);
        expect(pairs?.map((p) => p.remoteUrl)).toEqual([
            'https://qiaodoumayijiang.online/canvas-materials/images/serial-0.png',
            'https://qiaodoumayijiang.online/canvas-materials/images/serial-1.png',
            'https://qiaodoumayijiang.online/canvas-materials/images/serial-2.png',
        ]);
    });
});

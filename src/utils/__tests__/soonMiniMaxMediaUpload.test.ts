import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchWithTauriProxyMock = vi.fn();
const uploadFileToGlobalMaterialImagesOssMock = vi.fn();
const uploadFileToGlobalMaterialVideosOssMock = vi.fn();
const uploadFileToGlobalMaterialMusicOssMock = vi.fn();
const isGlobalOssUploadEnabledMock = vi.fn(() => false);
const isMediaHostingConfiguredMock = vi.fn(() => false);

vi.mock('../tauriProxy', () => ({
    fetchWithTauriProxy: (...args: unknown[]) => fetchWithTauriProxyMock(...args),
}));

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        isGlobalOssUploadEnabled: () => isGlobalOssUploadEnabledMock(),
        isMediaHostingConfigured: () => isMediaHostingConfiguredMock(),
        assertMediaHostingUploadReady: vi.fn(),
        uploadFileToGlobalMaterialImagesOss: (...args: unknown[]) => uploadFileToGlobalMaterialImagesOssMock(...args),
        uploadFileToGlobalMaterialVideosOss: (...args: unknown[]) => uploadFileToGlobalMaterialVideosOssMock(...args),
        uploadFileToGlobalMaterialMusicOss: (...args: unknown[]) => uploadFileToGlobalMaterialMusicOssMock(...args),
        isQiniuPublicHttpUrl: (u: string) => u.includes('qiaodoumayijiang.online'),
    };
});

import {
    isSoonStudioMediaBaseUrl,
    resolveFalMediaUrl,
    resolveMiniMaxH3MediaUrl,
} from '../agentAliyunOssMedia';

const TINY_PNG_DATA_URL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeLargePngDataUrl(): string {
    const raw = Buffer.alloc(52 * 1024);
    // PNG magic header + IHDR (512x512)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(raw, 0);
    return `data:image/png;base64,${raw.toString('base64')}`;
}

describe('Soon MiniMax media resolution', () => {
    beforeEach(() => {
        fetchWithTauriProxyMock.mockReset();
        uploadFileToGlobalMaterialImagesOssMock.mockReset();
        uploadFileToGlobalMaterialVideosOssMock.mockReset();
        uploadFileToGlobalMaterialMusicOssMock.mockReset();
        isGlobalOssUploadEnabledMock.mockReturnValue(false);
        isMediaHostingConfiguredMock.mockReturnValue(false);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('detects SoonStudio gateway hosts', () => {
        expect(isSoonStudioMediaBaseUrl('https://soonstudio.ai')).toBe(true);
        expect(isSoonStudioMediaBaseUrl('https://api.soonstudio.ai')).toBe(true);
        expect(isSoonStudioMediaBaseUrl('https://api-hk.soonstudio.ai/v1')).toBe(true);
        expect(isSoonStudioMediaBaseUrl('https://ai.comfly.org')).toBe(false);
    });

    it('passes remote HTTPS URLs (including Qiniu/OSS) through on Soon without calling /v1/files', async () => {
        const qiniuUrl = 'https://qiaodoumayijiang.online/material/images/cat.png';
        const resolved = await resolveMiniMaxH3MediaUrl(qiniuUrl, {
            perNodeOss: false,
            apiKey: 'sk-soon_fixture',
            baseUrl: 'https://soonstudio.ai',
            mediaType: 'image',
            allowInlineImageDataUrl: true,
        });
        expect(resolved).toBe(qiniuUrl);
        expect(fetchWithTauriProxyMock).not.toHaveBeenCalled();
    });

    it('inlines local image data URLs for Soon MiniMax-H3 without calling /v1/files', async () => {
        const resolved = await resolveMiniMaxH3MediaUrl(TINY_PNG_DATA_URL, {
            perNodeOss: false,
            apiKey: 'sk-soon_fixture',
            baseUrl: 'https://api.soonstudio.ai',
            mediaType: 'image',
            allowInlineImageDataUrl: true,
        });
        expect(resolved).toBe(TINY_PNG_DATA_URL);
        expect(fetchWithTauriProxyMock).not.toHaveBeenCalled();
    });

    it('rejects local media on Soon with actionable guidance instead of hitting disabled /v1/files', async () => {
        await expect(
            resolveMiniMaxH3MediaUrl(TINY_PNG_DATA_URL, {
                perNodeOss: false,
                apiKey: 'sk-soon_fixture',
                baseUrl: 'https://api.soonstudio.ai',
                mediaType: 'image',
                allowInlineImageDataUrl: false,
            }),
        ).rejects.toThrow(/\/v1\/files 已禁用/);

        await expect(
            resolveMiniMaxH3MediaUrl('blob:https://app.local/video-1', {
                perNodeOss: false,
                apiKey: 'sk-soon_fixture',
                baseUrl: 'https://api.soonstudio.ai',
                mediaType: 'video',
            }),
        ).rejects.toThrow(/图床/);

        expect(fetchWithTauriProxyMock).not.toHaveBeenCalled();
    });

    it('keeps Comfly /v1/files rehost for non-Soon gateways', async () => {
        fetchWithTauriProxyMock.mockResolvedValue(
            new Response(JSON.stringify({ url: 'https://ai.comfly.org/v1/files/file_1/content' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            }),
        );

        const resolved = await resolveMiniMaxH3MediaUrl(TINY_PNG_DATA_URL, {
            perNodeOss: false,
            apiKey: 'sk-comfly_fixture',
            baseUrl: 'https://ai.comfly.org',
            mediaType: 'image',
        });

        expect(resolved).toBe('https://ai.comfly.org/v1/files/file_1/content');
        expect(fetchWithTauriProxyMock).toHaveBeenCalledTimes(1);
        expect(fetchWithTauriProxyMock.mock.calls[0][0]).toBe('https://ai.comfly.org/v1/files');
    });

    it('resolveFalMediaUrl and resolveMiniMaxH3MediaUrl upload local images to OSS when global OSS is enabled instead of calling Soon /v1/files', async () => {
        isGlobalOssUploadEnabledMock.mockReturnValue(true);
        isMediaHostingConfiguredMock.mockReturnValue(true);
        uploadFileToGlobalMaterialImagesOssMock.mockResolvedValue('https://oss.example.com/material/images/cat.png');
        const largePng = makeLargePngDataUrl();

        const falResolved = await resolveFalMediaUrl(largePng, {
            apiKey: 'sk-soon_fixture',
            baseUrl: 'https://api.soonstudio.ai',
            mediaType: 'image',
        });
        const h3Resolved = await resolveMiniMaxH3MediaUrl(largePng, {
            perNodeOss: true,
            apiKey: 'sk-soon_fixture',
            baseUrl: 'https://soonstudio.ai',
            mediaType: 'image',
            allowInlineImageDataUrl: true,
        });

        expect(falResolved).toBe('https://oss.example.com/material/images/cat.png');
        expect(h3Resolved).toBe('https://oss.example.com/material/images/cat.png');
        expect(uploadFileToGlobalMaterialImagesOssMock).toHaveBeenCalledTimes(2);
        expect(fetchWithTauriProxyMock).not.toHaveBeenCalled();
    });
});

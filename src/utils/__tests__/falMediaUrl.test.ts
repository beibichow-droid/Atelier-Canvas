import { beforeEach, expect, it, vi } from 'vitest';

const { upload, uploadVideo } = vi.hoisted(() => ({ upload: vi.fn(), uploadVideo: vi.fn() }));
vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: upload }));
vi.mock('../videoUploader', () => ({ uploadVideoFile: uploadVideo }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: {} }));
import { resolveFalMediaUrl } from '../agentAliyunOssMedia';

const opts = { apiKey: 'test-key', baseUrl: 'https://soonstudio.ai', mediaType: 'video' as const };

beforeEach(() => vi.resetAllMocks());

it.each([
    'https://bucket.oss-cn-hangzhou.aliyuncs.com/material/videos/ref.mp4',
    'https://cdn.example.test/canvas-materials/v/ref_raw.mp4',
])('sends public video URLs to Fal as-is: %s', async (url) => {
    await expect(resolveFalMediaUrl(url, opts)).resolves.toBe(url);
    expect(uploadVideo).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
});

it('uploads local videos for Soon site gateways to api.soonstudio.ai', async () => {
    uploadVideo.mockResolvedValue('https://api.soonstudio.ai/files/v.mp4');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['x'], { type: 'video/mp4' }))));
    await resolveFalMediaUrl('blob:http://localhost/video', { ...opts, baseUrl: 'https://soonstudio.ai/fal' });
    expect(uploadVideo.mock.calls[0]?.[3]).toBe('https://api.soonstudio.ai');
    vi.unstubAllGlobals();
});

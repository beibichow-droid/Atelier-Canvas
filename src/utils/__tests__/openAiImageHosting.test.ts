import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { fetchWithTauriProxy } from '../tauriProxy';
import { isOfficialOpenAiImageRequest, takeNativeHostedOpenAiImage } from '../openAiImageHosting';

const { plan } = vi.hoisted(() => ({ plan: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../mediaHostingOss', () => ({ buildNativeOpenAiImageHostingPlan: plan }));
const url = 'https://api.openai.com/v1/images/edits';
beforeEach(() => {
    vi.stubGlobal('window', { __TAURI__: {}, location: { hostname: 'localhost', protocol: 'http:' }, addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
    vi.stubGlobal('FileReader', class {
        result = ''; onload?: () => void;
        async readAsDataURL(blob: Blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload?.(); }
    });
    plan.mockReturnValue({ command: 'oss_put_object', args: { object_key: 'canvas/images/unique.png' } });
    vi.mocked(invoke).mockResolvedValue({ status: 200, headers: {}, body: '{"data":[{"url":"https://host.test/image.png"}]}' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each(['generations', 'edits'])('keeps official %s responses URL-only through the native transport', async endpoint => {
    const body = endpoint === 'edits' ? new FormData() : '{}';
    if (body instanceof FormData) { body.set('model', 'gpt-image-2.6-flare'); body.append('image[]', new Blob(['fixture'], { type: 'image/png' }), 'ref.png'); }
    const response = await fetchWithTauriProxy(`https://api.openai.com/v1/images/${endpoint}`, { method: 'POST', body });
    expect(await response.json()).toEqual({ data: [{ url: 'https://host.test/image.png' }] });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(vi.mocked(invoke).mock.calls[0][0]).toBe('proxy_openai_image_to_host');
    const input = vi.mocked(invoke).mock.calls[0][1] as any;
    expect(input.upload.command).toBe('oss_put_object');
    if (endpoint === 'edits') expect(input.args.formData).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'image[]' })]));
});

it('uses the previous transport when hosting is disabled or the native command is absent', async () => {
    plan.mockReturnValueOnce(null);
    await fetchWithTauriProxy(url, { method: 'POST', body: '{}' });
    expect(vi.mocked(invoke).mock.calls[0][0]).toBe('proxy_fetch_raw');
    vi.mocked(invoke).mockClear().mockRejectedValueOnce('Command proxy_openai_image_to_host not found');
    await fetchWithTauriProxy(url, { method: 'POST', body: '{}' });
    expect(vi.mocked(invoke).mock.calls.map(call => call[0])).toEqual(['proxy_openai_image_to_host', 'proxy_fetch_raw']);
});

it('never resends a paid generation after a native network failure', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Read body failed: connection reset'));
    await fetchWithTauriProxy(url, { method: 'POST', body: '{}' }).catch(() => {});
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(vi.mocked(invoke).mock.calls[0][0]).toBe('proxy_openai_image_to_host');
});

it('isolates routing from third-party hosts, chat, GET and invalid URLs', () => {
    for (const target of ['https://api.openai.com.evil.test/v1/images/edits', 'https://gateway.test/v1/images/edits', 'https://api.openai.com/v1/responses', 'invalid']) {
        expect(isOfficialOpenAiImageRequest(target, 'POST')).toBe(false);
    }
    expect(isOfficialOpenAiImageRequest(url, 'GET')).toBe(false);
});

it('hands off native thumbnails and original dimensions without uploading the image twice', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ status: 200, headers: {}, body: JSON.stringify({ data: [{
        url: 'https://host.test/images/native.png', hosting_thumbnail_url: 'https://host.test/thumbnails/native-list.jpg',
        hosting_width: 2048, hosting_height: 1536,
    }] }) });
    await fetchWithTauriProxy(url, { method: 'POST', body: '{}' });
    const { uploadRemoteImageResultToGlobalOss } = await import('../globalOssMaterial');
    const ready = vi.fn();
    expect(await uploadRemoteImageResultToGlobalOss('https://host.test/images/native.png', 'fixture', { onDisplayReady: ready })).toEqual({
        remoteUrl: 'https://host.test/images/native.png', displayUrl: 'https://host.test/thumbnails/native-list.jpg', imageWidth: 2048, imageHeight: 1536,
    });
    expect(ready).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(takeNativeHostedOpenAiImage('https://host.test/images/native.png')).toBeUndefined();
});

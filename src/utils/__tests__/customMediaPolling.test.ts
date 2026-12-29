import { expect, it, vi } from 'vitest';
import { importCustomMediaExample } from '../../config/customMediaImport';
import { normalizeCustomMediaResponse, validateCustomMediaProtocol } from '../../config/customMediaProtocol';
import { resolveCustomMediaPollResponse } from '../customMediaPolling';
import { fetchWithTauriProxy } from '../tauriProxy';
import { matchAsyncMediaExamples } from '../../features/apiAccess/asyncMediaExamples';
import { createCustomMediaProtocol } from '../../config/customMediaProtocol';

vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
const protocol = () => importCustomMediaExample(`curl https://queue.fal.run/bytedance/video-model/image-to-video -H 'Authorization: Key fixture' --json '{"prompt":"example"}'`).protocol;
const run = (data: unknown, fetcher = vi.fn(async () => Response.json({ video: { url: 'https://cdn.test/final.mp4' } })), signal?: AbortSignal) =>
    resolveCustomMediaPollResponse(data, protocol(), 'https://queue.fal.run', 'fixture', 'real/id', undefined, signal, fetcher);

it('configures the owner/app Fal Queue paths and validates the extra result read', () => {
    const p = protocol();
    expect(p.poll?.path).toBe('/bytedance/video-model/requests/{id}/status');
    expect(p.poll?.result?.path).toBe('/bytedance/video-model/requests/{id}');
    expect(validateCustomMediaProtocol(p)).toBeNull();
    expect(normalizeCustomMediaResponse({ request_id: 'real', status: 'IN_QUEUE', video: { url: 'https://cdn.test/preview.mp4' } }, p)).toMatchObject({ task_id: 'real', status: 'PROCESSING' });
    expect(normalizeCustomMediaResponse({ request_id: 'real', status: 'COMPLETED' }, p)).toMatchObject({ task_id: 'real', status: 'PROCESSING' });
});

it('does not read results while queued/running/failed and accepts results only after the configured success state', async () => {
    const fetcher = vi.fn(async () => Response.json({ video: { url: 'https://cdn.test/final.mp4' } }));
    for (const status of ['IN_QUEUE', 'IN_PROGRESS', 'FAILED']) {
        expect((await run({ status }, fetcher)).status).toBe(status === 'FAILED' ? 'FAILED' : 'PROCESSING');
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect(await run({ status: 'COMPLETED', response_url: 'https://untrusted.test/steal-key' }, fetcher)).toMatchObject({ status: 'SUCCESS', data: [{ url: 'https://cdn.test/final.mp4' }] });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('https://queue.fal.run/bytedance/video-model/requests/real%2Fid', expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ Authorization: 'Key fixture' }) }));
});

it('recognizes Fal completed errors before fetching a result', async () => {
    const fetcher = vi.fn();
    expect(await run({ status: 'COMPLETED', error: 'provider rejected' }, fetcher)).toMatchObject({ status: 'FAILED', error: { message: 'provider rejected' } });
    expect(fetcher).not.toHaveBeenCalled();
});

it.each([401, 403, 404, 429, 500])('keeps the remote task on result HTTP %s and never resubmits generation', async status => {
    const fetcher = vi.fn(async () => new Response('', { status }));
    expect((await run({ status: 'COMPLETED' }, fetcher)).status).toBe([404, 429, 500].includes(status) ? 'PROCESSING' : 'FAILED');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).not.toBe('https://queue.fal.run/bytedance/video-model/image-to-video');
});

it('does not treat non-JSON pages or empty final results as completed video', async () => {
    expect((await run({ status: 'COMPLETED' }, vi.fn(async () => new Response('<html>error</html>')))).status).toBe('FAILED');
    expect((await run({ status: 'COMPLETED' }, vi.fn(async () => Response.json({ usage: 1 })))).status).toBe('FAILED');
});

it('honors cancellation before result retrieval', async () => {
    const controller = new AbortController(); controller.abort();
    const fetcher = vi.fn();
    await expect(run({ status: 'COMPLETED' }, fetcher, controller.signal)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
});

it('uses the production proxy and request gate for the final result read', async () => {
    vi.mocked(fetchWithTauriProxy).mockResolvedValueOnce(Response.json({ video: { url: 'https://cdn.test/gated.mp4' } }));
    const result = await resolveCustomMediaPollResponse({ status: 'COMPLETED' }, protocol(), 'https://queue.fal.run', 'fixture', 'gated-task');
    expect(result).toMatchObject({ status: 'SUCCESS', data: [{ url: 'https://cdn.test/gated.mp4' }] });
    expect(fetchWithTauriProxy).toHaveBeenCalledExactlyOnceWith('https://queue.fal.run/bytedance/video-model/requests/gated-task',
        expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) }));
});

it('binds the real task ID in POST result queries without resubmitting the generation body', async () => {
    const p = protocol();
    p.poll!.result = { path: '/own/results', method: 'POST', body: { task_id: '$taskId', workspace: 'mine' } };
    const fetcher = vi.fn(async () => Response.json({ video: { url: 'https://cdn.test/final.mp4' } }));
    expect((await resolveCustomMediaPollResponse({ status: 'COMPLETED' }, p, 'https://queue.fal.run', 'fixture', 'real-task', undefined, undefined, fetcher)).status).toBe('SUCCESS');
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('https://queue.fal.run/own/results', expect.objectContaining({ method: 'POST', body: '{"task_id":"real-task","workspace":"mine"}' }));
});

it('retrieves multi-image URL and Base64 results using the image provider examples and exact POST fields', async () => {
    const next = matchAsyncMediaExamples({ id: 'image-task', type: 'Image', isCustom: true, provider: 'Images', modelName: 'my-image',
        key: 'image-key', url: 'https://image.test/proxy/v1', customProtocol: createCustomMediaProtocol() }, {
        submitResponse: '{"payload":{"job_id":12}}', queryRequest: 'https://image.test/jobs/12/status', queryResponse: '{"state":"READY"}',
        resultRequest: `curl https://image.test/own/image-result --json '{"job_id":12,"workspace":"images"}'`,
        resultResponse: '{"outputs":[{"url":"https://cdn.test/one.png"},{"b64_json":"aA=="}]}' });
    const fetcher = vi.fn(async () => Response.json({ outputs: [{ url: 'https://cdn.test/one.png' }, { b64_json: 'aA==' }] }));
    expect((await resolveCustomMediaPollResponse({ state: 'RUNNING' }, next.customProtocol!, next.url, next.key, '42', undefined, undefined, fetcher)).status).toBe('PROCESSING');
    expect(fetcher).not.toHaveBeenCalled();
    const result = await resolveCustomMediaPollResponse({ state: 'READY' }, next.customProtocol!, next.url, next.key, '42', undefined, undefined, fetcher);
    expect(result).toMatchObject({ status: 'SUCCESS', data: [{ url: 'https://cdn.test/one.png' }, { url: 'data:image/png;base64,aA==' }] });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('https://image.test/own/image-result', expect.objectContaining({ method: 'POST', body: '{"job_id":42,"workspace":"images"}',
        headers: expect.objectContaining({ Authorization: 'Bearer image-key' }) }));
});

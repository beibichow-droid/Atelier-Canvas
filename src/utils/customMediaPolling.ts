import { customMediaPollRequest, normalizeCustomMediaResponse, readCustomMediaPath, type CustomMediaProtocol } from '../config/customMediaProtocol';
import { fetchWithTauriProxy } from './tauriProxy';
import { runGenerationPollRequest } from './pollRequestGate';

/** A completed status may require one more read; submitting generation is never retried here. */
export async function resolveCustomMediaPollResponse(data: unknown, protocol: CustomMediaProtocol,
    baseUrl: string, apiKey: string, taskId: string, requestHeaders?: Record<string, string>, signal?: AbortSignal,
    fetcher?: (url: string, options: RequestInit) => Promise<Response>): Promise<Record<string, unknown>> {
    signal?.throwIfAborted();
    const poll = protocol.poll;
    if (!poll?.result) return normalizeCustomMediaResponse(data, protocol, true, baseUrl);
    const status = String(readCustomMediaPath(data, poll.statusPath)[0] ?? '').toLowerCase();
    const error = protocol.errorPath ? readCustomMediaPath(data, protocol.errorPath)[0] : undefined;
    if (error && typeof error === 'string' && /error|fail/i.test(protocol.errorPath || '')) return { status: 'FAILED', error: { message: error } };
    if (poll.failureValues.some(value => value.toLowerCase() === status) || !poll.successValues.some(value => value.toLowerCase() === status)) {
        return normalizeCustomMediaResponse(data, protocol, true, baseUrl);
    }
    signal?.throwIfAborted();
    const request = customMediaPollRequest(protocol, baseUrl, apiKey, taskId, requestHeaders, true);
    const response = fetcher ? await fetcher(request.url, { ...request.options, signal })
        : await runGenerationPollRequest(async timeoutSignal => {
            const result = await fetchWithTauriProxy(request.url, { ...request.options, signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal });
            const text = await result.text();
            return new Response(text || null, { status: result.status, headers: result.headers });
        }, 'fast', `custom-result:${baseUrl}:${taskId}`);
    signal?.throwIfAborted();
    if (!response.ok) {
        if (response.status === 404 || response.status === 409 || response.status === 429 || response.status >= 500) return { status: 'PROCESSING' };
        return { status: 'FAILED', error: { message: `结果查询失败：HTTP ${response.status}` } };
    }
    let result: unknown;
    try { result = await response.json(); }
    catch { signal?.throwIfAborted(); return { status: 'FAILED', error: { message: '结果查询接口未返回有效 JSON，请核对结果接口与图片/视频字段' } }; }
    let normalized: Record<string, unknown>;
    try { normalized = normalizeCustomMediaResponse(result, protocol, false, baseUrl); }
    catch (cause) { return { status: 'FAILED', error: { message: cause instanceof Error ? cause.message : '结果接口没有返回图片或视频' } }; }
    if (normalized.status === 'PROCESSING') return normalized;
    if (normalized.status !== 'SUCCESS' && normalized.status !== 'FAILED') throw new Error('结果接口没有返回图片或视频');
    return normalized;
}

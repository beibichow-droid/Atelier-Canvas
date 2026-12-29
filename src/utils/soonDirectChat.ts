import { sharedEndpointId } from '../config/endpointConnections';

/** Soon 直连模型页的协议，模型 ID 与 OpenRouter / Runware 目录分开。 */
export function soonDirectChatProtocol(baseUrl?: string, modelName?: string, modelId = modelName): 'responses' | 'chat' | undefined {
    if (modelId !== modelName || !baseUrl || sharedEndpointId(baseUrl) !== 'soonstudio') return;
    if (modelName === 'gemini-4-neon' || modelName === 'kimi-k3.1-pro' || modelName === 'deepseek-v4.1-flash') return 'chat';
    if (modelName === 'gpt-6.3-astra' || modelName === 'gpt-6.2-astra' || modelName === 'gpt-6.2-sol' || modelName === 'gpt-6.1-terra') return 'responses';
}

/** Soon 自身用 URL 或请求体识别模型，模型页同时指定 x-studio-request-model。 */
export function withSoonDirectChatHeaders(url: string, init: RequestInit): RequestInit {
    if (init.method?.toUpperCase() !== 'POST' || sharedEndpointId(url) !== 'soonstudio') return init;
    const path = new URL(url).pathname;
    let model = path.match(/^\/v1beta\/models\/([^/:]+):(?:streamGenerateContent|generateContent)$/)?.[1];
    if (!model) {
        if (!/^\/v1\/(?:responses|chat\/completions)\/?$/.test(path) || typeof init.body !== 'string') return init;
        try { model = JSON.parse(init.body)?.model; } catch { return init; }
    }
    if (!model || !soonDirectChatProtocol(url, model)) return init;
    const headers = new Headers(init.headers);
    headers.set('x-studio-request-model', model);
    return { ...init, headers };
}

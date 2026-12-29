/**
 * API 代理服务
 * 在 Tauri 环境中使用后端代理，在开发环境中使用 Vite 代理
 */

import { isTauriApp, getDashScopeUrl, proxyApiRequest } from '../utils/environment';

export interface ProxyRequestOptions {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: any;
}

export interface ProxyResponse<T = any> {
    success: boolean;
    data?: T;
    error?: string;
    status?: number;
}

/**
 * 通过代理发送 API 请求
 * 在 Tauri 环境中使用后端代理，在开发环境中使用 Vite 代理
 */
export async function sendProxyRequest<T = any>(
    options: ProxyRequestOptions
): Promise<ProxyResponse<T>> {
    const {
        path,
        method = 'POST',
        headers = {},
        body,
    } = options;

    try {
        if (isTauriApp()) {
            // 在 Tauri 环境中使用后端代理
            console.log('[API Proxy] Using Tauri backend proxy for:', path);
            
            const bodyStr = body ? JSON.stringify(body) : undefined;
            const responseText = await proxyApiRequest(path, method, headers, bodyStr);
            
            try {
                const data = JSON.parse(responseText);
                return {
                    success: true,
                    data,
                };
            } catch (e) {
                return {
                    success: true,
                    data: responseText as any,
                };
            }
        } else {
            // 在开发环境中使用 Vite 代理或直接请求
            console.log('[API Proxy] Using fetch for:', path);
            
            const url = getDashScopeUrl(path);
            const response = await fetch(url, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    ...headers,
                },
                body: body ? JSON.stringify(body) : undefined,
            });

            if (!response.ok) {
                const errorText = await response.text();
                return {
                    success: false,
                    error: `HTTP ${response.status}: ${errorText}`,
                    status: response.status,
                };
            }

            const data = await response.json();
            return {
                success: true,
                data,
            };
        }
    } catch (error) {
        console.error('[API Proxy] Request failed:', error);
        return {
            success: false,
            error: String(error),
        };
    }
}

/**
 * 代理 DashScope Chat 请求
 */
export async function proxyChatCompletion(
    model: string,
    messages: Array<{ role: string; content: string | any[] }>,
    headers: Record<string, string> = {}
): Promise<ProxyResponse> {
    return sendProxyRequest({
        path: '/api/v1/services/aigc/text-generation/qwen-turbo',
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
        body: {
            model,
            messages,
            stream: false,
        },
    });
}

/**
 * 代理 DashScope 图片生成请求
 */
export async function proxyImageGeneration(
    model: string,
    prompt: string,
    size: string = '1024x1024',
    headers: Record<string, string> = {}
): Promise<ProxyResponse> {
    return sendProxyRequest({
        path: '/api/v1/services/aigc/image-generation/generation',
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
        body: {
            model,
            prompt,
            size,
            n: 1,
        },
    });
}

/**
 * 代理 DashScope 视频生成请求
 */
export async function proxyVideoGeneration(
    model: string,
    prompt: string,
    duration: string = '5s',
    headers: Record<string, string> = {}
): Promise<ProxyResponse> {
    return sendProxyRequest({
        path: '/api/v1/services/aigc/video-generation/video-synthesis',
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
        body: {
            model,
            prompt,
            duration,
        },
    });
}

/**
 * 代理 DashScope 任务查询请求
 */
export async function proxyTaskQuery(
    taskId: string,
    headers: Record<string, string> = {}
): Promise<ProxyResponse> {
    return sendProxyRequest({
        path: `/api/v1/tasks/${taskId}`,
        method: 'GET',
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
    });
}

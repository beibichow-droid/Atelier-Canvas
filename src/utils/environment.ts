/**
 * 环境检测和配置工具
 * 用于在开发和生产环境中自动选择合适的 API 端点
 */

import { invoke } from '@tauri-apps/api/core';

export interface EnvironmentConfig {
    isDevelopment: boolean;
    isTauri: boolean;
    proxyUrl: string;
    dashscopeProxyPath: string;
}

/**
 * 检测是否在 Tauri 应用中运行
 */
export function isTauriApp(): boolean {
    return typeof window !== 'undefined' && '__TAURI__' in window;
}

/**
 * 检测是否在 Tauri 开发环境中运行（localhost:5173）
 */
export function isTauriDevMode(): boolean {
    if (typeof window === 'undefined') return false;
    return window.location.hostname === 'localhost' && 
           window.location.port === '5173' &&
           window.location.protocol === 'http:';
}

/**
 * 检测是否在开发环境中运行
 */
export function isDevelopmentMode(): boolean {
    return import.meta.env.DEV;
}

/**
 * 获取当前环境配置
 */
export function getEnvironmentConfig(): EnvironmentConfig {
    const isDev = isDevelopmentMode();
    const isTauri = isTauriApp();
    
    let proxyUrl = '';
    let dashscopeProxyPath = '';
    
    if (isDev) {
        // 开发环境：使用 Vite 代理
        proxyUrl = `${window.location.protocol}//${window.location.host}`;
        dashscopeProxyPath = '/dashscope-api';
    } else if (isTauri) {
        // 生产环境（Tauri）：使用本地代理
        proxyUrl = 'http://127.0.0.1:9527';
        dashscopeProxyPath = '/api/proxy';
    } else {
        // 其他环境：直接使用官方 API
        proxyUrl = 'https://dashscope.aliyuncs.com';
        dashscopeProxyPath = '';
    }
    
    return {
        isDevelopment: isDev,
        isTauri,
        proxyUrl,
        dashscopeProxyPath,
    };
}

/**
 * 获取 DashScope API 的完整 URL
 */
export function getDashScopeUrl(path: string = ''): string {
    const config = getEnvironmentConfig();
    
    if (config.isDevelopment) {
        // 开发环境：使用 Vite 代理
        return `${config.proxyUrl}${config.dashscopeProxyPath}${path}`;
    } else if (config.isTauri) {
        // 生产环境（Tauri）：使用本地代理
        return `${config.proxyUrl}${config.dashscopeProxyPath}${path}`;
    } else {
        // 其他环境：直接使用官方 API
        return `https://dashscope.aliyuncs.com${path}`;
    }
}

/**
 * 启动 Tauri 代理服务器（仅在生产环境中调用）
 */
export async function startTauriProxyServer(): Promise<void> {
    const isTauri = isTauriApp();
    console.log('[Environment] 检查 Tauri 环境:', {
        isTauri,
        hasWindow: typeof window !== 'undefined',
        hasTauriGlobal: typeof window !== 'undefined' && '__TAURI__' in window,
    });
    
    if (!isTauri) {
        console.log('[Environment] 不在 Tauri 应用中，跳过代理服务器启动');
        return;
    }
    
    try {
        console.log('[Environment] 正在启动代理服务器，端口: 9527');
        const result = await invoke<string>('start_proxy_server', { port: 9527 });
        console.log('[Environment] 代理服务器启动成功:', result);
    } catch (error) {
        console.error('[Environment] 代理服务器启动失败:', error);
        throw error;
    }
}

/**
 * 停止 Tauri 代理服务器
 */
export async function stopTauriProxyServer(): Promise<void> {
    if (!isTauriApp()) {
        return;
    }
    
    try {
        const result = await invoke<string>('stop_proxy_server');
        console.log('[Environment] Proxy server stopped:', result);
    } catch (error) {
        console.error('[Environment] Failed to stop proxy server:', error);
    }
}

/**
 * 获取 Tauri 代理服务器状态
 */
export async function getTauriProxyServerStatus(): Promise<any> {
    if (!isTauriApp()) {
        return null;
    }
    
    try {
        const status = await invoke<any>('get_proxy_server_status');
        return status;
    } catch (error) {
        console.error('[Environment] Failed to get proxy server status:', error);
        return null;
    }
}

/**
 * 通过 Tauri 代理发送 API 请求
 */
export async function proxyApiRequest(
    path: string,
    method: string = 'POST',
    headers: Record<string, string> = {},
    body?: string
): Promise<string> {
    if (!isTauriApp()) {
        throw new Error('Not in Tauri app');
    }
    
    try {
        const result = await invoke<string>('proxy_api_request', {
            path,
            method,
            headers,
            body,
        });
        return result;
    } catch (error) {
        console.error('[Environment] Proxy request failed:', error);
        throw error;
    }
}

/**
 * 初始化环境配置
 * 应该在应用启动时调用
 */
export async function initializeEnvironment(): Promise<void> {
    const config = getEnvironmentConfig();
    
    console.log('[Environment] 初始化环境配置:', {
        isDevelopment: config.isDevelopment,
        isTauri: config.isTauri,
        proxyUrl: config.proxyUrl,
        dashscopeProxyPath: config.dashscopeProxyPath,
    });
    
    // 代理服务器已在 Tauri setup 中启动，这里只需要等待它就绪
    if (!config.isDevelopment && config.isTauri) {
        console.log('[Environment] 等待代理服务器就绪...');
        
        // 尝试连接代理服务器，最多重试 10 次
        let retries = 0;
        const maxRetries = 10;
        
        while (retries < maxRetries) {
            try {
                const status = await getTauriProxyServerStatus();
                if (status && status.running) {
                    console.log('[Environment] 代理服务器已就绪:', status);
                    return;
                }
            } catch (error) {
                console.log(`[Environment] 代理服务器检查失败 (${retries + 1}/${maxRetries}):`, error);
            }
            
            retries++;
            // 等待 500ms 后重试
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        
        console.warn('[Environment] 代理服务器启动超时，继续运行');
    } else {
        console.log('[Environment] 不需要启动代理服务器', {
            isDevelopment: config.isDevelopment,
            isTauri: config.isTauri,
        });
    }
}

/**
 * 清理环境配置
 * 应该在应用关闭时调用
 */
export async function cleanupEnvironment(): Promise<void> {
    const config = getEnvironmentConfig();
    
    if (!config.isDevelopment && config.isTauri) {
        await stopTauriProxyServer();
    }
}

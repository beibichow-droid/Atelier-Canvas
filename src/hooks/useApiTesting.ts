import { isKlingNativeOfficialModel } from '../config/klingOfficial';
import { isAliyunImageOfficialModel } from '../config/officialImageModels';
import { isAliyunVideoOfficialModel } from '../utils/aliyunVideoOfficial';
import { testAliyunConnection } from '../services/aliyunConnectionTest';
import { createApiTestProgress } from './apiTestProgress';
import { allowsLocalNoAuth } from '../utils/localApiAuth';
import { validateCustomModel } from '../config/customModelTemplates';
// API 测试逻辑 Hook
// 提取 API 连接测试和状态管理

import { useState, useCallback } from 'react';
import type { ApiConfig } from '../config/api.types';
import {
    isSeedanceModel,
    isSeedreamModel,
    isSeedreamApiModel,
    isGeminiImageOfficialModel,
    isGeminiVeoOfficialModel,
    isGoogleOfficialModel,
    isGrsaiModel,
    isSeedanceSdolsUnifiedModel,
} from '../config/api.constants';
import { apiConfigManager } from '../config';
import { fetchWithTauriProxy, hasRustProxyFetchBackend, isElectronNativeShell } from '../utils/tauriProxy';
import { ensureBuiltinArkProxy, isSeedanceArkBuiltinProxyUrl } from '../utils/seedanceArkUrl';
import { ensureJimengCliProxy, isJimengCliModel } from '../utils/jimengCliUrl';
import { resolveOpenAiCompatModelsUrl } from '../utils/deepseekOfficial';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { isReplicateModel, KLING_45_REPLICATE } from '../utils/replicate';
import { isRunwareModel } from '../utils/runwareSoon';
import { isRunningHubLlmModel, isRunningHubModel } from '../utils/runningHubApi';
import { resolveModelConfigApiKey } from '../utils/savedApiKeys';
import { PLATFORM_GROUP_MODEL_KEY } from '../utils/platformGroupTokens';

interface UseApiTestingProps {
    apiConfigs: ApiConfig[];
    globalApiKey: string;
}

export function useApiTesting({
    apiConfigs,
    globalApiKey,
}: UseApiTestingProps) {
    
    const [apiTestProgress] = useState(createApiTestProgress);
    const { setApiTesting, setApiTestHints } = apiTestProgress;
    const [apiStatus, setApiStatus] = useState<Record<string, 'idle' | 'success' | 'error'>>({});

    // 测试 API 连接
    const testApiConnection = useCallback(async (id: string) => {
        setApiTesting(id);
        setApiStatus(prev => ({ ...prev, [id]: 'idle' }));
        setApiTestHints((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
        
        const config = apiConfigs.find(c => c.id === id);
        if (isReplicateModel(id)) {
            try {
                const key = resolveNodeApiKey(config?.key, '', undefined, { modelId: id, modelSavedApiKeyId: config?.savedApiKeyId });
                if (!key) throw new Error('请先配置 Replicate API Token');
                const url = `${KLING_45_REPLICATE.url}/v1/models/${KLING_45_REPLICATE.modelName}`;
                const response = await fetchWithTauriProxy(url, { method: 'GET', headers: { Authorization: `Bearer ${key}` } });
                const data = await response.json().catch(() => null);
                if (!response.ok || !data?.name) throw new Error(data?.detail || `Replicate 连接失败（HTTP ${response.status}）`);
                setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                setApiTestHints(prev => ({ ...prev, [id]: 'Replicate 模型查询成功，未创建生成任务。' }));
            } catch (error) {
                setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                setApiTestHints(prev => ({ ...prev, [id]: error instanceof Error ? error.message : String(error) }));
            } finally { setApiTesting(null); }
            return;
        }
        if (isRunwareModel(id)) {
            try {
                const key = resolveNodeApiKey(config?.key, globalApiKey, undefined, { modelId: id, modelSavedApiKeyId: config?.savedApiKeyId, platformGroup: PLATFORM_GROUP_MODEL_KEY });
                if (!key) throw new Error('请先配置当前发送平台的 API Key');
                const response = await fetchWithTauriProxy(`${apiConfigManager.getResolvedModelBaseUrl(id).replace(/\/+$/, '')}/v1`, {
                    method: 'POST', headers: { Authorization: `Bearer ${key}` },
                    body: JSON.stringify({ taskType: 'modelSearch', taskUUID: crypto.randomUUID(), search: config?.modelName, source: 'official', limit: 1 }),
                });
                const data = await response.json();
                if (!response.ok || data.errors?.length || !data.data?.length) throw new Error(data.errors?.[0]?.message || data.error?.message || `Runware 连接失败：HTTP ${response.status}`);
                setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                  setApiTestHints(prev => ({ ...prev, [id]: '模型检索与认证通过；未调用生成接口。' }));
            } catch (error) {
                setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                setApiTestHints(prev => ({ ...prev, [id]: error instanceof Error ? error.message : String(error) }));
            } finally { setApiTesting(null); }
            return;
        }
        if (isKlingNativeOfficialModel(id)) {
            try {
                const key = resolveModelConfigApiKey(config, '');
                if (!key) throw new Error('请配置可灵官方 API Key');
                const now = Date.now();
                const url = `${apiConfigManager.getResolvedModelBaseUrl(id)}/account/costs?start_time=${now - 86400000}&end_time=${now}`;
                const response = await fetchWithTauriProxy(url, { method: 'GET', headers: { Authorization: `Bearer ${key}` } });
                const data = await response.json();
                if (!response.ok || data.code !== 0 || data.data?.code && data.data.code !== 0) throw new Error(data.message || data.data?.msg || `HTTP ${response.status}`);
                setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                setApiTestHints(prev => ({ ...prev, [id]: '可灵官方鉴权成功；已查询账户信息，未创建生成任务。' }));
            } catch (error) {
                setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                setApiTestHints(prev => ({ ...prev, [id]: error instanceof Error ? error.message : String(error) }));
            } finally { setApiTesting(null); }
            return;
        }
        // RunningHub 任务型模型（图片 / 视频 / 3D / 音频）：查询一个不存在的任务验证 Key，不创建生成任务
        if (isRunningHubModel(id) && !isRunningHubLlmModel(id)) {
            try {
                const key = resolveNodeApiKey(config?.key, globalApiKey, undefined, { modelId: id, modelSavedApiKeyId: config?.savedApiKeyId });
                if (!key) throw new Error('请先配置 RunningHub API Key（企业级-共享）');
                const response = await fetchWithTauriProxy(`${apiConfigManager.getResolvedModelBaseUrl(id).replace(/\/+$/, '')}/openapi/v2/query`, {
                    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ taskId: '1' }),
                });
                const data = await response.json().catch(() => ({}));
                const code = String(data.errorCode ?? data.code ?? '');
                const message = String(data.errorMessage || data.msg || data.message || '');
                if (!response.ok || code === '806' || code === '1602' || /api.?key/i.test(message)) {
                    throw new Error(`RunningHub 认证失败：${message || `HTTP ${response.status}`}（模型 API 仅支持企业级-共享 Key）`);
                }
                setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                setApiTestHints(prev => ({ ...prev, [id]: 'RunningHub Key 认证通过；未创建生成任务。' }));
            } catch (error) {
                setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                setApiTestHints(prev => ({ ...prev, [id]: error instanceof Error ? error.message : String(error) }));
            } finally { setApiTesting(null); }
            return;
        }
        if (config?.customProtocol) {
            const error = validateCustomModel(config);
            setApiStatus(prev => ({ ...prev, [id]: error ? 'error' : 'success' }));
            setApiTestHints(prev => ({ ...prev, [id]: error || '配置格式有效；未调用生成接口。实际连通性与返回字段请通过画布生成验证。' }));
            setApiTesting(null);
            return;
        }
        const baseUrlForKey = apiConfigManager.getResolvedModelBaseUrl(id);
        // 设置面板测试：与界面展示的 KEY 一致（不走画布自动分组令牌）
        const apiKey = resolveNodeApiKey(config?.key, globalApiKey, undefined, {
            modelId: id,
            modelName: config?.modelName || id,
            baseUrl: baseUrlForKey,
            modelSavedApiKeyId: config?.savedApiKeyId,
            platformGroup: PLATFORM_GROUP_MODEL_KEY,
        });
        
        // 官方模型也需要 API Key
        if (!apiKey && !allowsLocalNoAuth(config, baseUrlForKey)) {
            console.log(`[API Test] ${id} 缺少 API Key`);
            setApiStatus(prev => ({ ...prev, [id]: 'error' }));
            setApiTesting(null);
            return;
        }

        if (isJimengCliModel(id)) {
            try {
                await ensureJimengCliProxy();
                const ok = true;
                setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                setApiTestHints((prev) => ({
                    ...prev,
                    [id]: ok ? '内置即梦 CLI 代理已就绪' : '127.0.0.1:9531 未响应，请重启 tauri dev',
                }));
            } catch (e) {
                setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                setApiTestHints((prev) => ({
                    ...prev,
                    [id]: e instanceof Error ? e.message : String(e),
                }));
            } finally {
                setApiTesting(null);
            }
            return;
        }

        const baseUrlEarly = apiConfigManager.getResolvedModelBaseUrl(id).replace(/\/+$/, '');
        
        try {
            if (isSeedanceArkBuiltinProxyUrl(baseUrlEarly) && (isElectronNativeShell() || hasRustProxyFetchBackend())) {
                await ensureBuiltinArkProxy();
            }

            const baseUrl = apiConfigManager.getResolvedModelBaseUrl(id).replace(/\/+$/, '');
            if (isAliyunImageOfficialModel(id) || isAliyunVideoOfficialModel(id)) {
                const result = await testAliyunConnection(baseUrl, apiKey);
                setApiStatus(prev => ({ ...prev, [id]: result.success ? 'success' : 'error' }));
                setApiTestHints(prev => ({ ...prev, [id]: result.message }));
                setApiTesting(null);
                return;
            }
            console.log(`[API Test] 测试 ${id}:`, {
                baseUrl,
                apiKey: apiKey ? '***已设置***' : '未设置',
            });
            
            // 对于官方模型，使用不同的测试端点
            let testUrl: string;
            let testMethod: 'GET' | 'POST' = 'GET';
            let testBody: string | undefined;
            let testHeaders: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
            if (isGoogleOfficialModel(id) || isGeminiImageOfficialModel(id) || isGeminiVeoOfficialModel(id)) {
                // 谷歌 Gemini 官方 API：使用 /v1beta/models 列表接口，鉴权用 x-goog-api-key
                testUrl = `${baseUrl.replace(/\/+$/, '').replace(/\/v1(?:beta)?$/i, '')}/v1beta/models`;
                testHeaders = { 'x-goog-api-key': apiKey };
            } else if (isSeedanceSdolsUnifiedModel(id)) {
                // Seedance 2.0 API / Fast：禁止 POST 创建任务（会落库后台任务并可能计费），仅用 OpenAI 兼容列表测连通与鉴权
                testUrl = resolveOpenAiCompatModelsUrl(baseUrl);
                testMethod = 'GET';
            } else if (isGrsaiModel(id)) {
                // Grsai：POST /v1/draw/result 测试（无效 id 返回 code:-22 表示 API 可用）
                testUrl = `${baseUrl}/v1/draw/result`;
            } else if (isSeedreamApiModel(id)) {
                // Seedream API（comfly 等）：无本地代理 /health，与其它 OpenAI 兼容网关一致用模型列表
                testUrl = resolveOpenAiCompatModelsUrl(baseUrl);
            } else if (isSeedanceModel(id) || isSeedreamModel(id) || (id === 'doubao-seed-2-0-pro-260215' && isSeedanceArkBuiltinProxyUrl(baseUrl))) {
                // Seedance/Seedream Official 走方舟代理，用代理的 /health 测连
                testUrl = `${baseUrl.replace(/\/+$/, '')}/health`;
            } else {
                // 其他模型使用 /v1/models；BASE 已带 /v1（如 MiMo 官渠）时不再重复拼接
                testUrl = resolveOpenAiCompatModelsUrl(baseUrl);
            }
            
            console.log(`[API Test] 请求 URL: ${testUrl}`);
            
            const isGrsai = isGrsaiModel(id);
            // 一律走 fetchWithTauriProxy：shop.comfly.chat / Gemini 等在桌面端由主进程代发，避免 localhost CORS
            const response = await fetchWithTauriProxy(testUrl, {
                method: isGrsai ? 'POST' : testMethod,
                headers: { ...testHeaders, ...(isGrsai ? { 'Content-Type': 'application/json' } : {}) },
                ...(isGrsai
                    ? { body: JSON.stringify({ id: 'test-connection' }) }
                    : testBody
                      ? { body: testBody }
                      : {}),
            });
            
            console.log(`[API Test] ${id} 响应状态:`, response.status);
            
            // 按提供商校验响应，不能只凭 HTTP 状态推断鉴权成功。
            if (isGoogleOfficialModel(id) || isGeminiImageOfficialModel(id) || isGeminiVeoOfficialModel(id)) {
                if (response.ok) {
                    setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                } else {
                    const text = await response.text();
                    console.log(`[API Test] Gemini 官方 ${id} 响应:`, response.status, text?.slice(0, 200));
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                }
            } else if (isSeedanceModel(id) || isSeedreamModel(id)) {
                if (response.ok) {
                    setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                } else {
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                }
            } else if (isGrsaiModel(id)) {
                const data = await response.json().catch(() => ({}));
                const code = data?.code;
                if (response.status === 401 || response.status === 403) {
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                } else if (response.ok && (code === 0 || code === -22)) {
                    setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                } else {
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                }
            } else {
                // 其他模型需要 200 状态码
                if (response.ok) {
                    setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                } else if (response.status === 401 || response.status === 403) {
                    const text = await response.text().catch(() => '');
                    let serverMsg = '';
                    try {
                        const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
                        if (typeof parsed?.error === 'string') serverMsg = parsed.error;
                        else if (parsed?.error && typeof parsed.error === 'object' && parsed.error.message) {
                            serverMsg = parsed.error.message;
                        } else if (parsed?.message) serverMsg = parsed.message;
                    } catch {
                        serverMsg = text.slice(0, 120);
                    }
                    const hint = serverMsg
                        ? `HTTP ${response.status}：${serverMsg}`
                        : `HTTP ${response.status}：请检查该 BASE URL 下 API KEY 是否有效（域名需与 Key 所属站点一致）`;
                    console.log(`[API Test] ${id} 鉴权失败:`, hint);
                    setApiTestHints((prev) => ({ ...prev, [id]: hint }));
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                } else if (response.status === 502 || response.status === 504) {
                    const text = await response.text().catch(() => '');
                    const lowered = text.toLowerCase();
                    const proxyTunnel = lowered.includes('unsuccessful tunnel')
                        || lowered.includes('while tunneling')
                        || lowered.includes('request failed')
                        || lowered.includes('bad gateway')
                        || lowered.includes('error trying to connect');
                    setApiTestHints((prev) => ({
                        ...prev,
                        [id]: proxyTunnel
                            ? '系统代理把连接转成了 502。请完全退出应用后重新打开再测；代理软件里把 127.0.0.1 和该接口域名设为直连。'
                            : `HTTP ${response.status}`,
                    }));
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                } else {
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                }
            }
        } catch (error) {
            console.error(`[API Test] ${id} 测试失败:`, error);
            const errMsg = error instanceof Error ? error.message : String(error);
            if (
                isSeedanceArkBuiltinProxyUrl(baseUrlEarly) &&
                /failed to fetch|connection refused|econnrefused|err_connection_refused|network/i.test(errMsg)
            ) {
                setApiTestHints((prev) => ({
                    ...prev,
                    [id]: isElectronNativeShell()
                        ? '内置方舟代理（127.0.0.1:9530）未响应。请完全退出终端里的 electron:dev 后重新运行（主进程改动不能靠页面刷新）。'
                        : hasRustProxyFetchBackend()
                          ? '内置方舟代理（127.0.0.1:9530）未响应。请完全退出 tauri dev 后重新运行（Rust 主进程改动不能靠页面刷新）。'
                          : '方舟官款需在 Tauri / Electron 桌面版中使用；纯浏览器无法连接内置代理。',
                }));
            }
            if (isSeedanceSdolsUnifiedModel(id)) {
                try {
                    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(id).replace(/\/+$/, '');
                    // no-cors 下响应是 opaque，但请求成功发出且未抛错即可视为链路可达
                    await fetch(`${baseUrl}/`, { method: 'GET', mode: 'no-cors' });
                    setApiStatus(prev => ({ ...prev, [id]: 'success' }));
                } catch (fallbackError) {
                    console.error(`[API Test] ${id} 兜底检测失败:`, fallbackError);
                    setApiStatus(prev => ({ ...prev, [id]: 'error' }));
                }
            } else {
                setApiStatus(prev => ({ ...prev, [id]: 'error' }));
            }
        }
        setApiTesting(null);
    }, [apiConfigs, globalApiKey, setApiTesting, setApiTestHints]);

    // 获取状态颜色
    const getStatusColor = useCallback((modelId: string) => {
        if (!modelId) return 'bg-zinc-600';
        const status = apiStatus[modelId];
        if (status === 'success') return 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.8)]';
        if (status === 'error') return 'bg-red-500';
        const config = apiConfigs.find(c => c.id === modelId);
        const apiKey = resolveModelConfigApiKey(config, globalApiKey);
        return apiKey ? 'bg-zinc-400' : 'bg-zinc-700';
    }, [apiStatus, apiConfigs, globalApiKey]);

    return {
        apiTestProgress,
        apiStatus,
        testApiConnection,
        getStatusColor,
    };
}

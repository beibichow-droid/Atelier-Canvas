import { STORAGE_KEYS } from '../config/nodeDefaults';

/** RunningHub 标准模型 API（/openapi/v2）。不引入模型目录，供 Key / 地址解析等轻量模块使用。 */
export const RUNNINGHUB_BASE_URL_AI = 'https://www.runninghub.ai';
export const RUNNINGHUB_BASE_URL_CN = 'https://www.runninghub.cn';
export const RUNNINGHUB_SITE_STORAGE_KEY = 'qiaodoumayi_runninghub_site';
const CHANGED_EVENT = 'qiaodoumayi_runninghub_site_changed';
export type RunningHubSite = 'ai' | 'cn';
export const RUNNINGHUB_SITE_OPTIONS = [
    { value: 'ai', label: '国际站 runninghub.ai' }, { value: 'cn', label: '国内站 runninghub.cn' },
] as const;

export const RUNNINGHUB_LLM_URL_AI = 'https://llm.runninghub.ai/v1';
export const RUNNINGHUB_LLM_URL_CN = 'https://llm.runninghub.cn/v1';

export const isRunningHubModel = (id?: string | null): boolean => String(id || '').startsWith('rh:');
/** LLM API（OpenAI 兼容，llm.runninghub.*）；其余 rh: 为任务型模型 API。 */
export const isRunningHubLlmModel = (id?: string | null): boolean => String(id || '').startsWith('rh:llm:');

export function getRunningHubSite(): RunningHubSite {
    try { return localStorage.getItem(RUNNINGHUB_SITE_STORAGE_KEY) === 'cn' ? 'cn' : 'ai'; }
    catch { return 'ai'; }
}
export function setRunningHubSite(value: string): void {
    localStorage.setItem(RUNNINGHUB_SITE_STORAGE_KEY, value === 'cn' ? 'cn' : 'ai');
    window.dispatchEvent(new Event(CHANGED_EVENT));
}
export function subscribeRunningHubSite(listener: () => void): () => void {
    window.addEventListener(CHANGED_EVENT, listener);
    window.addEventListener('storage', listener);
    return () => { window.removeEventListener(CHANGED_EVENT, listener); window.removeEventListener('storage', listener); };
}
/** 模型保存的地址只认这两个官方站点；其余一律按当前站点切换。 */
export function resolveRunningHubBaseUrl(modelId?: string | null): string {
    const cn = getRunningHubSite() === 'cn';
    if (isRunningHubLlmModel(modelId)) return cn ? RUNNINGHUB_LLM_URL_CN : RUNNINGHUB_LLM_URL_AI;
    return cn ? RUNNINGHUB_BASE_URL_CN : RUNNINGHUB_BASE_URL_AI;
}

/** RH 工作流 / AI 应用节点已保存的 Key，作为标准模型 API 的兜底。 */
export function readSharedRunningHubKey(): string {
    try { return (localStorage.getItem(STORAGE_KEYS.RH_API_KEY) || '').trim(); }
    catch { return ''; }
}

/** POST /openapi/v2/media/upload/binary，返回可直接传给标准模型 API 的 download_url。 */
export async function uploadRunningHubMedia(params: {
    blob: Blob; apiKey: string; baseUrl: string; fetcher: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<string> {
    if (!params.apiKey) throw new Error('请先配置 RunningHub API Key');
    if (!params.blob.size) throw new Error('参考素材文件为空');
    const ext = (params.blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'png';
    const form = new FormData();
    form.append('file', params.blob, `reference.${ext}`);
    const response = await params.fetcher(`${params.baseUrl.replace(/\/+$/, '')}/openapi/v2/media/upload/binary`, {
        method: 'POST', headers: { Authorization: `Bearer ${params.apiKey}` }, body: form,
    });
    const text = await response.text();
    let data: { code?: number; msg?: string; message?: string; data?: { download_url?: string } } = {};
    try { data = JSON.parse(text); } catch { /* 非 JSON 时按 HTTP 状态报错 */ }
    const url = data.data?.download_url;
    if (!response.ok || (data.code !== 0 && data.code !== 200) || !url) {
        throw new Error(`RunningHub 上传失败（HTTP ${response.status}）${data.message || data.msg ? `：${data.message || data.msg}` : ''}`);
    }
    return url;
}

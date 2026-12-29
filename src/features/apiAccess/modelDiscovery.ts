import { allowsLocalNoAuth, isLoopbackApiUrl } from '../../utils/localApiAuth';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import { appendRequestHeaders } from '../../config/providerHeaders';
import { normalizeProviderBaseUrl, providerModelsUrl, type AccessProvider } from './providerConfig';
import { readModelMetadata, type ModelMetadata } from './modelMetadata';
import { mergeChannelGroups, readChannelGroups } from './providerModelGroup';

export const MODEL_CATALOG_TIMEOUT_MS = 90_000;
export const SUPPLEMENTAL_CATALOG_TIMEOUT_MS = 8_000;
const CATALOG_PAGE_SIZE = 100;
const CATALOG_MAX_PAGES = 50;
const MODEL_ID_KEYS = ['id', 'name', 'model', 'model_id', 'modelId', 'model_name', 'modelName', 'apiModelId', 'api_model_id'] as const;
const SUPPLEMENTAL_KINDS = new Set(['openai', 'responses', 'new-api', 'custom', 'lmstudio']);
const EXTRA_CATALOG_PATHS = ['/api/pricing', '/api/models', '/api/user/models', '/api/user/available_models'];

export type DiscoveredModelKind = 'Chat' | 'Image' | 'Video' | 'Audio' | 'Unknown';
export interface DiscoveredModel { id: string; name: string; kind?: DiscoveredModelKind; group?: string; channelGroups?: string[]; metadata?: ModelMetadata; catalogSource?: 'primary' | 'supplemental' | 'public' }
export interface CatalogOptions {
    onProgress?: (models: DiscoveredModel[]) => void;
    onWarning?: (message: string) => void;
    includeSupplemental?: boolean;
    globalBaseUrl?: string;
}
export function modelKind(row: Record<string, any>, id: string): DiscoveredModelKind {
    const type = String(row.primaryType || row.type || '').toLowerCase();
    if (type === 'text' || type === 'chat') return 'Chat';
    if (type === 'image') return 'Image';
    if (type === 'video') return 'Video';
    if (type === 'audio') return 'Audio';
    // 输入模态（能看图/听音频）不能当作生成能力。输出声明优先于名称推测。
    const metadata = JSON.stringify([row.output_modalities, row.architecture?.output_modalities, row.modalities?.output]).toLowerCase();
    if (/video/.test(metadata)) return 'Video';
    if (/image/.test(metadata)) return 'Image';
    if (/audio|speech/.test(metadata)) return 'Audio';
    if (/text|chat/.test(metadata)) return 'Chat';
    const capabilities = row.capabilities;
    const declared = JSON.stringify([row.type, Array.isArray(capabilities) ? capabilities : Object.keys(capabilities || {}).filter((key) => capabilities[key] === true)]).toLowerCase();
    if (/video[_-]generation|text.to.video|image.to.video/.test(declared)) return 'Video';
    if (/image[_-]generation|text.to.image|image.to.image/.test(declared)) return 'Image';
    if (/audio[_-]generation|text.to.speech/.test(declared)) return 'Audio';
    if (/sora|veo|kling|seedance|wan.*video/i.test(id)) return 'Video';
    if (/image|flux|dall-e|stable-diffusion|seedream/i.test(id)) return 'Image';
    if (/whisper|tts|speech|suno/i.test(id)) return 'Audio';
    if (/text|chat|generatecontent/.test(declared + JSON.stringify(row.supportedGenerationMethods || []).toLowerCase())) return 'Chat';
    if (/gpt|gemini|claude|llama|deepseek|qwen|mistral|yi-large|jamba/i.test(id)) return 'Chat';
    return 'Unknown';
}

function asObject(value: unknown): Record<string, any> | undefined {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
}

function asMappedRows(value: unknown): unknown[] | undefined {
    const obj = asObject(value);
    if (!obj) return;
    const entries = Object.entries(obj);
    if (!entries.length) return;
    return entries.map(([id, item]) => {
        if (Array.isArray(item) && item.every((value) => typeof value === 'string')) return { id, groups: item };
        return item && typeof item === 'object' && !Array.isArray(item) ? { id, ...item } : { id };
    });
}

function readModelId(row: unknown): string {
    if (typeof row === 'string') return row.trim().replace(/^models\//, '');
    const obj = asObject(row);
    if (!obj) return '';
    for (const key of MODEL_ID_KEYS) {
        const value = obj[key];
        if (typeof value === 'string' && value.trim() && !/[\r\n\t\0]/.test(value)) return value.trim().replace(/^models\//, '');
    }
    return '';
}

function extractRows(data: unknown): unknown[] | undefined {
    if (Array.isArray(data)) return data;
    const obj = asObject(data);
    if (!obj) return;
    const nested = asObject(obj.data) || asObject(obj.output);
    const deleted = new Set(Object.keys(asObject(obj.deletedModels) || {}));
    const chunks: unknown[][] = [];
    let emptyList = false;
    const push = (rows?: unknown[]) => {
        if (!rows) return;
        if (!rows.length) { emptyList = true; return; }
        chunks.push(deleted.size ? rows.filter((row) => { const id = readModelId(row); return !id || !deleted.has(id); }) : rows);
    };
    push(asMappedRows(obj.modelGroups));
    push(asMappedRows(obj.model_ratio));
    push(asMappedRows(obj.model_price));
    push(asMappedRows(asObject(obj.pricing)?.models));
    push(asMappedRows(nested?.model_ratio));
    push(asMappedRows(nested?.model_price));
    push(asMappedRows(asObject(nested?.pricing)?.models));
    for (const candidate of [obj.data, obj.models, obj.items, nested?.data, nested?.models, nested?.items]) {
        if (Array.isArray(candidate)) push(candidate);
    }
    push(asMappedRows(obj.models));
    push(asMappedRows(nested?.models));
    for (const candidate of [obj.customModels, nested?.customModels]) {
        if (Array.isArray(candidate)) push(candidate);
    }
    return chunks.length ? chunks.flat() : emptyList ? [] : undefined;
}

function catalogPage(data: unknown) {
    const obj = asObject(data) || {};
    const inner = asObject(obj.output) || asObject(obj.data) || obj;
    return {
        total: Number(inner.total ?? obj.total) || 0,
        pageSize: Number(inner.page_size ?? inner.pageSize ?? obj.page_size) || 0,
        pageNo: Number(inner.page_no ?? inner.pageNo ?? obj.page_no) || 0,
    };
}

export function parseModelList(data: unknown): DiscoveredModel[] {
    const list = extractRows(data);
    if (!list) throw new Error('接口没有返回可识别的模型列表，可手动添加模型或修改列表路径');
    const unique = new Map<string, DiscoveredModel>();
    for (const row of list) {
        const id = readModelId(row);
        if (!id) continue;
        const obj = asObject(row);
        const name = typeof obj?.display_name === 'string' ? obj.display_name : typeof obj?.displayName === 'string' ? obj.displayName : typeof obj?.name === 'string' ? obj.name.replace(/^models\//, '') : id;
        const metadata = obj ? readModelMetadata(obj) : undefined;
        const previous = unique.get(id);
        const channelGroups = mergeChannelGroups(previous?.channelGroups, readChannelGroups(obj));
        unique.set(id, {
            id,
            name: previous?.name && previous.name !== previous.id ? previous.name : name,
            kind: previous?.kind && previous.kind !== 'Unknown' ? previous.kind : modelKind(obj || {}, id),
            group: previous?.group && previous.group !== '其他' ? previous.group : (typeof obj?.maker === 'string' ? obj.maker : typeof obj?.owned_by === 'string' ? obj.owned_by : typeof obj?.vendor_id === 'string' ? obj.vendor_id : id.includes('/') ? id.split('/')[0] : '其他'),
            ...(channelGroups ? { channelGroups } : {}),
            ...(metadata || previous?.metadata ? { metadata: previous?.metadata || metadata } : {}),
        });
    }
    if (list.length && !unique.size) throw new Error('模型列表缺少有效的模型 ID');
    return [...unique.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function providerCatalogUrl(provider: AccessProvider, path: string): string {
    const models = new URL(providerModelsUrl(provider));
    const prefix = models.pathname.replace(/\/models\/?$/i, '').replace(/\/v\d+(?:alpha|beta)?$/i, '');
    return `${models.origin}${prefix}${path}`;
}

function extraCatalogUrls(provider: AccessProvider): { href: string; auth: boolean }[] {
    const models = new URL(providerModelsUrl(provider));
    const urls = EXTRA_CATALOG_PATHS.map((path) => ({ href: providerCatalogUrl(provider, path), auth: true }));
    const site = models.hostname.replace(/^api(?:-[a-z0-9]+)?\./i, '');
    if (site && site !== models.hostname && !/\b(openai|anthropic|googleapis|azure|google)\b/i.test(site)) {
        urls.push({ href: `${models.protocol}//${site}/api/web/catalog-overrides`, auth: false });
    }
    return urls;
}

class CatalogHttpError extends Error {
    constructor(public status: number) {
        super(status === 401 ? '认证失败（401），请检查该服务商的密钥'
            : status === 403 ? '访问被拒绝（403），请检查密钥权限或服务商访问限制'
            : status === 429 ? '请求过于频繁（429），请稍后刷新模型列表'
            : status === 404 || status === 405 ? `模型目录不可用（HTTP ${status}），可修改列表路径或手动添加模型`
            : status >= 500 ? `服务商暂时无法响应（HTTP ${status}），请稍后重试`
            : `获取模型列表失败（HTTP ${status}），请检查接口地址和列表路径`);
    }
}

async function readCatalog(url: string, auth: Record<string, string>, signal: AbortSignal, timeoutMs = 30_000): Promise<unknown> {
    signal.throwIfAborted();
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException('模型目录请求超时', 'TimeoutError')), timeoutMs);
    let rejectOnAbort: () => void;
    const aborted = new Promise<never>((_, reject) => {
        rejectOnAbort = () => reject(controller.signal.reason);
        controller.signal.addEventListener('abort', rejectOnAbort, { once: true });
    });
    try {
        // 部分桌面原生代理不能中断底层请求；页面仍须按时结束等待并丢弃迟到结果。
        return await Promise.race([aborted, (async () => {
            const response = await fetchWithTauriProxy(url, { method: 'GET', headers: { Accept: 'application/json', ...auth }, signal: controller.signal });
            if (!response.ok) throw new CatalogHttpError(response.status);
            try { return await response.json(); }
            catch { controller.signal.throwIfAborted(); throw new Error('接口返回的不是 JSON 模型列表，请检查接口地址和列表路径'); }
        })()]);
    } catch (error) {
        controller.signal.throwIfAborted();
        if (error instanceof TypeError) throw new Error('无法连接模型目录，请检查网络、代理或服务商的跨域设置');
        throw error;
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        controller.signal.removeEventListener('abort', rejectOnAbort!);
    }
}

function collect(models: Map<string, DiscoveredModel>, rows: DiscoveredModel[], catalogSource: NonNullable<DiscoveredModel['catalogSource']>) {
    for (const model of rows) {
        const previous = models.get(model.id);
        if (!previous) { models.set(model.id, { ...model, catalogSource }); continue; }
        models.set(model.id, {
            ...previous,
            name: previous.name !== previous.id ? previous.name : model.name,
            kind: previous.kind !== 'Unknown' ? previous.kind : model.kind,
            group: previous.group !== '其他' ? previous.group : model.group,
            metadata: previous.metadata || model.metadata,
            channelGroups: mergeChannelGroups(previous.channelGroups, model.channelGroups),
            catalogSource: previous.catalogSource === 'primary' || catalogSource === 'primary' ? 'primary'
                : previous.catalogSource === 'supplemental' || catalogSource === 'supplemental' ? 'supplemental' : 'public',
        });
    }
}

/** 只请求模型目录，不调用生成接口；请求取消及过期结果由页面控制。 */
export async function fetchProviderModels(provider: AccessProvider, globalKey: string, signal: AbortSignal, options: CatalogOptions = {}): Promise<DiscoveredModel[]> {
    // 只有相同基础地址可继承全局凭据；公开/本地目录允许不带密钥。
    let key = allowsLocalNoAuth(provider) ? '' : resolveModelConfigApiKey(provider, '');
    if (!key && !allowsLocalNoAuth(provider) && options.globalBaseUrl) {
        try {
            if (normalizeProviderBaseUrl(provider.url).replace(/\/v1$/, '') === normalizeProviderBaseUrl(options.globalBaseUrl).replace(/\/v1$/, '')) key = globalKey.trim();
        } catch { /* 无效的全局地址不影响独立服务商，也不继承其密钥。 */ }
    }
    const auth = appendRequestHeaders(provider.kind === 'gemini' ? (key ? { 'x-goog-api-key': key } : {}) : provider.kind === 'anthropic' ? { ...(key ? { 'x-api-key': key } : {}), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : provider.kind === 'azure-openai' ? (key ? { 'api-key': key } : {}) : key ? { Authorization: `Bearer ${key}` } : {}, provider.headers);
    const url = new URL(providerModelsUrl(provider)), models = new Map<string, DiscoveredModel>(), seenPages = new Set<string>();
    const snapshot = () => [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
    const publish = (rows: DiscoveredModel[], source: NonNullable<DiscoveredModel['catalogSource']>) => {
        signal.throwIfAborted(); collect(models, rows, source); options.onProgress?.(snapshot());
    };
    let first: unknown;
    const attempted = new Set([url.href]);
    try {
        first = await readCatalog(url.href, auth, signal);
    } catch (error) {
        signal.throwIfAborted();
        // 认证、限流和网络错误不通过扫描其他路径来掩盖。
        if (!(error instanceof CatalogHttpError) || ![404, 405].includes(error.status) || !SUPPLEMENTAL_KINDS.has(provider.kind)) throw error;
        const fallback = new URL(url);
        fallback.pathname = fallback.pathname.endsWith('/v1/models') ? fallback.pathname.replace(/\/v1\/models$/, '/models') : fallback.pathname.endsWith('/models') ? fallback.pathname.replace(/\/models$/, '/v1/models') : fallback.pathname;
        const candidates = [...new Set([fallback.href, ...(provider.kind === 'new-api' ? extraCatalogUrls(provider).filter((entry) => entry.auth).map((entry) => entry.href) : [])])].filter((href) => href !== url.href);
        let found = false;
        for (const href of candidates) {
            attempted.add(href);
            try {
                first = await readCatalog(href, auth, signal, SUPPLEMENTAL_CATALOG_TIMEOUT_MS);
                parseModelList(first);
                url.href = href; found = true;
                options.onWarning?.(`已使用备用目录 ${new URL(href).pathname}；可在模型目录设置中保存此路径。`);
                break;
            } catch (fallbackError) {
                signal.throwIfAborted();
                if (fallbackError instanceof CatalogHttpError && [401, 403, 429].includes(fallbackError.status)) throw fallbackError;
            }
        }
        if (!found) throw error;
    }
    publish(parseModelList(first), 'primary');
    if (provider.kind === 'gemini' || provider.kind === 'anthropic') {
        let data: any = first;
        for (let page = 1; ; page++) {
            if (provider.kind === 'gemini' && data.nextPageToken) url.searchParams.set('pageToken', data.nextPageToken);
            else if (provider.kind === 'anthropic' && data.has_more && data.last_id) url.searchParams.set('after_id', data.last_id);
            else break;
            if (seenPages.has(url.href) || page >= CATALOG_MAX_PAGES) { options.onWarning?.('模型目录分页重复或过多，已保留获取到的模型；可缩小范围或手动添加。'); break; }
            seenPages.add(url.href);
            try { data = await readCatalog(url.href, auth, signal, SUPPLEMENTAL_CATALOG_TIMEOUT_MS); publish(parseModelList(data), 'primary'); }
            catch { signal.throwIfAborted(); options.onWarning?.('部分模型分页未能获取，已保留现有列表，可刷新重试。'); break; }
        }
    } else {
        const page = catalogPage(first);
        const pageSize = Math.max(1, page.pageSize || CATALOG_PAGE_SIZE);
        const total = Math.max(models.size, page.total);
        const pages = Math.min(CATALOG_MAX_PAGES, Math.ceil(total / pageSize));
        if (total > CATALOG_MAX_PAGES * pageSize) options.onWarning?.('模型目录较大，本次最多读取 50 页；未列出的模型可手动添加。');
        if (pages > 1 && (page.total > models.size || page.pageNo || page.pageSize)) {
            // 目录分页最多同时三条，避免大目录瞬间触发服务商限流。
            for (let start = 2; start <= pages; start += 3) {
                signal.throwIfAborted();
                await Promise.all(Array.from({ length: Math.min(3, pages - start + 1) }, async (_, index) => {
                    const next = new URL(url.href);
                    next.searchParams.set('page_no', String(start + index));
                    next.searchParams.set('page_size', String(pageSize));
                    try { publish(parseModelList(await readCatalog(next.href, auth, signal, SUPPLEMENTAL_CATALOG_TIMEOUT_MS)), 'primary'); }
                    catch { signal.throwIfAborted(); options.onWarning?.('部分模型分页未能获取，已保留现有列表，可刷新重试。'); }
                }));
            }
        }
        if (options.includeSupplemental !== false && !isLoopbackApiUrl(provider.url) && SUPPLEMENTAL_KINDS.has(provider.kind)) {
            await Promise.all(extraCatalogUrls(provider).filter(({ href }) => !attempted.has(href)).map(async ({ href, auth: useAuth }) => {
                try { publish(parseModelList(await readCatalog(href, useAuth ? auth : {}, signal, SUPPLEMENTAL_CATALOG_TIMEOUT_MS)), useAuth ? 'supplemental' : 'public'); }
                catch (error) {
                    signal.throwIfAborted();
                    if (!(error instanceof CatalogHttpError) || error.status >= 500 || error.status === 429) options.onWarning?.('部分补充目录未能获取，主目录模型仍可添加。');
                }
            }));
        }
    }
    signal.throwIfAborted();
    return snapshot();
}

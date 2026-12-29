import type { ApiConfig } from '../../config/api.types';
import { parseCustomApiExample } from '../../config/customMediaImport';
import { customMediaUrl, validateCustomMediaProtocol, type CustomMediaProtocol } from '../../config/customMediaProtocol';

export type AsyncMediaExamples = { submitResponse: string; queryRequest: string; queryResponse: string; failureResponse?: string; resultRequest?: string; resultResponse?: string };
type Leaf = { path: string; key: string; value: unknown };
function leaves(value: unknown, path = '', depth = 0): Leaf[] {
    if (depth > 12) throw new Error('响应示例嵌套过深');
    if (Array.isArray(value)) return value.flatMap(item => leaves(item, `${path}.*`, depth + 1));
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, child]) => {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('示例含不允许的字段');
        return leaves(child, path ? `${path}.${key}` : key, depth + 1);
    });
    return [{ path, key: path.split('.').pop() || '', value }];
}
function response(text: string, label: string): Leaf[] {
    try { const value = JSON.parse(text); if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(); return leaves(value); }
    catch (cause) { throw new Error(`${label}须为有效的 JSON 对象${cause instanceof Error && cause.message.includes('示例') ? `：${cause.message}` : ''}`); }
}
const isOutputPath = (path: string) => !/status_url|response_url|query_url|poll_url|cancel_url|thumbnail|preview|cover|metadata|usage|billing|(^|\.)(input|references?|sources?|refs?)(\.|_)/i.test(path);
const mediaPaths = (items: Leaf[], image: boolean) => {
    const candidates = items.filter(item => typeof item.value === 'string' && /^(https?:\/\/|\/[^/])/i.test(item.value)
        && isOutputPath(item.path) && (image ? /url|image|photo|picture|output|result|download/i : /url|video|output|result|download/i).test(item.path));
    const preferred = candidates.filter(item => (image ? /image|photo|picture|download/i : /video|download/i).test(item.path));
    return [...new Set((preferred.length ? preferred : candidates).map(item => item.path))];
};
const base64Paths = (items: Leaf[]) => [...new Set(items.filter(item => typeof item.value === 'string' && item.value.trim() && isOutputPath(item.path)
    && (/^(b64_json|base64|image_base64|imageBase64|image_data)$/.test(item.key) || /\.inline(?:Data|_data)\.data$/.test(item.path) || /^data:image\//i.test(item.value))).map(item => item.path))];
const statusField = (items: Leaf[]) => {
    const candidates = items.filter(item => /^(status|state|task_status|taskStatus|job_status|jobStatus|phase|done)$/.test(item.key)
        && !/\.\*|metadata|(^|\.)(video|image|asset|output)\./i.test(item.path) && ['string', 'number', 'boolean'].includes(typeof item.value));
    return candidates.find(item => typeof item.value === 'string' && /(^|\.)(data|task|job|request|operation)\./.test(item.path))
        || candidates.find(item => typeof item.value === 'string') || candidates[0];
};

/** Match only supplied examples. Normalize to the same origin while retaining every actual path prefix. */
export function matchAsyncMediaExamples(config: ApiConfig, examples: AsyncMediaExamples): ApiConfig {
    const image = config.type === 'Image';
    const media = image ? '图片' : '视频';
    if (!config.customProtocol) throw new Error(`请先导入${media}提交请求`);
    const protocol: CustomMediaProtocol = structuredClone(config.customProtocol);
    const base = new URL(config.url);
    const root = base.origin;
    const submit = response(examples.submitResponse, '提交响应');
    const task = submit.find(item => /^(task_id|taskId|request_id|requestId|job_id|jobId|operation_id)$/.test(item.key))
        || submit.find(item => item.key === 'id' && /task|request|job|operation/i.test(item.path))
        || submit.find(item => item.key === 'id' && item.path.split('.').length <= 2);
    if (!task || !['string', 'number'].includes(typeof task.value) || !String(task.value).trim()) throw new Error('提交响应中未找到任务 ID，请补充 task_id、request_id 或 id 等字段');
    const taskId = String(task.value);
    const templatePath = (input: string): string => {
        const text = input.replace(/\{(?:task_?id|request_?id|job_?id|id)\}/gi, '{id}');
        const url = new URL(/^https?:\/\//i.test(text) ? text : `${config.url.replace(/\/+$/, '')}${text}`);
        if (url.origin !== root || url.username || url.password || url.hash || /\\/.test(input)) throw new Error('查询与结果地址须与提交地址同源，不能包含账号、密码或片段');
        if ([...url.searchParams.keys()].some(key => /^(key|token|api_key|signature)$/i.test(key))) throw new Error('查询地址中的密钥请改用认证设置');
        url.pathname = url.pathname.split('/').map(segment => decodeURIComponent(segment) === taskId ? '{id}' : segment).join('/');
        for (const [key, value] of url.searchParams) if (value === taskId) url.searchParams.set(key, '{id}');
        return `${url.pathname}${url.search}`.replace(/%7Bid%7D/gi, '{id}');
    };
    const bindTaskId = (value: unknown, key = ''): unknown => {
        if ((value === task.value || String(value) === taskId) && /id|task|request|job|ticket|handle|operation/i.test(key)) return typeof value === 'number' ? '$taskIdNumber' : '$taskId';
        if (Array.isArray(value)) return value.map(child => bindTaskId(child, key));
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, bindTaskId(child, name)]));
        return value;
    };
    const request = (text: string, fallback?: NonNullable<CustomMediaProtocol['poll']>['result']) => {
        if (!text.trim()) { if (fallback) return { path: templatePath(fallback.path), method: fallback.method, ...(fallback.body ? { body: bindTaskId(fallback.body) as Record<string, unknown> } : {}) }; throw new Error('请提供查询 cURL、完整 URL，或在提交响应中提供 status_url'); }
        if (/^https?:\/\//i.test(text.trim()) || text.trim().startsWith('/')) return { path: templatePath(text.trim()), method: 'GET' as const };
        const parsed = parseCustomApiExample(text, true);
        if (parsed.protocol.format !== 'json') throw new Error('查询请求请使用 GET 或 JSON POST');
        if (parsed.method === 'GET' && Object.keys(parsed.body).length) throw new Error('GET 查询不能携带 JSON 请求体，请核对查询方式或改用 URL 查询参数');
        if (parsed.key && parsed.key !== config.key) throw new Error('查询示例使用了不同密钥，请与提交认证核对后再导入');
        const hasAuthentication = parsed.key || parsed.protocol.auth === 'header' || parsed.protocol.auth === 'key';
        if (hasAuthentication && (parsed.protocol.auth !== protocol.auth || parsed.protocol.authHeader?.toLowerCase() !== protocol.authHeader?.toLowerCase())) throw new Error('查询示例的认证方式与提交不同，请先核对认证设置');
        if (Object.keys(parsed.protocol.headers || {}).length && JSON.stringify(parsed.protocol.headers) !== JSON.stringify(protocol.headers || {})) throw new Error('查询示例含不同请求头，请先核对附加 Headers');
        const path = parsed.hasUrl ? templatePath(`${parsed.url}${parsed.protocol.path}`) : fallback ? templatePath(fallback.path) : '';
        if (!path) throw new Error('JSON 查询参数还需要填写查询地址');
        return { path, method: parsed.hasUrl ? parsed.method : 'POST' as const, ...(parsed.method === 'POST' || !parsed.hasUrl ? { body: bindTaskId(parsed.body) as Record<string, unknown> } : {}) };
    };
    const queryUrl = submit.find(item => /^(status_url|poll_url|query_url)$/.test(item.key) && typeof item.value === 'string')?.value;
    const query = request(examples.queryRequest || String(queryUrl || ''), protocol.poll);
    const success = response(examples.queryResponse, '查询成功响应');
    const failure = examples.failureResponse?.trim() ? response(examples.failureResponse, '查询失败响应') : [];
    const status = statusField(success);
    const failedStatus = status ? failure.find(item => item.path === status.path) : undefined;
    const resultUrl = submit.find(item => /^(response_url|result_url)$/.test(item.key) && typeof item.value === 'string')?.value;
    const resultRequest = examples.resultRequest?.trim() || (examples.resultResponse?.trim() ? String(resultUrl || '') : '');
    const separateResult = !!resultRequest || !!examples.resultResponse?.trim();
    const final = separateResult ? response(examples.resultResponse || '', '独立结果响应') : success;
    const results = mediaPaths(final, image);
    const encodedImages = image ? base64Paths(final) : [];
    if (!results.length && !encodedImages.length) throw new Error(`成功响应中未找到${media}地址${image ? '或 Base64 图片字段' : ''}；若需要再次查询结果，请补充结果请求和结果响应`);
    if (separateResult && !status) throw new Error('分步查询需要成功响应中的 status 或 state 字段');
    const error = failure.find(item => /^(message|error|error_message|errorMessage|detail)$/.test(item.key) && typeof item.value === 'string');
    const progress = success.find(item => /^(progress|percent|percentage)$/.test(item.key));
    const submitUrl = new URL(customMediaUrl(config.url, protocol.path));
    protocol.path = `${submitUrl.pathname}${submitUrl.search}`;
    protocol.resultPaths = results; protocol.base64Paths = encodedImages;
    if (error) protocol.errorPath = error.path;
    protocol.poll = { ...query, taskIdPath: task.path, statusPath: status?.path || '', successValues: status ? [String(status.value)] : [],
        failureValues: failedStatus ? [String(failedStatus.value)] : protocol.poll?.failureValues || ['FAILED', 'ERROR', 'CANCELLED', 'CANCELED'],
        ...(progress ? { progressPath: progress.path } : {}), ...(!status ? { successOnResult: true } : {}),
        ...(separateResult ? { result: request(resultRequest, protocol.poll?.result) } : {}) };
    const errorMessage = validateCustomMediaProtocol(protocol);
    if (errorMessage) throw new Error(errorMessage);
    return { ...config, url: root, customProtocol: protocol, inheritProviderConnection: false, autoMatchTemplate: false, followGlobalBaseUrl: false };
}

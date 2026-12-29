import { appendRequestHeaders } from './providerHeaders';

/** Declarative media API mapping. Only named canvas values are substituted; no code is executed. */
export type CustomMediaProtocol = {
    version: 1;
    path: string;
    format: 'json' | 'multipart';
    body: Record<string, unknown>;
    referenceMode: 'url' | 'dataUrl';
    auth: 'bearer' | 'key' | 'header' | 'none';
    authHeader?: string;
    headers?: Record<string, string>;
    resultPaths: string[];
    base64Paths?: string[];
    errorPath?: string;
    /** 目录 Schema 中的枚举；发参时保留服务商要求的大小写和类型。 */
    valueOptions?: Record<string, (string | number)[]>;
    requiredFields?: string[];
    /** OpenAI 风格 /images/generations 连了参考图时：auto 按模型与网关报错自动选择，edits 始终改走 /images/edits，generations 保持原接口。 */
    imageEditRoute?: 'auto' | 'edits' | 'generations';
    poll?: {
        path: string;
        method: 'GET' | 'POST';
        body?: Record<string, unknown>;
        taskIdPath: string;
        statusPath: string;
        successValues: string[];
        failureValues: string[];
        progressPath?: string;
        /** Some status responses omit a state and return media only when complete. */
        successOnResult?: boolean;
        /** Fetch final JSON after status succeeds (for example Fal Queue). */
        result?: { path: string; method: 'GET' | 'POST'; body?: Record<string, unknown> };
    };
};

export const CANVAS_API_VALUES = {
    '$model': '模型 ID', '$prompt': '画布提示词', '$ratio': '比例', '$resolution': '分辨率',
    '$duration': '时长（秒数或特殊值）', '$durationText': '时长（字符串）', '$count': '数量（每个画布任务 1 份）',
    '$images': '全部参考图', '$firstImage': '第一张参考图 / 首帧', '$lastImage': '最后一张参考图 / 尾帧',
    '$videos': '全部参考视频', '$audios': '全部参考音频', '$firstVideo': '第一个参考视频', '$firstAudio': '第一个参考音频',
    '$imageParts': '全部参考图（Gemini 原生格式）',
    '$mask': '蒙版', '$seed': '种子', '$size': '宽×高', '$taskId': '远程任务 ID', '$taskIdNumber': '远程任务 ID（数字）',
    '$quality': '画质', '$background': '背景', '$outputFormat': '输出格式',
} as const;
export const CUSTOM_MEDIA_ROLE_VALUES: Record<string, string> = {
    first_frame: '$firstImage', last_frame: '$lastImage',
    reference_image: '$images', reference_video: '$videos', reference_audio: '$audios',
};
const reserved = new Set(['__proto__', 'constructor', 'prototype']);
const headerPattern = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;
const blockedHeaders = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'upgrade', 'cookie', 'content-type', 'authorization']);

export function formatCustomMediaDuration(value: string | number): string {
    const text = String(value);
    return Number.isFinite(Number(text)) && Number(text) > 0 ? `${text}s` : text;
}

export function customMediaUrl(base: string, path: string, taskId?: string, modelName?: string): string {
    if (!path.startsWith('/') || path.startsWith('//') || /[\\\r\n\0#]/.test(path)) throw new Error('接口路径须以 / 开头，不能填写其他域名');
    const root = new URL(base);
    const resolved = new URL(`${base.replace(/\/+$/, '')}${path.replace(/\{id\}/g, encodeURIComponent(taskId || '')).replace(/\{model\}/g, encodeURIComponent(modelName || ''))}`);
    if (resolved.origin !== root.origin || resolved.username || resolved.password) throw new Error('接口地址不合法');
    return resolved.href;
}

export function validateCustomMediaProtocol(value: CustomMediaProtocol): string | null {
    try {
        if (value.version !== 1 || !['json', 'multipart'].includes(value.format)) throw new Error('不支持的接口格式');
        customMediaUrl('https://example.invalid', value.path);
        if (!['url', 'dataUrl'].includes(value.referenceMode) || !['bearer', 'key', 'header', 'none'].includes(value.auth)) throw new Error('请选择参考图和认证方式');
        if (!value.body || typeof value.body !== 'object' || Array.isArray(value.body)) throw new Error('请求参数须为 JSON 对象');
        if (value.imageEditRoute !== undefined && !['auto', 'edits', 'generations'].includes(value.imageEditRoute)) throw new Error('参考图接口须为自动、edits 或 generations');
        const walk = (v: unknown, depth = 0): void => {
            if (depth > 12) throw new Error('参数嵌套过深');
            if (typeof v === 'string' && v.startsWith('$') && !Object.prototype.hasOwnProperty.call(CANVAS_API_VALUES, v)) throw new Error(`未知画布参数：${v}`);
            if (v && typeof v === 'object') Object.entries(v).forEach(([k, child]) => {
                if (reserved.has(k)) throw new Error('参数包含不允许的字段');
                walk(child, depth + 1);
            });
        };
        walk(value.body);
        if (value.format === 'multipart' && JSON.stringify(value.body).includes('"$imageParts"')) throw new Error('Gemini 参考图请使用 JSON 请求格式');
        if (value.requiredFields && (!Array.isArray(value.requiredFields) || value.requiredFields.some((path) => typeof path !== 'string' || !/^[\w.-]+$/.test(path) || path.split('.').some((key) => reserved.has(key))))) throw new Error('必填参数须使用有效的字段路径');
        for (const [path, options] of Object.entries(value.valueOptions || {})) {
            if (!/^[\w.-]+$/.test(path) || path.split('.').some((key) => reserved.has(key)) || !Array.isArray(options) || !options.length || options.length > 256 || options.some((v) => typeof v !== 'string' && (typeof v !== 'number' || !Number.isFinite(v)))) throw new Error('参数枚举须为有效字段路径和字符串或数字列表');
        }
        if (value.headers && (typeof value.headers !== 'object' || Array.isArray(value.headers))) throw new Error('附加请求头须为 JSON 对象');
        const names = new Set<string>();
        for (const [name, v] of Object.entries(value.headers || {})) {
            if (!headerPattern.test(name) || blockedHeaders.has(name.toLowerCase()) || names.has(name.toLowerCase()) || typeof v !== 'string' || /[\r\n\0]/.test(v)) throw new Error('附加请求头不合法；认证请使用上方认证设置');
            names.add(name.toLowerCase());
        }
        if (value.auth === 'header' && (!headerPattern.test(value.authHeader || '') || blockedHeaders.has((value.authHeader || '').toLowerCase()) || names.has((value.authHeader || '').toLowerCase()))) throw new Error('请填写有效且不与附加请求头重复的认证 Header，例如 x-api-key');
        const paths = [...value.resultPaths, ...(value.base64Paths || []), value.errorPath].filter(Boolean) as string[];
        if (value.poll) {
            customMediaUrl('https://example.invalid', value.poll.path, 'test');
            if (!['GET', 'POST'].includes(value.poll.method)) throw new Error('查询仅支持 GET / POST');
            if (!value.poll.path.includes('{id}') && !(value.poll.method === 'POST' && /"\$taskId(?:Number)?"/.test(JSON.stringify(value.poll.body || {})))) throw new Error('查询地址须含 {id}，或 POST 查询参数须使用 $taskId');
            if (value.poll.successOnResult !== undefined && typeof value.poll.successOnResult !== 'boolean') throw new Error('按结果判断完成须为是或否');
            if (!value.poll.taskIdPath || (!value.poll.successOnResult && (!value.poll.statusPath || !value.poll.successValues.length || !value.poll.failureValues.length))) throw new Error('请补全任务 ID、状态字段和成功/失败状态');
            if (value.poll.result && value.poll.successOnResult && !value.poll.statusPath) throw new Error('分步取回结果需要明确的完成状态字段');
            const success = value.poll.successValues.map((v) => v.toLowerCase());
            if (value.poll.failureValues.some((v) => success.includes(v.toLowerCase()))) throw new Error('成功与失败状态不能重复');
            paths.push(value.poll.taskIdPath, ...(value.poll.statusPath ? [value.poll.statusPath] : []), ...(value.poll.progressPath ? [value.poll.progressPath] : []));
            if (value.poll.body && (typeof value.poll.body !== 'object' || Array.isArray(value.poll.body))) throw new Error('查询参数须为 JSON 对象');
            walk(value.poll.body || {});
            if (value.poll.result) {
                const result = value.poll.result;
                customMediaUrl('https://example.invalid', result.path, 'test');
                if (!['GET', 'POST'].includes(result.method)) throw new Error('结果查询仅支持 GET / POST');
                if (!result.path.includes('{id}') && !(result.method === 'POST' && /"\$taskId(?:Number)?"/.test(JSON.stringify(result.body || {})))) throw new Error('结果查询须绑定远程任务 ID');
                if (result.body && (typeof result.body !== 'object' || Array.isArray(result.body))) throw new Error('结果查询参数须为 JSON 对象');
                walk(result.body || {});
            }
        }
        if (!value.resultPaths.length && !value.base64Paths?.length) throw new Error('请指定结果地址或 Base64 字段');
        if (paths.some((p) => !/^[\w*.-]+$/.test(p) || p.split('.').some((k) => reserved.has(k)))) throw new Error('返回字段使用 data.images.*.url 这样的路径');
        return null;
    } catch (e) { return e instanceof Error ? e.message : '接口配置不完整'; }
}

/** 请求体中映射到某个画布参数的字段，在 valueOptions 中记录的合法取值。 */
export function customMediaTokenOptions(protocol: CustomMediaProtocol | undefined, token: string): string[] {
    if (!protocol?.valueOptions) return [];
    const paths = findCustomMediaTokenPaths(protocol.body, token);
    const options = paths.flatMap(path => protocol.valueOptions?.[path] || []);
    return [...new Set(options.map(String))];
}

/** 找出请求体中精确绑定到某个画布参数 token 的字段路径（如 size、generationConfig.imageConfig.aspectRatio）。 */
export function findCustomMediaTokenPaths(body: unknown, token: string): string[] {
    const paths: string[] = [];
    const walk = (value: unknown, path: string, depth = 0): void => {
        if (value === token) {
            if (path) paths.push(path);
            return;
        }
        if (depth >= 12 || !value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            value.forEach((child, index) => walk(child, path ? `${path}.${index}` : String(index), depth + 1));
            return;
        }
        Object.entries(value).forEach(([key, child]) => {
            if (reserved.has(key)) return;
            walk(child, path ? `${path}.${key}` : key, depth + 1);
        });
    };
    walk(body, '');
    return paths;
}

export type CustomMediaSizeBindings = {
    ratioPaths: string[];
    sizePaths: string[];
    resolutionPaths: string[];
    hasRatio: boolean;
    hasSize: boolean;
    hasResolution: boolean;
    hasAnySize: boolean;
};

/** 统计当前自定义接口是否真的把比例 / 像素 / 分辨率映射进了请求体。 */
export function getCustomMediaSizeBindings(protocol: CustomMediaProtocol | undefined): CustomMediaSizeBindings {
    const ratioPaths = protocol ? findCustomMediaTokenPaths(protocol.body, '$ratio') : [];
    const sizePaths = protocol ? findCustomMediaTokenPaths(protocol.body, '$size') : [];
    const resolutionPaths = protocol ? findCustomMediaTokenPaths(protocol.body, '$resolution') : [];
    const hasRatio = ratioPaths.length > 0;
    const hasSize = sizePaths.length > 0;
    const hasResolution = resolutionPaths.length > 0;
    return {
        ratioPaths,
        sizePaths,
        resolutionPaths,
        hasRatio,
        hasSize,
        hasResolution,
        hasAnySize: hasRatio || hasSize || hasResolution,
    };
}

/** 按比例与分辨率档位换算像素字符串；Auto/自适应返回 auto，不再误算为正方形。 */
export function computeCustomMediaPixelSize(ratio: string, resolution: string): string {
    const trimmedRatio = String(ratio || '').trim();
    if (!trimmedRatio || /^(auto|自适应)$/i.test(trimmedRatio)) return 'auto';
    if (/^\d+x\d+$/i.test(trimmedRatio)) return trimmedRatio.toLowerCase();
    const [rw, rh] = trimmedRatio.split(':').map(Number);
    const pixels = parseFloat(String(resolution || '')) * 1024;
    const longest = Number.isFinite(pixels) && pixels >= 512 && pixels <= 8192 ? pixels : 1024;
    const width = rw > 0 && rh > 0 ? Math.round((rw >= rh ? longest : longest * rw / rh) / 8) * 8 : longest;
    const height = rw > 0 && rh > 0 ? Math.round((rh >= rw ? longest : longest * rh / rw) / 8) * 8 : longest;
    return `${width}x${height}`;
}

export type CustomMediaSizeMode = 'ratio' | 'size' | 'none';

function isValidBodyFieldPath(path: string): boolean {
    return !!path && /^[\w.-]+$/.test(path) && path.split('.').every((seg) => !!seg && !reserved.has(seg));
}

function removeTokensFromBody(node: unknown, tokens: ReadonlySet<string>): unknown {
    if (Array.isArray(node)) return node.map((item) => removeTokensFromBody(item, tokens));
    if (!node || typeof node !== 'object') return node;
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
        if (reserved.has(key)) continue;
        if (typeof value === 'string' && tokens.has(value)) continue;
        next[key] = removeTokensFromBody(value, tokens);
    }
    return next;
}

function setBodyFieldPath(root: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
    const parts = path.split('.');
    const assign = (target: Record<string, unknown>, index: number): Record<string, unknown> => {
        const key = parts[index];
        if (index === parts.length - 1) return { ...target, [key]: value };
        const existing = target[key];
        const child = existing && typeof existing === 'object' && !Array.isArray(existing)
            ? existing as Record<string, unknown>
            : {};
        return { ...target, [key]: assign(child, index + 1) };
    };
    return assign(root, 0);
}

/** 统一切换自定义接口的比例/像素发送方式（及可选独立分辨率字段），保持其余请求字段不变。 */
export function applyCustomMediaSizeMode(
    protocol: CustomMediaProtocol,
    mode: CustomMediaSizeMode,
    fieldPath?: string,
    options?: { resolutionField?: string | null },
): CustomMediaProtocol {
    const existing = getCustomMediaSizeBindings(protocol);
    const removeTokens = new Set<string>(['$ratio', '$size']);
    if (options?.resolutionField !== undefined) removeTokens.add('$resolution');
    let nextBody = removeTokensFromBody(protocol.body, removeTokens) as Record<string, unknown>;
    const removedPaths = new Set<string>([...existing.ratioPaths, ...existing.sizePaths]);
    if (options?.resolutionField !== undefined) existing.resolutionPaths.forEach((p) => removedPaths.add(p));
    const keptPaths = new Set<string>();
    if (mode !== 'none') {
        const fallbackField = mode === 'size' ? 'size' : 'aspect_ratio';
        const target = (fieldPath ?? '').trim() || fallbackField;
        if (isValidBodyFieldPath(target)) {
            nextBody = setBodyFieldPath(nextBody, target, mode === 'size' ? '$size' : '$ratio');
            keptPaths.add(target);
        }
    }
    if (options?.resolutionField) {
        const resTarget = options.resolutionField.trim();
        if (isValidBodyFieldPath(resTarget)) {
            nextBody = setBodyFieldPath(nextBody, resTarget, '$resolution');
            keptPaths.add(resTarget);
        }
    }
    let nextValueOptions = protocol.valueOptions;
    if (protocol.valueOptions) {
        const entries = Object.entries(protocol.valueOptions).filter(([path]) => !removedPaths.has(path) || keptPaths.has(path));
        nextValueOptions = entries.length ? Object.fromEntries(entries) : undefined;
    }
    return { ...protocol, body: nextBody, ...(protocol.valueOptions ? { valueOptions: nextValueOptions } : {}) };
}

/** 生成 1 行「实际会发出什么」的简明预览，用于设置卡片与画布弹层提示。 */
export function formatCustomMediaSizePreview(
    protocol: CustomMediaProtocol | undefined,
    ratio: string,
    resolution?: string,
    options?: { sizeValue?: string; ratioValue?: string; resolutionValue?: string },
): { mapped: boolean; summary: string; entries: string[] } {
    const bindings = getCustomMediaSizeBindings(protocol);
    if (!bindings.hasAnySize) {
        return { mapped: false, summary: '未映射，由服务商默认决定', entries: [] };
    }
    const effectiveRatio = options?.ratioValue ?? (String(ratio || '').trim() || 'Auto');
    const effectiveRes = options?.resolutionValue ?? String(resolution || '').trim();
    const effectiveSize = options?.sizeValue ?? computeCustomMediaPixelSize(effectiveRatio, effectiveRes || '1K');
    const isGemini = JSON.stringify(protocol?.body || {}).includes('"$imageParts"');
    const entries: string[] = [];
    for (const path of bindings.ratioPaths) {
        if (isGemini && /^(auto|自适应)$/i.test(effectiveRatio)) {
            entries.push(`${path}: （自适应省略）`);
        } else {
            entries.push(`${path}: "${effectiveRatio}"`);
        }
    }
    for (const path of bindings.sizePaths) {
        entries.push(`${path}: "${effectiveSize}"`);
    }
    for (const path of bindings.resolutionPaths) {
        const resDisplay = isGemini && effectiveRes ? effectiveRes.toUpperCase() : effectiveRes;
        if (resDisplay) entries.push(`${path}: "${resDisplay}"`);
    }
    return { mapped: true, summary: entries.join(' · '), entries };
}

export function readCustomMediaPath(data: unknown, path: string): unknown[] {
    if (!path) return [];
    return path.split('.').reduce<unknown[]>((values, key) => values.flatMap((v) => {
        if (!v || typeof v !== 'object' || reserved.has(key)) return [];
        if (key === '*') return Array.isArray(v) ? v : Object.values(v);
        return Object.prototype.hasOwnProperty.call(v, key) ? [(v as Record<string, unknown>)[key]] : [];
    }), [data]);
}

export function mapCustomMediaBody(body: unknown, values: Record<string, unknown>): unknown {
    if (typeof body === 'string' && Object.prototype.hasOwnProperty.call(CANVAS_API_VALUES, body)) return values[body];
    if (Array.isArray(body)) return body.flatMap((v) => {
        if (v === '$imageParts') return values[v] || [];
        // A typed media entry is a template for every connected asset of that role.
        if (v && typeof v === 'object' && Object.hasOwn(CUSTOM_MEDIA_ROLE_VALUES, v.type) && v.url === CUSTOM_MEDIA_ROLE_VALUES[v.type]) {
            const urls = values[v.url];
            return (Array.isArray(urls) ? urls : urls === undefined ? [] : [urls])
                .map(url => mapCustomMediaBody({ ...v, url }, values));
        }
        return [mapCustomMediaBody(v, values)];
    }).filter((v) => v !== undefined);
    if (body && typeof body === 'object') return Object.fromEntries(Object.entries(body).filter(([k]) => !reserved.has(k)).map(([k, v]) => [k, mapCustomMediaBody(v, values)]).filter(([, v]) => v !== undefined));
    return body;
}

export function customMediaHeaders(protocol: CustomMediaProtocol, apiKey: string, multipart = false): Record<string, string> {
    const headers = { ...protocol.headers };
    if (protocol.auth === 'bearer') headers.Authorization = `Bearer ${apiKey}`;
    if (protocol.auth === 'key') headers.Authorization = `Key ${apiKey}`;
    if (protocol.auth === 'header') headers[protocol.authHeader || 'x-api-key'] = apiKey;
    if (!multipart) headers['Content-Type'] = 'application/json';
    return headers;
}

/** Normalize into the canvas' existing result/poll shape; only configured paths are read. */
export function normalizeCustomMediaResponse(data: unknown, protocol: CustomMediaProtocol, polling = false, baseUrl?: string): Record<string, unknown> {
    const scalar = (path?: string) => path ? readCustomMediaPath(data, path)[0] : undefined;
    const rawStatus = String(scalar(protocol.poll?.statusPath) ?? '').toLowerCase();
    const failed = protocol.poll?.failureValues.some((s) => s.toLowerCase() === rawStatus);
    const succeeded = protocol.poll?.successValues.some((s) => s.toLowerCase() === rawStatus);
    const error = scalar(protocol.errorPath);
    if (failed || (protocol.poll && typeof error === 'string' && error && /error|fail/i.test(protocol.errorPath || ''))) return { status: 'FAILED', error: { message: String(error || `接口任务失败：${rawStatus}`) } };
    const id = scalar(protocol.poll?.taskIdPath);
    const hasTaskId = protocol.poll && (typeof id === 'string' || typeof id === 'number') && String(id).trim();
    if (!polling && hasTaskId && !succeeded) return { task_id: String(id), status: 'PROCESSING' };
    const urls = protocol.resultPaths.flatMap((p) => readCustomMediaPath(data, p)).flat()
        .map(v => typeof v === 'string' && baseUrl && v.startsWith('/') && !v.startsWith('//') ? new URL(v, new URL(baseUrl).origin).href : v)
        .filter((v): v is string => typeof v === 'string' && /^https?:\/\/|^data:(image|video)\//i.test(v));
    const base64 = (protocol.base64Paths || []).flatMap((p) => /\.inline(?:Data|_data)\.data$/.test(p)
        ? readCustomMediaPath(data, p.slice(0, -5)).flatMap((part: any) => typeof part?.data === 'string' && part.data && /^image\/[\w.+-]+$/.test(part.mimeType || part.mime_type || 'image/png')
            ? [`data:${part.mimeType || part.mime_type || 'image/png'};base64,${part.data}`] : [])
        : readCustomMediaPath(data, p)).flat().filter((v): v is string => typeof v === 'string' && !!v);
    if (urls.length || base64.length) {
        if (polling && !succeeded && !(protocol.poll?.successOnResult && !rawStatus)) return { status: 'PROCESSING' };
        const results = [...urls, ...base64.map((v) => v.startsWith('data:image/') ? v : `data:image/png;base64,${v}`)];
        return { status: 'SUCCESS', data: [...new Set(results)].map((url) => ({ url })) };
    }
    if (!polling && hasTaskId) return { task_id: String(id), status: 'PROCESSING' };
    if (succeeded) return { status: 'FAILED', error: { message: '任务已成功，但指定的结果字段中没有图片或视频，请检查返回字段配置' } };
    if (polling) {
        const progress = Number(scalar(protocol.poll?.progressPath));
        return { status: 'PROCESSING', ...(Number.isFinite(progress) ? { progress: Math.min(99, Math.max(0, progress)) } : {}) };
    }
    throw new Error(String(scalar(protocol.errorPath) || '响应中未找到结果或任务 ID，请检查返回字段配置'));
}

export function customMediaPollRequest(protocol: CustomMediaProtocol, baseUrl: string, apiKey: string, taskId: string, requestHeaders?: Record<string, string>, result = false) {
    if (!protocol.poll) throw new Error('未配置任务查询接口');
    const query = result ? protocol.poll.result : protocol.poll;
    if (!query) throw new Error('未配置结果查询接口');
    if (/"\$taskIdNumber"/.test(JSON.stringify(query.body)) && !Number.isFinite(Number(taskId))) throw new Error('远程任务 ID 不是有效数字');
    return { url: customMediaUrl(baseUrl, query.path, taskId), options: {
        method: query.method, headers: appendRequestHeaders(customMediaHeaders(protocol, apiKey), requestHeaders),
        ...(query.method === 'POST' ? { body: JSON.stringify(mapCustomMediaBody(query.body || { id: '$taskId' }, { '$taskId': taskId, '$taskIdNumber': Number(taskId) })) } : {}),
    } };
}

export function createCustomMediaProtocol(): CustomMediaProtocol {
    return { version: 1, path: '/v1/images/generations', format: 'json', body: { model: '$model', prompt: '$prompt' }, referenceMode: 'url', auth: 'bearer',
        resultPaths: ['data.*.url', 'data.url', 'output.*', 'data.images.*.url', 'data.video_url'], base64Paths: ['data.*.b64_json'], errorPath: 'error.message' };
}

export function createGeminiImageProtocol(): CustomMediaProtocol {
    return { ...createCustomMediaProtocol(), path: '/v1beta/models/{model}:generateContent', referenceMode: 'dataUrl',
        body: { contents: [{ role: 'user', parts: [{ text: '$prompt' }, '$imageParts'] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '$ratio' } } },
        resultPaths: [], base64Paths: ['candidates.*.content.parts.*.inlineData.data', 'candidates.*.content.parts.*.inline_data.data'] };
}

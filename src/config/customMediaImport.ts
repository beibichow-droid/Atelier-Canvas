import { createCustomMediaProtocol, createGeminiImageProtocol, CUSTOM_MEDIA_ROLE_VALUES, formatCustomMediaDuration, type CustomMediaProtocol } from './customMediaProtocol';

const aliases: Record<string, string> = {
    model: '$model', prompt: '$prompt', aspect_ratio: '$ratio', aspectratio: '$ratio', ratio: '$ratio',
    resolution: '$resolution', duration: '$duration', seconds: '$duration', n: '$count', num_images: '$count',
    image_urls: '$images', images: '$images', input_images: '$images', image: '$firstImage', image_url: '$firstImage',
    first_frame: '$firstImage', first_frame_url: '$firstImage', last_frame: '$lastImage', last_frame_url: '$lastImage',
    imageurl: '$firstImage', imageurls: '$images', start_image_url: '$firstImage', end_image_url: '$lastImage',
    duration_seconds: '$duration', durationseconds: '$duration',
    mask: '$mask', mask_url: '$mask', seed: '$seed', size: '$size',
};
export function canvasTokenForField(name: string, type?: string): string | undefined {
    const token = aliases[name.toLowerCase()] || ({ quality: '$quality', background: '$background', output_format: '$outputFormat' } as Record<string, string>)[name.toLowerCase()];
    if (token === '$duration' && type === 'string') return '$durationText';
    if (token === '$firstImage' && type === 'array') return '$images';
    return token;
}
export type CustomMediaImport = { protocol: CustomMediaProtocol; url?: string; modelName?: string; key?: string; resolution?: string; duration?: string };

function shellWords(source: string): string[] {
    const words: string[] = []; let word = '', quote = '', active = false;
    for (let i = 0; i < source.length; i++) {
        const c = source[i];
        if (c === '\\' && quote !== "'") {
            const next = source[++i];
            if (next === undefined) throw new Error('cURL 末尾有未完成的转义');
            word += quote === '"' && !['"', '\\', '$', '`'].includes(next) ? `\\${next}` : next;
        } else if (quote) { if (c === quote) quote = ''; else word += c; }
        else if (c === "'" || c === '"') { quote = c; active = true; }
        else if (/\s/.test(c)) { if (word || active) { words.push(word); word = ''; active = false; } }
        else word += c;
    }
    if (quote) throw new Error('cURL 引号未闭合，请粘贴完整示例');
    if (word || active) words.push(word);
    return words;
}

export function parseCustomApiExample(text: string, query = false): CustomMediaImport & { body: Record<string, unknown>; hasUrl: boolean; method: 'GET' | 'POST' } {
    const source = text.trim().replace(/^```(?:\w+)?\s*\n?/, '').replace(/\n?```$/, '').replace(/(?:\\|`|\^)\r?\n/g, ' ');
    const result: CustomMediaImport = { protocol: createCustomMediaProtocol() };
    let body: Record<string, unknown> = {};
    let method = 'POST';
    if (source.startsWith('{')) body = JSON.parse(source);
    else {
        const words = shellWords(source);
        if (!/^curl(?:\.exe)?$/i.test(words.shift() || '')) throw new Error('请粘贴 cURL 请求示例或请求体 JSON');
        const headers: Record<string, string> = {}; const seen = new Set<string>(); let url = '', json = '', multipart = false, explicitMethod = false;
        method = query ? 'GET' : 'POST';
        const value = (i: number) => { if (words[i] === undefined) throw new Error('cURL 参数缺少值'); return words[i]; };
        for (let i = 0; i < words.length; i++) {
            const token = words[i];
            if (['-X', '--request'].includes(token)) { method = value(++i).toUpperCase(); explicitMethod = true; }
            else if (['-H', '--header'].includes(token)) {
                const entry = value(++i), split = entry.indexOf(':');
                if (split < 1) throw new Error('请求头应使用 Header: value 格式');
                const name = entry.slice(0, split).trim(), v = entry.slice(split + 1).trim(), lower = name.toLowerCase();
                if (seen.has(lower)) throw new Error(`重复请求头：${name}`); seen.add(lower);
                if (lower === 'authorization') {
                    if (!/^(Bearer|Key)\s+/i.test(v)) throw new Error('当前可导入 Bearer、Fal Key 或 x-api-key 认证，请在高级设置调整认证方式');
                    result.protocol.auth = /^Key\s+/i.test(v) ? 'key' : 'bearer';
                    result.key = v.replace(/^(Bearer|Key)\s+/i, '');
                } else if (['x-api-key', 'api-key', 'x-goog-api-key'].includes(lower)) {
                    result.protocol.auth = 'header'; result.protocol.authHeader = name; result.key = v;
                } else if (lower !== 'content-type') headers[name] = v;
                else if (!/application\/json|multipart\/form-data/i.test(v)) throw new Error('当前支持 JSON 和 multipart 请求体');
            } else if (['-d', '--data', '--data-raw', '--data-binary', '--json'].includes(token)) {
                if (json) throw new Error('请将多个 data 参数合并为一个 JSON 对象');
                json = value(++i);
                if (!explicitMethod) method = 'POST';
                if (json.startsWith('@')) throw new Error('请粘贴 JSON 内容，不读取示例中的本地文件');
            } else if (['-F', '--form'].includes(token)) {
                multipart = true; const entry = value(++i), split = entry.indexOf('=');
                if (split < 1) throw new Error('form 参数应为 field=value');
                const name = entry.slice(0, split), v = entry.slice(split + 1);
                if (['__proto__', 'constructor', 'prototype'].includes(name)) throw new Error('参数包含不允许的字段');
                body[name] = v.startsWith('@') ? name.toLowerCase().includes('mask') ? '$mask' : '$images' : v;
            } else if (token === '--url') url = value(++i);
            else if (/^https?:\/\//i.test(token)) { if (url) throw new Error('一次仅导入一个提交请求'); url = token; }
            else if (!['-L', '--location', '-s', '--silent', '-S', '--show-error', '--compressed', '-N', '--no-buffer'].includes(token)) throw new Error(`暂不识别 cURL 参数 ${token}；可只粘贴请求体 JSON 并填写地址`);
        }
        if (method !== 'POST' && !(query && method === 'GET')) throw new Error(query ? '查询示例仅支持 GET / POST' : '这里导入生成用的 POST 请求；查询接口在返回设置中填写');
        if (!url) throw new Error('未找到提交地址');
        const parsed = new URL(url);
        if (parsed.username || parsed.password || parsed.hash) throw new Error('地址不能包含账号、密码或片段');
        if (/\/models\/[^/]+:(?:generateContent|streamGenerateContent)$/.test(parsed.pathname) && parsed.searchParams.has('key')) {
            if (!result.key) { result.key = parsed.searchParams.get('key') || undefined; result.protocol.auth = 'header'; result.protocol.authHeader = 'x-goog-api-key'; }
            parsed.searchParams.delete('key');
        }
        result.url = parsed.origin; result.protocol.path = parsed.pathname + parsed.search; result.protocol.headers = headers;
        if (json && multipart) throw new Error('不能同时导入 JSON 和 multipart 请求体');
        result.protocol.format = multipart ? 'multipart' : 'json';
        if (json) body = JSON.parse(json);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求体须为 JSON 对象');
    if (result.key && /\$|^<|YOUR_|API_KEY|替换|你的/i.test(result.key)) result.key = undefined;
    return { ...result, body, hasUrl: !!result.url, method: method as 'GET' | 'POST' };
}

export function importCustomMediaExample(text: string, defaults?: CustomMediaProtocol): CustomMediaImport {
    const { body, hasUrl, method: _method, ...result } = parseCustomApiExample(text);
    if (!hasUrl && defaults) result.protocol = { ...defaults,
        ...(Array.isArray(body.contents) && !/:generateContent$/.test(defaults.path) ? { path: createGeminiImageProtocol().path } : {}) };
    if (hasUrl && new URL(result.url!).hostname === 'fal.run') {
        result.protocol.auth = 'key';
        result.protocol.resultPaths = ['images.*.url', 'image.url', 'video.url', 'audio.url'];
        result.protocol.base64Paths = [];
    }
    if (hasUrl && new URL(result.url!).hostname === 'queue.fal.run') {
        const app = result.protocol.path.split('?')[0].split('/').filter(Boolean).slice(0, 2).join('/');
        if (!app.includes('/')) throw new Error('Fal Queue 提交地址需包含实际 owner/app 路径');
        result.protocol.auth = 'key'; result.protocol.errorPath = 'error'; result.protocol.base64Paths = [];
        result.protocol.resultPaths = ['video.url', 'videos.*.url', 'images.*.url'];
        result.protocol.poll = { path: `/${app}/requests/{id}/status`, method: 'GET', taskIdPath: 'request_id', statusPath: 'status',
            successValues: ['COMPLETED'], failureValues: ['FAILED', 'ERROR', 'CANCELLED'], result: { path: `/${app}/requests/{id}`, method: 'GET' } };
    }
    const geminiEndpoint = result.protocol.path.match(/\/models\/([^/?]+):generateContent(?:\?|$)/);
    const gemini = !!geminiEndpoint || (Array.isArray(body.contents) && body.contents.some((content) => content && Array.isArray(content.parts)));
    if (gemini) {
        const native = createGeminiImageProtocol();
        result.protocol = { ...result.protocol, format: 'json', referenceMode: native.referenceMode, resultPaths: native.resultPaths, base64Paths: native.base64Paths,
            path: geminiEndpoint ? result.protocol.path.replace(/(\/models\/)[^/?]+(:generateContent)/, '$1{model}$2') : native.path };
        if (geminiEndpoint && !/[{}$<>]/.test(decodeURIComponent(geminiEndpoint[1]))) result.modelName = decodeURIComponent(geminiEndpoint[1]);
        const contents = body.contents as { role?: string; parts?: unknown[] }[];
        if (!Array.isArray(contents)) throw new Error('Gemini 示例须包含 contents 和 parts，请粘贴完整请求');
        const index = contents.map((content) => !!content && (!content.role || content.role === 'user')).lastIndexOf(true);
        if (index < 0 || !Array.isArray(contents[index].parts)) throw new Error('Gemini 示例中未找到用户输入 parts');
        let promptBound = false, imagesBound = false;
        const parts: unknown[] = contents[index].parts!.flatMap((part): unknown[] => {
            const object = part && typeof part === 'object' ? part as Record<string, unknown> : undefined;
            if (part === '$imageParts' || object?.inlineData || object?.inline_data || object?.fileData || object?.file_data) {
                if (imagesBound) return [];
                imagesBound = true; return ['$imageParts'];
            }
            if (typeof object?.text === 'string' && !promptBound) { promptBound = true; return [{ ...object, text: '$prompt' }]; }
            return [part];
        });
        if (!promptBound) parts.unshift({ text: '$prompt' });
        if (!imagesBound) parts.push('$imageParts');
        body.contents = contents.map((content, i) => i === index ? { ...content, parts } : content);
    }
    // Known names are suggestions shown in the editor. Unknown fields remain fixed, including nested JSON.
    const bind = (v: unknown, name = ''): unknown => {
        const key = name.toLowerCase();
        if (gemini && key === 'contents') return v;
        if (key === 'model' && typeof v === 'string') result.modelName = v;
        if (key === 'resolution' && typeof v === 'string') result.resolution = v;
        if (gemini && ['imagesize', 'image_size'].includes(key)) {
            if (typeof v === 'string' && !v.startsWith('$')) result.resolution = v;
            return '$resolution';
        }
        if (aliases[key] === '$duration' && ['string', 'number'].includes(typeof v)) result.duration = formatCustomMediaDuration(v as string | number);
        if (typeof v === 'string' && v.startsWith('$')) return v;
        if (aliases[key]) return aliases[key] === '$duration' ? typeof v === 'string' ? '$durationText' : '$duration' : aliases[key];
        if (Array.isArray(v)) {
            const roles = new Set<string>();
            return v.flatMap((x): unknown[] => {
                if (x && typeof x === 'object' && Object.hasOwn(CUSTOM_MEDIA_ROLE_VALUES, x.type) && typeof x.url === 'string') {
                    if (roles.has(x.type)) return [];
                    roles.add(x.type);
                    return [{ ...x, url: CUSTOM_MEDIA_ROLE_VALUES[x.type] }];
                }
                return [bind(x)];
            });
        }
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, bind(x, k)]));
        return v;
    };
    result.protocol.body = bind(body) as Record<string, unknown>;
    if (result.key && /\$|^<|YOUR_|API_KEY|替换|你的/i.test(result.key)) result.key = undefined;
    return result;
}

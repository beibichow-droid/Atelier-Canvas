import type { ApiConfig } from '../../config/api.types';
import { canvasTokenForField, importCustomMediaExample } from '../../config/customMediaImport';
import { createCustomMediaProtocol, formatCustomMediaDuration, validateCustomMediaProtocol, type CustomMediaProtocol } from '../../config/customMediaProtocol';

export type ModelMetadata = NonNullable<ApiConfig['discoveredMetadata']> & {
    protocol?: 'chat' | 'responses' | 'gemini' | 'anthropic';
    request?: CustomMediaProtocol;
    requestOrigin?: string;
    options?: Pick<ApiConfig, 'ratios' | 'resolutions' | 'durations' | 'qualities'>;
};
const object = (value: unknown): Record<string, any> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 256) : [];
const blocked = new Set(['__proto__', 'prototype', 'constructor', 'api_key', 'apikey', 'authorization', 'cookie']);

/** 仅消费目录内的公开说明，不探测生成接口，不跟随目录中的外部链接。 */
export function readModelMetadata(row: unknown): ModelMetadata | undefined {
    const data = object(row); if (!data) return undefined;
    const request = object(data.request);
    const schema = object(data.input_schema ?? data.inputSchema ?? data.request_schema ?? request?.schema ?? (object(data.parameters)?.properties ? data.parameters : undefined));
    const endpointList = strings(data.supported_endpoints ?? data.supported_endpoint_types);
    const endpoint = data.endpoint ?? request?.path;
    const endpoints = [...new Set([...(typeof endpoint === 'string' ? [endpoint] : []), ...endpointList])];
    const parameters = [...new Set([...strings(data.supported_parameters ?? data.parameters), ...Object.keys(object(schema?.properties) || {})])];
    const protocolName = String(data.protocol ?? data.api_format ?? '').toLowerCase();
    const protocols: Record<string, ModelMetadata['protocol']> = { openai: 'chat', chat: 'chat', chat_completions: 'chat', responses: 'responses', 'openai-responses': 'responses', gemini: 'gemini', anthropic: 'anthropic' };
    const endpointProtocols = endpoints.map((v) => /\/chat\/completions$/.test(v) || v === 'openai' ? 'chat' : /\/responses$/.test(v) || /^(responses|openai-response|openai-responses)$/.test(v) ? 'responses' : /\/messages$/.test(v) || v === 'anthropic' ? 'anthropic' : undefined).filter(Boolean);
    const metadata: ModelMetadata = { parameters, endpoints,
        ...(protocols[protocolName] || endpointProtocols.length === 1 ? { protocol: protocols[protocolName] || endpointProtocols[0] as ModelMetadata['protocol'] } : {}) };
    if (!parameters.length && !endpoints.length && !schema && !metadata.protocol && !data.request_example && !request?.body) return undefined;
    try {
        if (request?.method && String(request.method).toUpperCase() !== 'POST') throw Error('生成接口不是 POST，请手动确认请求格式');
        const format = request?.format ?? data.request_format;
        if (format && !['json', 'application/json', 'multipart', 'multipart/form-data'].includes(format)) throw Error('暂不支持此请求格式，请粘贴接口示例确认');
        const referenceMode = request?.reference_mode ?? data.reference_mode;
        if (referenceMode && !['url', 'dataUrl'].includes(referenceMode)) throw Error('暂不支持此参考图格式，请手动确认');
        if (schema && JSON.stringify(schema).length > 65536) throw Error('参数说明过大，请粘贴所需接口示例');
        const body: Record<string, unknown> = {};
        const valueOptions: Record<string, (string | number)[]> = {};
        const requiredFields: string[] = [];
        const options: NonNullable<ModelMetadata['options']> = {};
        const walk = (node: Record<string, any>, depth = 0, prefix = ''): Record<string, unknown> => {
            if (depth > 8 || node.$ref || node.oneOf || node.anyOf || node.allOf) throw Error('参数包含引用或组合 Schema，请用接口示例确认');
            const result: Record<string, unknown> = {};
            for (const [key, raw] of Object.entries(object(node.properties) || {})) {
                if (blocked.has(key.toLowerCase())) throw Error('参数说明含凭据或保留字段，请手动配置');
                const field = object(raw) || {}, path = prefix ? `${prefix}.${key}` : key;
                if (strings(node.required).includes(key)) requiredFields.push(path);
                if (field.$ref || field.oneOf || field.anyOf || field.allOf) throw Error('参数包含引用或组合 Schema，请用接口示例确认');
                const token = canvasTokenForField(key, field.type);
                const enums = Array.isArray(field.enum) ? field.enum.filter((v: unknown) => typeof v === 'string' || typeof v === 'number') : [];
                if (enums.length) valueOptions[path] = enums;
                if (token && enums.length) {
                    if (token === '$ratio') options.ratios = enums.map(String);
                    if (token === '$resolution') options.resolutions = enums.map(String);
                    if (token === '$quality') options.qualities = enums.map(String);
                    if (token === '$duration' || token === '$durationText') options.durations = enums.map(formatCustomMediaDuration);
                }
                if (token) result[key] = token;
                else if (field.properties) result[key] = walk(field, depth + 1, path);
                else if ('default' in field) result[key] = field.default;
                else if ('const' in field) result[key] = field.const;
                else if (strings(node.required).includes(key)) {
                    result[key] = '';
                    metadata.note = `${metadata.note || ''}请补充必填参数 ${path}。`;
                }
            }
            return result;
        };
        if (schema) { Object.assign(body, walk(schema)); metadata.schema = schema; }
        else parameters.forEach((name) => { const token = canvasTokenForField(name); if (token) body[name] = token; });
        const example = data.request_example ?? request?.body;
        const parsed = example ? importCustomMediaExample(typeof example === 'string' ? example : JSON.stringify(example)) : undefined;
        const path = typeof endpoint === 'string' ? endpoint : endpoints.find((v) => v.startsWith('/')) || (parsed?.url ? parsed.protocol.path : undefined);
        const protocol: CustomMediaProtocol = { ...(parsed?.protocol || createCustomMediaProtocol()),
            ...(path ? { path } : {}), ...(schema || parameters.length ? { body } : {}),
            ...(parsed ? { body: parsed.protocol.body } : {}),
            ...(['multipart', 'multipart/form-data'].includes(format) ? { format: 'multipart' } : {}),
            ...(referenceMode ? { referenceMode } : {}),
            ...(strings(data.result_paths).length ? { resultPaths: strings(data.result_paths) } : {}),
            ...(object(data.poll) ? { poll: data.poll } : {}),
            ...(Object.keys(valueOptions).length ? { valueOptions } : {}) };
        if (requiredFields.length) protocol.requiredFields = requiredFields;
        // 只有明确的同源相对端点或完整 cURL 示例才能建立发参映射。
        if (path || parsed || schema) {
            const error = validateCustomMediaProtocol(protocol); if (error) throw Error(error);
            metadata.request = { ...protocol, path: path || '' };
            if (parsed?.url) metadata.requestOrigin = parsed.url;
            if (!path) metadata.note = '目录未返回提交路径，请在请求地址与参数对应中补充';
        }
        if (Object.keys(options).length) metadata.options = options;
    } catch (error) { metadata.note = (error as Error).message; }
    return metadata;
}

import type { ApiConfig } from './api.types';
import type { CustomMediaProtocol } from './customMediaProtocol';
import catalog from './runwareModelCatalog.json';
import { KLING_45_RUNWARE_ID } from '../utils/kling45Fal';
import { RUNWARE_BASE_URL } from '../utils/runwareSoon';
import { isDeepSeekOfficialChatModel } from '../utils/deepseekOfficial';

type Schema = Record<string, any>;
export type RunwareModel = { doc: string; air: string; sourceId: string; label: string; type: ApiConfig['type']; request: Schema; constraints: Schema[]; compatibleOnly?: boolean; voices?: { id: string; name: string }[];
    /** 画布 modelName：同一 AIR 拆成多个入口时用来区分（请求里仍发 air） */
    modelName?: string };
// Opus 5.5 / Fable 5.2 and the newer GPT/Gemini/Qwen/Kimi chat models are compatible-only: reuse the shared capability metadata, never submit a native textInference task.
const claudeText = catalog.find(model => model.doc === 'anthropic-claude-opus-4-8')!.request;
const compatibleChat = (doc: string, air: string, sourceId: string, label: string): RunwareModel => ({
    doc, air, sourceId, type: 'Chat', label, constraints: [], compatibleOnly: true,
    request: { type: 'object', required: claudeText.required, additionalProperties: false, properties: {
        ...Object.fromEntries(['messages', 'tools', 'toolChoice', 'taskType', 'taskUUID', 'includeCost', 'includeUsage', 'deliveryMethod', 'inputs']
            .map(name => [name, (claudeText.properties as Schema)[name]])),
        model: { type: 'string', const: air },
        settings: { type: 'object', additionalProperties: false, properties: {
            systemPrompt: { type: 'string', minLength: 1 }, maxTokens: { type: 'integer', minimum: 1, maximum: 128000 },
            thinkingLevel: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max'], default: 'medium' },
        } },
    } },
});
export const RUNWARE_ADAPTIVE_CLAUDE_AIRS = new Set([
    'anthropic:claude@opus-5.5',
    'anthropic:claude@fable-5.2',
    'anthropic:claude@opus-5.6',
    'anthropic:claude@sonnet-5.6',
]);
export const RUNWARE_MODELS: RunwareModel[] = [...catalog as RunwareModel[],
    compatibleChat('anthropic-claude-opus-5-5', 'anthropic:claude@opus-5.5', 'claude-opus-5-5', 'Claude Opus 5.5'),
    compatibleChat('anthropic-claude-fable-5-2', 'anthropic:claude@fable-5.2', 'claude-fable-5-2', 'Claude Fable 5.2'),
    // 2026-12-23 OpenRouter / Runware 渠道同步：Claude 5.6 仅兼容接口，能力元数据取自画布里同名的 OpenRouter 型号。
    compatibleChat('anthropic-claude-opus-5-6', 'anthropic:claude@opus-5.6', 'openrouter:anthropic/claude-opus-5.6', 'Claude Opus 5.6'),
    compatibleChat('anthropic-claude-sonnet-5-6', 'anthropic:claude@sonnet-5.6', 'openrouter:anthropic/claude-sonnet-5.6', 'Claude Sonnet 5.6'),
    // 2026-11-18 Runware 文档：仅 OpenAI 兼容接口，能力元数据取自画布里同名的 OpenRouter 型号。
    compatibleChat('openai-gpt-6-2-sol', 'openai:gpt@6.2-sol', 'openrouter:openai/gpt-6.2-sol', 'GPT-6.2 Sol'),
    compatibleChat('openai-gpt-6-2-astra', 'openai:gpt@6.2-astra', 'openrouter:openai/gpt-6.2-astra', 'GPT-6.2 Astra'),
    compatibleChat('openai-gpt-6-1-terra', 'openai:gpt@6.1-terra', 'openrouter:openai/gpt-6.1-terra', 'GPT-6.1 Terra'),
    compatibleChat('google-gemini-4-hydrogen', 'google:gemini@4-hydrogen', 'openrouter:google/gemini-4-hydrogen', 'Gemini 4 Hydrogen'),
    compatibleChat('google-gemini-4-carbon', 'google:gemini@4-carbon', 'openrouter:google/gemini-4-carbon', 'Gemini 4 Carbon'),
    compatibleChat('google-gemini-4-argon', 'google:gemini@4-argon', 'openrouter:google/gemini-4-argon', 'Gemini 4 Argon'),
    compatibleChat('alibaba-qwen4-max', 'alibaba:qwen@4-max', 'openrouter:qwen/qwen4-max', 'Qwen4 Max'),
    compatibleChat('moonshotai-kimi-k3-1-pro', 'moonshotai:kimi@k3.1-pro', 'openrouter:moonshotai/kimi-k3.1-pro', 'Kimi K3.1 Pro'),
    // 2026-12-06 Runware 文档：以下型号同样只有兼容接口（无 schema.json），挂到画布里同名的已有型号。
    compatibleChat('anthropic-claude-sonnet-5-5', 'anthropic:claude@sonnet-5.5', 'claude-sonnet-5-5', 'Claude Sonnet 5.5'),
    compatibleChat('anthropic-claude-haiku-5-5', 'anthropic:claude@haiku-5.5', 'claude-haiku-5-5', 'Claude Haiku 5.5'),
    compatibleChat('anthropic-claude-opus-5', 'anthropic:claude@opus-5', 'claude-opus-5', 'Claude Opus 5'),
    compatibleChat('anthropic-claude-fable-5-1', 'anthropic:claude@fable-5.1', 'claude-fable-5-1', 'Claude Fable 5.1'),
    compatibleChat('openai-gpt-6-sol', 'openai:gpt@6-sol', 'gpt-6-sol', 'GPT-6 Sol'),
    compatibleChat('openai-gpt-6-luna', 'openai:gpt@6-luna', 'gpt-6-luna', 'GPT-6 Luna'),
    compatibleChat('openai-gpt-6-astra', 'openai:gpt@6-astra', 'gpt-6-astra', 'GPT-6 Astra'),
    compatibleChat('openai-gpt-6-1-sol', 'openai:gpt@6.1-sol', 'gpt-6.1-sol', 'GPT-6.1 Sol'),
    compatibleChat('openai-gpt-5-6-sol', 'openai:gpt@5.6-sol', 'gpt-5.6-sol', 'GPT-5.6 Sol'),
    compatibleChat('openai-gpt-5-6-luna', 'openai:gpt@5.6-luna', 'gpt-5.6-luna', 'GPT-5.6 Luna'),
    compatibleChat('openai-gpt-5-6-terra', 'openai:gpt@5.6-terra', 'gpt-5.6-terra', 'GPT-5.6 Terra'),
    compatibleChat('google-gemini-4-neon', 'google:gemini@4-neon', 'gemini-4-neon', 'Gemini 4 Neon'),
    compatibleChat('google-gemini-3-8-flash', 'google:gemini@3.8-flash', 'gemini-3.8-flash', 'Gemini 3.8 Flash'),
    compatibleChat('google-gemini-3-6-flash', 'google:gemini@3.6-flash', 'gemini-3.6-flash', 'Gemini 3.6 Flash'),
    compatibleChat('google-gemini-3-5-flash-lite', 'google:gemini@3.5-flash-lite', 'openrouter:google/gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'),
    compatibleChat('xai-grok-4-7', 'xai:grok@4.7', 'grok-4.7', 'Grok 4.7'),
    compatibleChat('deepseek-v4-pro', 'deepseek:v4@pro', 'deepseek-v4-pro', 'DeepSeek V4 Pro'),
    compatibleChat('deepseek-v4-flash', 'deepseek:v4@flash', 'deepseek-v4-flash-official', 'DeepSeek V4 Flash'),
    compatibleChat('zai-glm-5-3', 'zai:glm@5.3', 'glm-5.3', 'GLM-5.3'),
    compatibleChat('zai-glm-5-3-flash', 'zai:glm@5.3-flash', 'glm-5.3', 'GLM-5.3 Flash'),
    compatibleChat('zai-glm-5-2', 'zai:glm@5.2', 'openrouter:z-ai/glm-5.2', 'GLM-5.2'),
    compatibleChat('moonshotai-kimi-k3', 'moonshotai:kimi@k3', 'kimi-k3', 'Kimi K3')];
const models = new Map(RUNWARE_MODELS.flatMap(model => [[`runware:${model.doc}`, model], [model.modelName || model.air, model], [model.doc, model]]));
export const getRunwareModel = (id?: string | null): RunwareModel | undefined => models.get(id || '');
const configs = new Map<string, ApiConfig>();
export const getRunwareConfig = (id?: string | null): ApiConfig | undefined => configs.get(id || '');
export const schemaOptions = (schema: Schema = {}): any[] => schema.enum || (schema.const !== undefined ? [schema.const] : (schema.oneOf || []).flatMap((item: Schema) => item.const !== undefined ? [item.const] : []));

/** Validate the public schema's request keywords, including conditional media modes. */
export function runwareSchemaError(schema: Schema, value: any, path = 'request'): string | undefined {
    const fail = () => `${path} 不符合 Runware 模型参数要求`;
    if (schema.const !== undefined && value !== schema.const) return fail();
    if (schema.enum && !schema.enum.includes(value)) return fail();
    if (schema.type) {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type];
        if (!types.some((type: string) => type === 'integer' ? Number.isInteger(value) : type === 'array' ? Array.isArray(value) : type === 'object' ? value && typeof value === 'object' && !Array.isArray(value) : typeof value === type)) return fail();
    }
    if (typeof value === 'number' && (!Number.isFinite(value) || (schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum)
        || (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) || (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum)
        || (schema.multipleOf && Math.abs(value / schema.multipleOf - Math.round(value / schema.multipleOf)) > 1e-6))) return fail();
    if (typeof value === 'string' && ((schema.minLength && value.length < schema.minLength) || (schema.maxLength && value.length > schema.maxLength) || (schema.pattern && !new RegExp(schema.pattern).test(value)))) return fail();
    if (Array.isArray(value)) {
        if ((schema.minItems && value.length < schema.minItems) || (schema.maxItems !== undefined && value.length > schema.maxItems)) return fail();
        if (schema.items) for (const item of value) { const error = runwareSchemaError(schema.items, item, `${path}[]`); if (error) return error; }
        if (schema.contains) {
            const count = value.filter(item => !runwareSchemaError(schema.contains, item)).length;
            if (count < (schema.minContains ?? 1) || count > (schema.maxContains ?? Infinity)) return fail();
        }
    } else if (value && typeof value === 'object') {
        for (const key of schema.required || []) if (value[key] === undefined) return `${path}.${key} 为必填参数`;
        for (const [key, child] of Object.entries(value)) {
            if (schema.additionalProperties === false && !schema.properties?.[key]) return `${path}.${key} 不受此模型支持`;
            if (schema.properties?.[key]) { const error = runwareSchemaError(schema.properties[key], child, `${path}.${key}`); if (error) return error; }
            for (const required of schema.dependentRequired?.[key] || []) if (value[required] === undefined) return `${path}.${required} 为必填参数`;
            if (schema.dependentSchemas?.[key]) { const error = runwareSchemaError(schema.dependentSchemas[key], value, path); if (error) return error; }
        }
    }
    if (schema.allOf) for (const item of schema.allOf) { const error = runwareSchemaError(item, value, path); if (error) return error; }
    if (schema.anyOf && !schema.anyOf.some((item: Schema) => !runwareSchemaError(item, value))) return fail();
    if (schema.oneOf && schema.oneOf.filter((item: Schema) => !runwareSchemaError(item, value)).length !== 1) return fail();
    if (schema.not && !runwareSchemaError(schema.not, value)) return fail();
    if (schema.if) { const branch = !runwareSchemaError(schema.if, value) ? schema.then : schema.else; if (branch) return runwareSchemaError(branch, value, path); }
    return undefined;
}

export function runwareDimensionPairs(model: RunwareModel): number[][] {
    const pairs: number[][] = [];
    const walk = (value: any): void => {
        if (!value || typeof value !== 'object') return;
        const width = value.properties?.width?.const, height = value.properties?.height?.const;
        if (typeof width === 'number' && typeof height === 'number' && !pairs.some(pair => pair[0] === width && pair[1] === height)) pairs.push([width, height]);
        Object.values(value).forEach(walk);
    };
    walk(model.request);
    return pairs;
}

export function runwareMediaProtocol(model: RunwareModel): CustomMediaProtocol {
    const properties = model.request.properties, inputs = properties.inputs?.properties || {};
    const body: Record<string, unknown> = { model: '$model', positivePrompt: '$prompt' };
    const media: Record<string, unknown> = {};
    if (inputs.referenceImages) media.referenceImages = '$images';
    if (inputs.frameImages) media.frameImages = ['$firstImage', ...(inputs.frameImages.maxItems === 1 ? [] : ['$lastImage'])];
    if (inputs.image || inputs.seedImage) media[inputs.image ? 'image' : 'seedImage'] = '$firstImage';
    if (inputs.maskImage) media.maskImage = '$mask';
    if (inputs.referenceVideos || inputs.video) media[inputs.referenceVideos ? 'referenceVideos' : 'video'] = '$videos';
    if (inputs.referenceAudios || inputs.audio) media[inputs.referenceAudios ? 'referenceAudios' : 'audio'] = '$audios';
    if (Object.keys(media).length) body.inputs = media;
    if (properties.settings?.properties?.quality) body.settings = { quality: '$quality' };
    if (typeof properties.settings?.properties?.audio?.default === 'boolean') body.settings = { ...(body.settings as object), audio: properties.settings.properties.audio.default };
    for (const [provider, schema] of Object.entries<any>(properties.providerSettings?.properties || {})) {
        for (const field of ['audio', 'generateAudio', 'sound']) if (typeof schema.properties?.[field]?.default === 'boolean') {
            body.providerSettings = { ...(body.providerSettings as object), [provider]: { [field]: schema.properties[field].default } };
        }
    }
    return { version: 1, path: '/v1', format: 'json', auth: 'bearer', referenceMode: model.type === 'Image' ? 'dataUrl' : 'url', body,
        resultPaths: ['data.*.imageURL', 'data.*.imageDataURI', 'data.*.videoURL'], base64Paths: model.type === 'Image' ? ['data.*.imageBase64Data'] : [], errorPath: 'errors.0.message',
        poll: { path: '/v1', method: 'POST', body: { taskType: 'getResponse', taskUUID: '$taskId' }, taskIdPath: 'task_id', statusPath: 'status',
            successValues: ['success'], failureValues: ['error'], successOnResult: true } };
}

/** Static, verified intersection; a catalog entry cannot add a previously absent canvas model. */
export function createRunwareConfigs(existing: ApiConfig[]): ApiConfig[] {
    return RUNWARE_MODELS.flatMap(model => {
        const source = existing.find(config => config.id === model.sourceId && config.type === model.type);
        if (!source) return [];
        if (model.type === 'Speech' || model.type === 'Music') {
            // 音频节点不走媒体协议：只需 id / 地址 / 类型，生成走 runwareAudio。
            const config: ApiConfig = { id: `runware:${model.doc}`, provider: `${model.label} · Runware`, modelName: model.modelName || model.air, type: model.type,
                key: '', url: RUNWARE_BASE_URL, followGlobalBaseUrl: false };
            configs.set(config.id, config);
            return [config];
        }
        const props = model.request.properties, pairs = runwareDimensionPairs(model);
        const ratioBounds = model.constraints.find(item => item.operation === 'ratio');
        const ratios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '9:21', '2:1', '1:2', '4:5', '5:4', '4:1', '1:4', '8:1', '1:8']
            .filter(ratio => { const [w, h] = ratio.split(':').map(Number); return w / h >= (ratioBounds?.minimum ?? 0) && w / h <= (ratioBounds?.maximum ?? Infinity)
                && (!pairs.length || pairs.some(pair => Math.abs(Math.log(pair[0] / pair[1] / (w / h))) < 0.08)); });
        const duration = props.duration || {};
        const durationRange = duration.oneOf?.find((item: Schema) => item.minimum !== undefined) || duration;
        const durations = schemaOptions(duration).filter(value => typeof value === 'number');
        if (!durations.length && durationRange.minimum !== undefined) for (let value = Math.max(1, durationRange.minimum); value <= Math.min(45, durationRange.maximum); value++) durations.push(value);
        if (!durations.length) {
            const collect = (value: any): void => {
                if (!value || typeof value !== 'object') return;
                if (value.properties?.duration) durations.push(...schemaOptions(value.properties.duration).filter(item => typeof item === 'number'));
                Object.values(value).forEach(collect);
            };
            collect(model.request);
        }
        const resolutions = schemaOptions(props.resolution).map(String);
        if (!resolutions.length && model.type !== 'Chat') {
            if (model.type === 'Video') {
                for (const size of [360, 480, 720, 768, 1080, 2160]) if (pairs.some(pair => Math.abs(Math.min(...pair) - size) < size * 0.12)) resolutions.push(size === 2160 ? '4K' : `${size}p`);
            } else resolutions.push('1K', '2K');
        }
        const config: ApiConfig = { id: `runware:${model.doc}`, provider: `${model.label} · Runware`, modelName: model.modelName || model.air, type: model.type,
            key: '', url: RUNWARE_BASE_URL, followGlobalBaseUrl: false,
            ...(model.type === 'Chat' ? { chatProtocol: 'chat', chatCapabilities: { ...(isDeepSeekOfficialChatModel(source.id) ? undefined : source.chatCapabilities), tools: !!props.tools, images: !!props.inputs?.properties?.images, videos: !!props.inputs?.properties?.videos } }
                // 必须带源视频的型号（如 HappyWan Prime 延长）：画幅跟随源视频，只给「自适应」
                : { customProtocol: runwareMediaProtocol(model), ratios: `runware:${model.doc}` === KLING_45_RUNWARE_ID ? source.ratios : props.inputs?.required?.includes('video') ? ['Auto'] : model.type === 'Video' && ratios.includes('16:9') ? ['16:9', ...ratios.filter(ratio => ratio !== '16:9')] : ratios,
                    resolutions, qualities: schemaOptions(props.settings?.properties?.quality).map(String), durations: [...new Set(durations)].sort((a, b) => a - b).map(value => `${value}s`) }) };
        configs.set(config.id, config);
        return [config];
    });
}

import type { ApiConfig } from '../../config/api.types';
import { importCustomMediaExample, parseCustomApiExample } from '../../config/customMediaImport';
import { createCustomMediaProtocol, createGeminiImageProtocol, customMediaUrl } from '../../config/customMediaProtocol';
import { resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatResponsesUrl } from '../../utils/deepseekOfficial';

export type ModelProtocolMatch = { title: string; reason: string; endpoint: string; fields: string[]; patch: Partial<ApiConfig> };

/** Only an explicit endpoint, a known official host, or the user's example establishes a protocol. */
export function matchModelProtocol(config: ApiConfig, example = ''): ModelProtocolMatch | null {
    const parsed = example.trim() ? parseCustomApiExample(example) : undefined;
    const input = parsed?.url ? `${parsed.url}${parsed.protocol.path}` : config.url.trim();
    if (!input) return null;
    const url = new URL(input);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error('请填写不含账号、密码和片段的 HTTP/HTTPS 地址');
    if ([...url.searchParams.keys()].some(key => /^(key|token|api_key|apikey|access_token|signature)$/i.test(key))) throw new Error('请将密钥填入 API Key，不要放在接口地址中');
    const body = parsed?.body;
    const geminiModel = url.pathname.match(/\/models\/([^/]+):(?:generateContent|streamGenerateContent)$/);
    const officialGemini = url.hostname === 'generativelanguage.googleapis.com';
    const officialOpenAI = url.hostname === 'api.openai.com';
    const path = url.pathname.replace(/\/+$/, '');
    const reason = parsed ? '按粘贴示例的地址和字段识别' : '按当前接口地址识别';
    const patch: Partial<ApiConfig> = { autoMatchTemplate: false, followGlobalBaseUrl: false };
    if (typeof body?.model === 'string' && body.model.trim()) patch.modelName = body.model.trim();
    else if (geminiModel && (parsed || !config.modelName) && !/[{}$<>]/.test(decodeURIComponent(geminiModel[1]))) patch.modelName = decodeURIComponent(geminiModel[1]);
    if (parsed?.key) Object.assign(patch, { key: parsed.key, savedApiKeyId: undefined });

    if (config.type === 'Chat') {
        const nativeDefault = !parsed?.hasUrl && !officialOpenAI ? config.nativeChat?.protocol : undefined;
        const explicitChat = path.endsWith('/chat/completions');
        const explicitResponses = path.endsWith('/responses');
        const protocol = url.hostname.endsWith('.openai.azure.com') || /\/openai\/(?:v1|deployments\/[^/]+)\/chat\/completions$/.test(path) ? 'azure'
            : explicitChat ? 'chat' : explicitResponses ? 'responses'
            : geminiModel || officialGemini ? 'gemini'
            : path.endsWith('/messages') || url.hostname === 'api.anthropic.com' ? 'anthropic'
            : officialOpenAI ? config.chatProtocol || 'chat'
            : Array.isArray(body?.contents) ? 'gemini'
            : body && 'input' in body && !('messages' in body) ? 'responses'
            : parsed?.protocol.authHeader?.toLowerCase() === 'x-api-key' ? 'anthropic'
            : nativeDefault === 'azure' ? 'azure'
            : Array.isArray(body?.messages) ? nativeDefault === 'anthropic' ? 'anthropic' : 'chat'
            : nativeDefault || config.chatProtocol || 'chat';
        const azure = protocol === 'azure', gemini = protocol === 'gemini', anthropic = protocol === 'anthropic', responses = protocol === 'responses';
        if ((url.hostname === 'fal.run' || url.hostname === 'queue.fal.run') && !explicitChat && !explicitResponses) return null;
        if (parsed && !azure && !gemini && !anthropic && !explicitChat && !explicitResponses && !Array.isArray(body?.messages) && !body?.input) throw new Error('示例未包含可识别的对话路径或 messages、contents、input 字段');
        const apiVersion = url.searchParams.get('api-version') || config.nativeChat?.apiVersion || 'v1';
        if (azure) url.searchParams.delete('api-version');
        if (gemini) url.searchParams.delete('alt');
        if (url.search) throw new Error('对话地址中的查询参数尚未映射，请使用不带查询参数的接口地址');
        let title: string, fields: string[], endpoint: string;
        patch.url = url.href.replace(/\/+$/, '');
        Object.assign(patch, { templateId: 'gemini-3.1-pro', customProtocol: undefined, chatProtocol: responses ? 'responses' : 'chat', nativeChat: undefined });
        patch.channelGroups = typeof body?.group === 'string' ? [body.group] : undefined;
        const extraHeaders = Object.keys(parsed?.protocol.headers || {}).filter(name => !['anthropic-version', 'anthropic-dangerous-direct-browser-access'].includes(name.toLowerCase()));
        if (extraHeaders.length) throw new Error(`请先在服务商的附加请求头中配置 ${extraHeaders.join('、')}，再导入对话请求体 JSON`);
        if (azure) {
            title = 'Azure OpenAI'; fields = ['model（部署名）', 'messages', 'max_tokens', 'stream'];
            const deployment = path.match(/\/openai\/deployments\/([^/]+)\/chat\/completions$/);
            if (!config.modelName && deployment) patch.modelName = decodeURIComponent(deployment[1]);
            patch.url = `${url.origin}${path.replace(/\/openai(?:\/.*)?$/, '')}`;
            patch.nativeChat = { protocol: 'azure', apiVersion };
            endpoint = apiVersion === 'v1' ? `${patch.url}/openai/v1/chat/completions` : `${patch.url}/openai/deployments/${encodeURIComponent(patch.modelName || config.modelName)}/chat/completions?api-version=${apiVersion}`;
        } else if (gemini) {
            title = 'Gemini 原生对话'; fields = ['contents', 'systemInstruction', 'generationConfig', 'tools'];
            patch.nativeChat = { protocol: 'gemini' };
            const prefix = geminiModel ? `${url.origin}${path.slice(0, path.lastIndexOf('/models/') + 8)}` : `${patch.url.replace(/\/v1(?:beta)?$/, '')}/v1beta/models/`;
            endpoint = `${prefix}${encodeURIComponent(patch.modelName || config.modelName || '{model}')}:generateContent`;
        } else if (anthropic) {
            title = 'Anthropic Messages'; fields = ['model', 'messages', 'system', 'max_tokens', 'tools'];
            patch.nativeChat = { protocol: 'anthropic' };
            endpoint = path.endsWith('/messages') ? patch.url : `${patch.url.replace(/\/v1$/, '')}/v1/messages`;
        } else {
            title = responses ? 'Responses 兼容对话' : 'Chat Completions 兼容对话';
            fields = responses ? ['model', 'input', 'instructions', 'tools', 'stream'] : ['model', 'messages', 'tools', 'stream'];
            endpoint = responses ? resolveOpenAiCompatResponsesUrl(patch.url) : resolveOpenAiCompatChatCompletionsUrl(patch.url);
        }
        return { title, fields, endpoint, reason: !parsed && !officialOpenAI && !officialGemini && !azure && !anthropic && !explicitChat && !explicitResponses ? '沿用当前兼容协议，第三方站点请与文档核对' : reason, patch };
    }

    if (config.type !== 'Image' && config.type !== 'Video') return null;
    if (!parsed && url.search) throw new Error('基础地址不能包含查询参数，请粘贴完整 cURL 识别请求参数');
    const imported = parsed ? importCustomMediaExample(example, config.customProtocol) : undefined;
    let protocol = imported?.protocol || (config.customProtocol?.poll ? config.customProtocol : undefined);
    let title = url.hostname === 'queue.fal.run' ? 'Fal 异步接口' : parsed?.url && url.hostname === 'fal.run' ? 'Fal 同步接口' : protocol?.poll ? config.type === 'Image' ? '图片异步接口映射' : '视频异步接口映射' : '接口示例字段映射';
    if (!protocol && config.type === 'Image' && (officialGemini || geminiModel)) {
        title = 'Gemini 原生生图'; protocol = createGeminiImageProtocol();
        if (geminiModel) protocol.path = path.replace(/(\/models\/)[^/]+:(?:generateContent|streamGenerateContent)$/, '$1{model}:generateContent');
        else if (/\/v1(?:beta)?$/.test(path)) protocol.path = '/models/{model}:generateContent';
        if (officialGemini) { protocol.auth = 'header'; protocol.authHeader = 'x-goog-api-key'; }
    } else if (!protocol && config.type === 'Image' && (officialOpenAI || /\/images?\/(generations|edits)$/.test(path))) {
        title = 'Images 兼容接口'; protocol = createCustomMediaProtocol();
        const editing = path.endsWith('/edits');
        protocol.path = /\/images?\/(generations|edits)$/.test(path) ? path : /\/v1$/.test(path) ? '/images/generations' : '/v1/images/generations';
        protocol.body = { model: '$model', prompt: '$prompt', size: '$size', n: '$count', ...(editing ? { image: '$images', mask: '$mask' } : {}) };
        if (officialOpenAI && !/^gpt-image-2(?:[.-]|$)/.test(config.modelName)) protocol.body.size = 'auto';
        if (/^gpt-image-2(?:[.-]|$)/.test(config.modelName)) patch.canvasUiTemplateId = config.modelName;
        if (editing) protocol.format = 'multipart';
    }
    if (!protocol) return null;
    if (imported?.resolution) patch.resolutions = [imported.resolution];
    if (imported?.duration) patch.durations = [imported.duration];
    if (imported?.modelName) patch.modelName = imported.modelName;
    if (!parsed && (geminiModel || /\/images?\/(generations|edits)$/.test(path))) patch.url = url.origin;
    else patch.url = imported?.url || config.url.trim().replace(/\/+$/, '');
    if (config.type === 'Video') protocol = { ...protocol, base64Paths: [] };
    Object.assign(patch, { templateId: undefined, customProtocol: protocol });
    return { title, reason, endpoint: customMediaUrl(patch.url!, protocol.path, undefined, patch.modelName || config.modelName), fields: Object.keys(protocol.body), patch };
}

export function applyModelProtocolMatch(config: ApiConfig, match: ModelProtocolMatch, providerUrl?: string): ApiConfig {
    const next = { ...config, ...match.patch };
    if (providerUrl && (next.url.replace(/\/+$/, '') !== providerUrl.trim().replace(/\/+$/, '') || match.patch.key !== undefined)) next.inheritProviderConnection = false;
    return next;
}

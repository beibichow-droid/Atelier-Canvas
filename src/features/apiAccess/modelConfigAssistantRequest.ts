import { apifoxMarkdownUrl } from './docSource';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { getSavedApiKeyById, isDeletedApiKeyId, SAVED_API_KEYS_STORAGE_KEY, notifySavedApiKeysChanged, type SavedApiKeyItem } from '../../utils/savedApiKeys';
import { scheduleApiSettingsDiskSync } from '../../utils/apiSettingsDiskCache';
import { readPublicWebPage } from '../../utils/studioHarnessWeb';
import { needsDocResearch, researchModelDocs } from './modelDocResearch';
import { ASSISTANT_DEFAULT_MODEL, ASSISTANT_DOCUMENT_LIMIT, modelAssistantMessages, parseModelAssistantProposal, redactAssistantJson, redactAssistantSecrets } from './modelConfigAssistant';

const SETTINGS_KEY = 'qiaodoumayi_model_config_assistant_v1';
export type ModelAssistantSettings = { modelId: string; savedApiKeyId?: string };

export function readModelAssistantSettings(): ModelAssistantSettings {
    try {
        const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        return { modelId: typeof value.modelId === 'string' && value.modelId || ASSISTANT_DEFAULT_MODEL,
            savedApiKeyId: typeof value.savedApiKeyId === 'string' && value.savedApiKeyId || undefined };
    } catch { return { modelId: ASSISTANT_DEFAULT_MODEL }; }
}

export function saveModelAssistantSettings(settings: ModelAssistantSettings, newKey = ''): ModelAssistantSettings {
    const next = { ...settings };
    const key = newKey.trim();
    if (/[\r\n\0]/.test(key)) throw new Error('API Key 不能包含换行或空字符');
    if (key) {
        const saved: SavedApiKeyItem[] = JSON.parse(localStorage.getItem(SAVED_API_KEYS_STORAGE_KEY) || '[]');
        if (!Array.isArray(saved)) throw new Error('常用 Key 配置无法读取，请先恢复配置备份');
        const existing = saved.find(item => item.key === key && !isDeletedApiKeyId(item.id));
        next.savedApiKeyId = existing?.id || `saved-key-${crypto.randomUUID()}`;
        if (!existing) {
            localStorage.setItem(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([...saved, { id: next.savedApiKeyId, key, label: '接口配置助手', color: '#e5e7eb' }]));
            notifySavedApiKeysChanged();
        }
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    scheduleApiSettingsDiskSync();
    return next;
}

/** 解析助手模型的地址和 Key；不发送请求。 */
export function resolveModelAssistantConnection(settings: ModelAssistantSettings) {
    const model = apiConfigManager.getConfigById(settings.modelId);
    if (!model || model.type !== 'Chat' || model.enabled === false) return null;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(model.id);
    const apiKey = settings.savedApiKeyId
        ? getSavedApiKeyById(settings.savedApiKeyId)?.key || ''
        : resolveNodeApiKey(model.key, apiConfigManager.getGlobalApiKey(), model.savedApiKeyId,
            { modelId: model.id, modelName: model.modelName, baseUrl, modelSavedApiKeyId: model.savedApiKeyId, platformGroup: '__model_key__' });
    return { model, baseUrl, apiKey };
}

export function modelAssistantReady(settings: ModelAssistantSettings): boolean {
    const connection = resolveModelAssistantConnection(settings);
    return !!connection?.baseUrl && (!!connection.apiKey || !!connection.model.localNoAuth);
}

export async function readModelAssistantSource(text: string, file: File | null, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    let content = text.trim();
    if (file) {
        if (file.size > 20 * 1024 * 1024) throw new Error('文档超过 20 MB，请上传较小的接口文档');
        const extension = file.name.split('.').pop()?.toLowerCase();
        if (['pdf', 'docx'].includes(extension || '')) {
            const { extractLocalSkillDocumentText } = await import('../../utils/localSkillDocumentRead');
            signal.throwIfAborted();
            content = await extractLocalSkillDocumentText(file.name, await file.arrayBuffer());
            if (/抽取.*已截断|抽取内容已截断/.test(content)) throw new Error('文档正文未完整读取，请仅上传当前模型所需的章节');
        } else if (['txt', 'md', 'markdown', 'json', 'yaml', 'yml'].includes(extension || '')) content = await file.text();
        else throw new Error('支持 TXT、Markdown、JSON、YAML、PDF 和 DOCX 文档');
    } else if (/^https?:\/\/\S+$/i.test(content)) {
        const url = new URL(content);
        if ([...url.searchParams.keys()].some(key => /^(key|token|api_key|apikey|access_token|signature)$/i.test(key))) throw new Error('请提供不含密钥的公开文档网址，或直接粘贴正文');
        const page = await readPublicWebPage(apifoxMarkdownUrl(url), ASSISTANT_DOCUMENT_LIMIT, signal);
        if (page.truncated) throw new Error('网页正文过长，尚未读取完整内容，请粘贴所需接口章节');
        content = `${page.title}\n来源：${page.url}\n${page.text}`;
        if (!page.text.trim()) throw new Error('网页没有可读取的正文，请粘贴文档内容');
    }
    signal.throwIfAborted();
    if (!content) throw new Error('请先粘贴接口文档、网址或上传文档');
    if (content.length > ASSISTANT_DOCUMENT_LIMIT) throw new Error('文档内容过长，请缩小到一个模型的请求、响应和查询说明');
    return content;
}

export async function generateModelAssistantProposal(input: {
    settings: ModelAssistantSettings; text: string; file: File | null; current: ApiConfig; secrets?: string[];
    signal: AbortSignal; onStatus: (text: string) => void;
    /** 只给了网址或模型名时，允许 Agent 用 DeepSeek 搜索自行查文档。 */
    research?: { name?: string; url?: string; modelName?: string };
}) {
    const { settings, signal } = input;
    const connection = resolveModelAssistantConnection(settings);
    if (!connection) throw new Error('助手模型不可用，请在 LLM 设置中选择已启用的对话模型');
    const { model, baseUrl, apiKey } = connection;
    if (!baseUrl || !apiKey && !model.localNoAuth) throw new Error('请先展开 LLM 设置，为助手选择或填写 API Key');
    const secrets = [...(input.secrets || []), input.current.key, apiConfigManager.getGlobalApiKey(), apiKey];
    try {
        let document: string;
        if (input.research && needsDocResearch(input.text, input.file)) {
            document = await researchModelDocs({ connection: { baseUrl, apiKey, modelName: model.modelName }, request: input.text.trim(),
                known: input.research, secrets, signal, onStatus: input.onStatus });
        } else {
            input.onStatus('正在读取接口文档…');
            document = await readModelAssistantSource(input.text, input.file, signal);
        }
        signal.throwIfAborted();
        input.onStatus('正在生成配置草稿…');
        const protocol = model.chatProtocol || 'chat';
        const response = await postAgentChatRequest({ format: 'openai', apiProtocol: protocol, baseUrl, apiKey,
            modelId: model.id, modelName: model.modelName, messages: modelAssistantMessages(document, input.current, secrets),
            stream: true, maxTokens: 8000, temperature: .1, reasoningEffort: 'none', jsonOutput: true, signal });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(response.status === 401 || response.status === 403 ? '助手认证失败，请核对 LLM 设置中的 Key 和模型权限'
                : response.status === 429 ? '助手服务限流或额度不足，请稍后重试并检查账户额度' : `助手请求失败（HTTP ${response.status}）`);
        }
        let truncated = false;
        const text = await readAgentChatStream({ response, format: protocol === 'responses' && !model.nativeChat ? 'openai-responses' : 'openai',
            onDelta: () => {}, onTruncated: value => { truncated ||= value; } });
        signal.throwIfAborted();
        if (truncated) throw new Error('助手输出被截断，未修改表单，请缩小文档范围后重试');
        return parseModelAssistantProposal(redactAssistantJson(text, secrets), input.current);
    } catch (error) {
        if (signal.aborted) throw new DOMException('已停止配置生成', 'AbortError');
        throw new Error(redactAssistantSecrets(error instanceof Error ? error.message : '配置生成失败，请重试', secrets));
    }
}

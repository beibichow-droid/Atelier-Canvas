import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config/api.manager';
import { resolveCustomChatProtocol } from '../../config/customModelTemplates';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { buildApiRequestFailureMessage } from '../../utils/apiGenerationErrorMessage';
import { isCodexChatModel } from '../../utils/codexChat';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { loadChatApiProtocol } from '../../utils/webSearchChat';
import { loadChatReasoningEffort, resolveReasoningEffortForModel } from '../../utils/reasoningEffort';

export type DirectorChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type DirectorChatStreamOptions = {
    platformGroup?: string;
    maxTokens?: number;
    temperature?: number;
    onContent?: (content: string) => void;
    /** 思考内容；部分渠道只通知“正在思考”，此时 reasoning 为空 */
    onReasoning?: (reasoning?: string) => void;
};

/** 导演台 / 预演片场共用的 LLM 发送：按所选模型解析渠道、Key 与协议，流式读取完整回复。 */
export async function streamDirectorChat(
    config: ApiConfig,
    messages: DirectorChatMessage[],
    globalApiKey: string,
    signal: AbortSignal,
    options: DirectorChatStreamOptions = {},
): Promise<{ content: string; truncated: boolean }> {
    signal.throwIfAborted();
    // Codex 的档位来自它自己的模型目录，不在通用支持表里；直接用用户在菜单里选的档位。
    const reasoningEffort = isCodexChatModel(config.id) ? loadChatReasoningEffort() : resolveReasoningEffortForModel(config.id, loadChatReasoningEffort(), config.modelName);
    if (isCodexChatModel(config.id)) {
        const { completeCodexAgentTurn } = await import('../../services/codexAgentCompletion');
        let reasoning = '';
        const result = await completeCodexAgentTurn({ modelName: config.id, messages, tools: [], toolChoice: 'none', webSearchEnabled: false, signal, reasoningEffort,
            onStreamDelta: delta => {
                if (delta.reasoning) {
                    reasoning = (delta.reasoningMode === 'delta' ? reasoning + delta.reasoning : delta.reasoning).slice(-16000);
                    options.onReasoning?.(reasoning);
                }
                if (delta.content) options.onContent?.(delta.content);
            } });
        signal.throwIfAborted();
        return { content: result.message.content, truncated: false };
    }
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id) || config.url;
    const apiKey = resolveNodeApiKey(config.key, globalApiKey, config.savedApiKeyId, {
        platformGroup: options.platformGroup,
        modelName: config.modelName,
        modelId: config.id,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先在 API 设置中为所选模型配置 Key');
    const apiProtocol = config.nativeChat ? 'chat' : resolveCustomChatProtocol(config, loadChatApiProtocol());
    const format = !config.nativeChat && /generativelanguage\.googleapis\.com/i.test(baseUrl) ? 'gemini-official' : 'openai';
    const response = await postAgentChatRequest({
        format, apiProtocol, baseUrl, apiKey, modelId: config.id, modelName: config.modelName || config.id,
        messages, signal, stream: true, maxTokens: options.maxTokens ?? 16000, temperature: options.temperature ?? 0.35, reasoningEffort,
    });
    if (!response.ok) throw new Error(buildApiRequestFailureMessage(response.status));
    let truncated = false;
    const content = await readAgentChatStream({
        response, format: format === 'openai' && apiProtocol === 'responses' ? 'openai-responses' : format,
        onDelta: content => options.onContent?.(content), onTruncated: value => { truncated = value; },
        onReasoning: () => options.onReasoning?.(),
        onReasoningText: reasoning => options.onReasoning?.(reasoning.slice(-16000)),
    });
    signal.throwIfAborted();
    return { content, truncated };
}

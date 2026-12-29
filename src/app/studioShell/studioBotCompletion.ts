import { apiConfigManager } from '../../config/api.manager';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { isGeminiChatModel, loadChatGeminiApiFormat } from '../../utils/geminiChatApi';
import { isCodexChatModel } from '../../utils/codexChat';
import { allowsLocalNoAuth } from '../../utils/localApiAuth';
import { isAntigravityModel } from '../../config/antigravityModels';
import { completeAntigravityHarnessTurn } from '../../services/antigravityChat';
import { completeCodexAgentTurn } from '../../services/codexAgentCompletion';
import type { ApiConfig } from '../../config/api.types';
import type { ReasoningEffort } from '../../utils/reasoningEffort';
import { getStudioHomeChat, listStudioHomeChatModels, resolveStudioHomeApiKey } from './studioHomeChat';
import type { BotProfile } from './studioBots';

export async function requestBotText(bot: BotProfile, system: string, text: string, signal?: AbortSignal, structured = false) {
    const modelId = bot.modelId || getStudioHomeChat().modelId, model = listStudioHomeChatModels(modelId).find(item => item.id === modelId);
    if (!model) throw new Error('请先为此 Bot 配置对话模型');
    return requestStudioModelText(model, system, text, {
        platformGroup: bot.platformGroup, effort: bot.effort || getStudioHomeChat().effort, signal, structured,
    });
}

export async function requestStudioModelText(model: ApiConfig, system: string, text: string, { effort, platformGroup, signal, structured, maxTokens = 8192, onDelta = () => {} }: {
    effort?: ReasoningEffort;
    platformGroup?: string;
    signal?: AbortSignal;
    structured?: boolean;
    maxTokens?: number;
    onDelta?: (delta: string) => void;
}) {
    const modelId = model.id;
    const messages = [{ role: 'system' as const, content: system }, { role: 'user' as const, content: text }];
    if (isAntigravityModel(modelId)) return (await completeAntigravityHarnessTurn({ modelName: modelId, messages, tools: [], signal })).message.content;
    if (isCodexChatModel(modelId)) return (await completeCodexAgentTurn({ modelName: modelId, messages, tools: [], reasoningEffort: effort, signal })).message.content;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(modelId) || model.url || apiConfigManager.getGlobalBaseUrl();
    const apiKey = resolveStudioHomeApiKey(model, true, platformGroup);
    if (!apiKey && !allowsLocalNoAuth(model, baseUrl)) throw new Error('请先在模型接口配置里填写 API Key');
    const gemini = !model.nativeChat && isGeminiChatModel(model.id, model.modelName) && loadChatGeminiApiFormat() === 'gemini-official';
    const response = await postAgentChatRequest({ format: gemini ? 'gemini-official' : 'openai', apiProtocol: model.chatProtocol, modelId, modelName: model.modelName || modelId, baseUrl, apiKey, messages, reasoningEffort: effort, maxTokens, temperature: 0.2, signal, jsonOutput: structured });
    if (!response.ok) throw new Error(`模型请求失败 HTTP ${response.status}`);
    return readAgentChatStream({ response, format: gemini ? 'gemini-official' : model.chatProtocol === 'responses' && !model.nativeChat ? 'openai-responses' : 'openai', onDelta });
}

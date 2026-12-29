import type { ApiConfig } from '../../config/api.types';
import { applyModelAssistantProposal, type ModelAssistantProposal } from './modelConfigAssistant';
import { DEFAULT_API_CONFIGS, getDurationsForModel, getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { customMediaTokenOptions } from '../../config/customMediaProtocol';
import { suggestCanvasUiTemplate } from '../../config/customModelTemplates';
import { applyProvider, createProvider, createProviderModel, normalizeProvider, validateProvider, type AccessProvider, type ProviderKind } from './providerConfig';

export type AgentSetupInput = { name: string; url: string; modelName: string; key: string };
export type AgentSetupDraft = { provider: AccessProvider; model: ApiConfig };

/** 助手分析前的空白草稿：类别由文档决定，入口先按通用 HTTP 绘画建模。 */
export function agentSetupDraft(input: AgentSetupInput): AgentSetupDraft {
    const provider: AccessProvider = { ...createProvider(), name: input.name.trim(), kind: 'custom', url: input.url.trim(), key: input.key.trim() };
    const model = { ...createProviderModel(provider, 'Image', input.modelName.trim(), 'http'), provider: input.modelName.trim() };
    return { provider, model };
}

function providerKindOf(model: ApiConfig): ProviderKind {
    if (model.type !== 'Chat') return 'custom';
    const native = model.nativeChat?.protocol;
    if (native === 'gemini' || native === 'anthropic') return native;
    if (native === 'azure') return 'azure-openai';
    return model.chatProtocol === 'responses' ? 'responses' : 'openai';
}

const DEFAULT_IMAGE_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9', '3:2', '2:3'];

/** 文档没写画布选项时按画布默认补齐；只补请求体里确实映射了的字段。
 * 取值顺序：助手给出的列表 → 请求体字段的枚举（valueOptions）→ 画布默认。 */
export function withCanvasOptions(model: ApiConfig): ApiConfig {
    if (model.type === 'Chat' || !model.customProtocol) return model;
    const protocol = model.customProtocol;
    const body = JSON.stringify(protocol.body ?? {});
    const mapped = (token: string) => body.includes(`"${token}"`);
    const enumOf = (token: string) => customMediaTokenOptions(protocol, token);
    const next = { ...model };
    // 名称能对上内置模型时复用它的画布控件（分辨率面板、透明背景、输出格式等）；协议仍以本配置为准。
    if (!next.canvasUiTemplateId) {
        const templates = DEFAULT_API_CONFIGS.filter(config => config.type === model.type && !config.isCustom);
        next.canvasUiTemplateId = suggestCanvasUiTemplate(model.modelName, model.type, templates) || '';
    }
    const template = next.canvasUiTemplateId;
    const fromTemplate = (values: string[]) => template && values.length ? values : undefined;
    if (!next.ratios?.length) next.ratios = enumOf('$ratio').length ? enumOf('$ratio')
        : fromTemplate(getRatiosForModel(template)) || (model.type === 'Video' ? ['16:9', '9:16'] : DEFAULT_IMAGE_RATIOS);
    if (!next.resolutions?.length && mapped('$resolution')) next.resolutions = enumOf('$resolution').length ? enumOf('$resolution')
        : fromTemplate(getResolutionsForModel(template)) || (model.type === 'Video' ? ['720P', '1080P'] : ['1K', '2K', '4K']);
    if (model.type === 'Video' && !next.durations?.length && (mapped('$duration') || mapped('$durationText'))) {
        const documented = [...new Set([...enumOf('$duration'), ...enumOf('$durationText')])];
        next.durations = documented.length ? documented : fromTemplate(getDurationsForModel(template)) || ['1', '2', '3', '4', '5'];
    }
    if (!next.qualities?.length && mapped('$quality') && enumOf('$quality').length) next.qualities = enumOf('$quality');
    return next;
}

/** 按核对后的草稿生成服务商与模型；校验与手动配置共用同一套规则。 */
export function completeAgentSetup(draft: AgentSetupDraft, proposal: ModelAssistantProposal): AgentSetupDraft {
    const applied = applyModelAssistantProposal(draft.model, proposal);
    const kind = providerKindOf(applied);
    const provider = normalizeProvider({ ...draft.provider, kind, name: draft.provider.name.trim() || applied.provider, url: applied.url,
        modelsPath: kind === 'gemini' ? '/v1beta/models' : kind === 'azure-openai' ? '/openai/v1/models' : /\/v1$/.test(applied.url) ? '/models' : '/v1/models' });
    const problem = validateProvider(provider);
    if (problem) throw new Error(problem);
    const model = applyProvider({ ...withCanvasOptions(applied), inheritProviderConnection: true, followGlobalBaseUrl: false }, provider);
    return { provider, model };
}

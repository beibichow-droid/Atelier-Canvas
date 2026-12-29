import type { ApiConfig } from './api.types';
import catalog from './runningHubLlmCatalog.json';
import { RUNNINGHUB_LLM_URL_AI } from '../utils/runningHubApi';

/** 由 scripts/runninghub/build-rh-llm.mjs 从 https://llm.runninghub.ai/v1/models 生成（OpenAI 兼容）。 */
export type RunningHubLlmModel = {
    id: string; label: string; cn: boolean; context?: number;
    tools: boolean; images: boolean; videos: boolean; reasoning: boolean;
};
export const RUNNINGHUB_LLM_MODELS = catalog as RunningHubLlmModel[];
const byConfigId = new Map(RUNNINGHUB_LLM_MODELS.map(model => [`rh:llm:${model.id}`, model]));
export const getRunningHubLlmModel = (id?: string | null) => byConfigId.get(id || '');

export function createRunningHubLlmConfigs(): ApiConfig[] {
    return RUNNINGHUB_LLM_MODELS.map(model => ({
        id: `rh:llm:${model.id}`, provider: `${model.label} · RH`, modelName: model.id, type: 'Chat',
        key: '', url: RUNNINGHUB_LLM_URL_AI, followGlobalBaseUrl: false, chatProtocol: 'chat',
        chatCapabilities: { contextWindow: model.context, tools: model.tools, images: model.images, videos: model.videos },
    }));
}

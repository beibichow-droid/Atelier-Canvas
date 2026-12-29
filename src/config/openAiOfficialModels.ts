import type { ApiConfig } from './api.types';
import { isOpenAiImageOfficialModel } from './officialImageModels';

export const OPENAI_OFFICIAL_BASE_URL = 'https://api.openai.com';
export const isOpenAiOfficialModel = (id: string | null | undefined): boolean => String(id || '').startsWith('openai:') || isOpenAiImageOfficialModel(id);
export function isOpenAiOfficialUrl(url: string | null | undefined): boolean {
    try { return new URL(String(url || '')).origin === OPENAI_OFFICIAL_BASE_URL; }
    catch { return false; }
}

export type OpenAiOfficialEffort = 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const REQUIRED: OpenAiOfficialEffort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const OPTIONAL: OpenAiOfficialEffort[] = ['none', ...REQUIRED];
const GPT5: OpenAiOfficialEffort[] = ['none', 'low', 'medium', 'high', 'xhigh'];
const PRO: OpenAiOfficialEffort[] = ['medium', 'high', 'xhigh'];

// Official model pages, checked 2026-12-24: https://developers.openai.com/api/docs/models
const MODELS: [string, string, OpenAiOfficialEffort[]][] = [
    ['gpt-6.3-astra', 'GPT 6.3 Astra', REQUIRED],
    ['gpt-6.2-sol', 'GPT 6.2 Sol', REQUIRED],
    ['gpt-6.2-astra', 'GPT 6.2 Astra', REQUIRED],
    ['gpt-6.1-sol', 'GPT 6.1 Sol', REQUIRED],
    ['gpt-6.1-terra', 'GPT 6.1 Terra', OPTIONAL],
    ['gpt-6-astra', 'GPT 6 Astra', REQUIRED],
    ['gpt-6-sol', 'GPT 6 Sol', OPTIONAL],
    ['gpt-6-luna', 'GPT 6 Luna', OPTIONAL],
    ['gpt-5.6-sol', 'GPT 5.6 Sol', OPTIONAL],
    ['gpt-5.6-terra', 'GPT 5.6 Terra', OPTIONAL],
    ['gpt-5.6-luna', 'GPT 5.6 Luna', OPTIONAL],
    ['gpt-5.5', 'GPT 5.5', GPT5],
    ['gpt-5.5-pro', 'GPT 5.5 Pro', PRO],
    ['gpt-5.4', 'GPT 5.4', GPT5],
    ['gpt-5.4-pro', 'GPT 5.4 Pro', PRO],
];

export function getOpenAiOfficialEfforts(id: string | null | undefined): OpenAiOfficialEffort[] {
    return MODELS.find(([model]) => `openai:${model}` === id)?.[2] || [];
}

export const OPENAI_OFFICIAL_CHAT_CONFIGS: ApiConfig[] = MODELS.map(([modelName, label]) => ({
    id: `openai:${modelName}`, provider: `${label} · OpenAI`, modelName, type: 'Chat', key: '',
    url: OPENAI_OFFICIAL_BASE_URL, followGlobalBaseUrl: false, chatProtocol: 'responses',
    chatCapabilities: { contextWindow: 1050000, maxOutputTokens: 128000, tools: true, images: true, videos: false },
}));

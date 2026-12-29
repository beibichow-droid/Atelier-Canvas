import { isTauriEnvironment } from '../utils/tauriProxy';
import type { ApiConfig } from './api.types';

export const ANTIGRAVITY_PREFIX = 'antigravity:';
export const isAntigravityModel = (id?: string) => Boolean(id?.startsWith(ANTIGRAVITY_PREFIX));

function chatModel(modelName: string, provider: string): ApiConfig {
    const visual = !modelName.startsWith('gpt-oss-120b-');
    return { id: ANTIGRAVITY_PREFIX + modelName, modelName, provider, type: 'Chat', key: '', url: '',
        chatCapabilities: { images: visual, videos: visual } };
}

export const ANTIGRAVITY_MODELS = [
    chatModel('gemini-4-neon-medium', 'Gemini 4 Neon Medium'),
    chatModel('gemini-4-argon-medium', 'Gemini 4 Argon Medium'),
    chatModel('gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen Medium'),
    chatModel('gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'),
    chatModel('gemini-pro-orchestrator-g1-pro', 'Orchestrator (Argon)'),
    chatModel('gemini-3.8-flash-medium', 'Gemini 3.8 Flash Medium'),
    chatModel('claude-opus-5-5-medium', 'Claude Opus 5.5 Medium'),
    chatModel('claude-sonnet-5-5-medium', 'Claude Sonnet 5.5 Medium'),
    chatModel('gpt-oss-120b-medium', 'GPT-OSS 120B (Medium)'),
    chatModel('gemini-4-carbon-medium', 'Gemini 4 Carbon'),
];

export function withAntigravityModels<T extends { id: string }>(models: T[], ...selected: (string | undefined)[]) {
    if (!isTauriEnvironment()) return models;
    const list: (T | ApiConfig)[] = [...models];
    for (const config of [...ANTIGRAVITY_MODELS, ...selected.map(id => id && antigravityVariant(id)?.config)]) {
        if (config && !list.some(item => item.id === config.id)) list.push(config);
    }
    return list;
}

// Older canvases keep their saved model ID until the user chooses a replacement.
const legacyModels = [
    chatModel('claude-sonnet-4-6', 'Claude Sonnet 4.6 (Thinking)'),
    chatModel('claude-opus-4-6-thinking', 'Claude Opus 4.6 (Thinking)'),
];
const effortLabels = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra', max: 'Max' };

// The node stores the exact CLI model ID, including the effort. Existing Medium selections remain valid.
export function antigravityVariant(id: string) {
    if (!isAntigravityModel(id)) return;
    const slug = id.slice(ANTIGRAVITY_PREFIX.length);
    const match = /^(.+)-(low|medium|high|xhigh|max)$/.exec(slug);
    const family = ANTIGRAVITY_MODELS.find(model => model.modelName === slug ||
        (match && model.modelName === match[1] + '-medium')) ?? legacyModels.find(model => model.modelName === slug);
    if (!family) return;
    const effort = match?.[2] as keyof typeof effortLabels | undefined;
    const label = family.provider.replace(/\s+\(?Medium\)?$/, '');
    return { family, label, effort, effortLabel: effort && effortLabels[effort], rank: Object.keys(effortLabels).indexOf(effort || ''),
        config: { ...family, id, modelName: slug, provider: effort && slug !== family.modelName ? label + ' ' + effortLabels[effort] : family.provider } };
}

import type { ChatModelCapabilities } from '../config/api.types';
import type { LocalSkillApiMessage } from './localSkillContext';

export function assertHarnessMediaInput(capabilities: ChatModelCapabilities | undefined, media: { images?: boolean; videos?: boolean }): void {
    if (media.images && capabilities?.images === false) throw new Error('当前模型已配置为不支持图片输入，请选择支持图片的模型或调整模型能力设置。');
    if (media.videos && capabilities?.videos === false) throw new Error('当前模型已配置为不支持视频输入，请选择支持视频的模型或调整模型能力设置。');
}

export function assertHarnessMessageMedia(capabilities: ChatModelCapabilities | undefined, messages: LocalSkillApiMessage[]): void {
    for (const message of messages) {
        if (!Array.isArray(message.content)) continue;
        for (const part of message.content) {
            const video = part.type === 'video_url' || part.type === 'image_url' && /^(?:data:video\/)|\.(?:mp4|webm|mov|m4v)(?:[?#]|$)/i.test(part.image_url.url);
            assertHarnessMediaInput(capabilities, { images: part.type === 'image_url' && !video, videos: video });
        }
    }
}

// Scheduling estimate only; billing always uses provider-reported usage.
export function estimateHarnessTextTokens(text: string): number {
    let ascii = 0, other = 0;
    for (const char of text) char.charCodeAt(0) < 128 ? ascii++ : other++;
    return Math.ceil(ascii / 3 + other);
}
export function estimateHarnessMessageTokens(messages: LocalSkillApiMessage[]): number {
    return messages.reduce((sum, message) => sum + 8 + (typeof message.content === 'string' ? estimateHarnessTextTokens(message.content) : Array.isArray(message.content) ? message.content.reduce((n, part) => n + (part.type === 'text' ? estimateHarnessTextTokens(part.text) : 4096), 0) : 0)
        + (message.role === 'assistant' ? estimateHarnessTextTokens(JSON.stringify(message.tool_calls || [])) + estimateHarnessTextTokens(message.reasoning_content || '') : 0), 0);
}
export function harnessInputBudget(capabilities: ChatModelCapabilities | undefined, outputTokens: number | undefined, tools: unknown): number | undefined {
    const window = capabilities?.contextWindow;
    if (!window || !Number.isSafeInteger(window) || window < 1024) return undefined;
    const output = capabilities?.maxOutputTokens || outputTokens || Math.min(8192, Math.floor(window / 4));
    const budget = window - output - Math.max(1024, Math.ceil(window * .05)) - estimateHarnessTextTokens(JSON.stringify(tools));
    if (budget < 1024) throw new Error('模型上下文窗口不足以容纳输出预留和工具定义，请检查渠道额度配置。');
    return budget;
}

// Application defaults; explicit channel capabilities and user overrides take precedence.
export function contextWindowForModel(modelName?: string): number {
    const name = String(modelName || '').toLowerCase();
    if (!name) return 1_000_000;
    if (name.includes('gemini')) return 1_048_576;
    if (name.includes('claude')) return 1_000_000;
    if (name.includes('gpt-4.1') || name.includes('gpt-4-1')) return 1_048_576;
    if (name.includes('gpt-4o') || name.includes('gpt-4-turbo')) return 128_000;
    if (name.includes('deepseek')) return 131_072;
    return 1_000_000;
}

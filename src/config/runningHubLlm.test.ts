import { afterEach, describe, expect, it, vi } from 'vitest';

// api.manager 在导入时读取 localStorage，需在导入前装好内存实现
vi.hoisted(() => {
    const mem: Record<string, string> = {};
    globalThis.localStorage = {
        getItem: (key: string) => mem[key] ?? null, setItem: (key: string, value: string) => { mem[key] = String(value); },
        removeItem: (key: string) => { delete mem[key]; }, clear: () => { for (const key of Object.keys(mem)) delete mem[key]; },
        key: (index: number) => Object.keys(mem)[index] ?? null, get length() { return Object.keys(mem).length; },
    } as Storage;
});

import { DEFAULT_API_CONFIGS } from './api.constants';
import { apiConfigManager } from './api.manager';
import { resolveChatModelChannel } from '../utils/genModelChannel';
import { isGeminiChatModel } from '../utils/geminiChatApi';
import { getReasoningEffortOptionsForModel } from '../utils/reasoningEffort';
import { RUNNINGHUB_SITE_STORAGE_KEY } from '../utils/runningHubApi';

const llm = DEFAULT_API_CONFIGS.filter(config => config.id.startsWith('rh:llm:'));
afterEach(() => localStorage.removeItem(RUNNINGHUB_SITE_STORAGE_KEY));

describe('RunningHub LLM API', () => {
    it('注册为 RunningHub 渠道的 OpenAI 兼容对话模型', () => {
        expect(llm.length).toBeGreaterThan(50);
        for (const config of llm) {
            expect(config.type).toBe('Chat');
            expect(config.chatProtocol).toBe('chat');
            expect(resolveChatModelChannel(config)).toBe('runninghub');
        }
    });

    it('对话走 llm 子域名，按站点切换；任务型模型仍走主站', () => {
        expect(apiConfigManager.getResolvedModelBaseUrl('rh:llm:google/gemini-3.5-flash')).toBe('https://llm.runninghub.ai/v1');
        localStorage.setItem(RUNNINGHUB_SITE_STORAGE_KEY, 'cn');
        expect(apiConfigManager.getResolvedModelBaseUrl('rh:llm:glm/glm-5.3')).toBe('https://llm.runninghub.cn/v1');
        expect(apiConfigManager.getResolvedModelBaseUrl('rh:448184534')).toBe('https://www.runninghub.cn');
    });

    it('Gemini / Claude 名称不触发原生协议，推理档位按目录能力', () => {
        expect(isGeminiChatModel('rh:llm:google/gemini-3.5-flash', 'google/gemini-3.5-flash')).toBe(false);
        expect(getReasoningEffortOptionsForModel('rh:llm:openai/gpt-6.1-sol').length).toBeGreaterThan(0);
        expect(getReasoningEffortOptionsForModel('rh:llm:google/gemini-3.5-flash')).toEqual([]);
    });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiConfigManager } from '../../config';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { readPublicWebPage } from '../../utils/studioHarnessWeb';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { generateModelAssistantProposal, readModelAssistantSettings, readModelAssistantSource, saveModelAssistantSettings } from './modelConfigAssistantRequest';
import type { ApiConfig } from '../../config/api.types';
import { DELETED_API_KEY_IDS_STORAGE_KEY, SAVED_API_KEYS_STORAGE_KEY } from '../../utils/savedApiKeys';
vi.mock('../../config', () => ({ apiConfigManager: { getConfigById: vi.fn(), getResolvedModelBaseUrl: vi.fn(), getGlobalApiKey: () => 'global-private' } }));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: vi.fn(), readAgentChatStream: vi.fn() }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: vi.fn() }));
vi.mock('../../utils/studioHarnessWeb', () => ({ readPublicWebPage: vi.fn() }));
vi.mock('../../utils/apiSettingsDiskCache', () => ({ scheduleApiSettingsDiskSync: vi.fn() }));
const current: ApiConfig = { id: 'custom-target', provider: '聊天', modelName: 'chat-model', type: 'Chat', isCustom: true, key: 'target-private', url: 'https://target.test', templateId: 'gemini-3.1-pro' };
const settings = { modelId: 'deepseek-v4-flash-official' };
const input = () => ({ settings, text: '使用 Chat Completions 接口 /v1/chat/completions', file: null, current, signal: new AbortController().signal, onStatus: vi.fn() });
let storage: Map<string, string>;
beforeEach(() => {
    vi.clearAllMocks(); storage = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.mocked(apiConfigManager.getConfigById).mockReturnValue({ ...current, id: settings.modelId, modelName: 'deepseek-flash' });
    vi.mocked(apiConfigManager.getResolvedModelBaseUrl).mockReturnValue('https://api.deepseek.com');
    vi.mocked(resolveNodeApiKey).mockReturnValue('assistant-private');
    vi.mocked(postAgentChatRequest).mockResolvedValue(new Response('{}'));
    vi.mocked(readAgentChatStream).mockResolvedValue(JSON.stringify({ config: { type: 'Chat', chatProtocol: 'chat', modelName: 'chat-model', url: 'https://target.test' }, summary: '接口草稿' }));
});
afterEach(() => vi.unstubAllGlobals());

it('defaults to DeepSeek, reuses the chat transport and asks for JSON without generating media', async () => {
    expect(readModelAssistantSettings()).toEqual(settings);
    const result = await generateModelAssistantProposal(input());
    expect(result.missing).toEqual([]);
    expect(postAgentChatRequest).toHaveBeenCalledOnce();
    expect(postAgentChatRequest).toHaveBeenCalledWith(expect.objectContaining({ modelName: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', apiKey: 'assistant-private', jsonOutput: true, reasoningEffort: 'none' }));
    expect(JSON.stringify(vi.mocked(postAgentChatRequest).mock.calls[0][0].messages)).not.toContain('target-private');
    expect(current.key).toBe('target-private');
});

it('stores only a Key reference, preserves existing entries and refuses a removed Key without fallback', async () => {
    storage.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'old', key: 'keep-private', label: '保留' }]));
    const saved = saveModelAssistantSettings(settings, 'new-assistant-private');
    expect(readModelAssistantSettings()).toEqual(saved);
    expect(JSON.parse(storage.get(SAVED_API_KEYS_STORAGE_KEY)!)[0]).toMatchObject({ id: 'old', key: 'keep-private' });
    const assistantSetting = [...storage.entries()].find(([key]) => key.includes('model_config_assistant'))![1];
    expect(assistantSetting).not.toContain('new-assistant-private');
    storage.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify([saved.savedApiKeyId]));
    await expect(generateModelAssistantProposal({ ...input(), settings: saved })).rejects.toThrow('API Key');
    expect(postAgentChatRequest).not.toHaveBeenCalled();
    expect(resolveNodeApiKey).not.toHaveBeenCalled();
});

it('reads the actual public page before sending the LLM prompt', async () => {
    vi.mocked(readPublicWebPage).mockResolvedValue({ title: '接口文档', text: '真正的请求及响应字段说明', url: 'https://docs.test/api', truncated: false, links: [], source_note: '' });
    await generateModelAssistantProposal({ ...input(), text: 'https://docs.test/api' });
    expect(readPublicWebPage).toHaveBeenCalledOnce();
    const messages = vi.mocked(postAgentChatRequest).mock.calls[0][0].messages;
    expect(JSON.stringify(messages)).toContain('真正的请求及响应字段说明');
});

it('does not silently use truncated, inaccessible or empty sources', async () => {
    vi.mocked(readPublicWebPage).mockResolvedValue({ title: '', text: 'partial', url: 'https://docs.test', truncated: true, links: [], source_note: '' });
    await expect(generateModelAssistantProposal({ ...input(), text: 'https://docs.test' })).rejects.toThrow('完整');
    vi.mocked(readPublicWebPage).mockRejectedValue(new Error('网页服务返回 HTTP 403'));
    await expect(generateModelAssistantProposal({ ...input(), text: 'https://docs.test' })).rejects.toThrow('403');
    await expect(generateModelAssistantProposal({ ...input(), text: '' })).rejects.toThrow('文档');
    expect(postAgentChatRequest).not.toHaveBeenCalled();
});

it('reads uploaded text and rejects credential URLs and oversized files before network access', async () => {
    const signal = new AbortController().signal;
    const file = { name: 'api.md', size: 100, text: async () => '上传的文档正文' } as File;
    expect(await readModelAssistantSource('', file, signal)).toBe('上传的文档正文');
    await expect(readModelAssistantSource('', { ...file, size: 21 * 1024 * 1024 } as File, signal)).rejects.toThrow('20 MB');
    await expect(readModelAssistantSource('https://docs.test?api_key=private', null, signal)).rejects.toThrow('密钥');
    expect(readPublicWebPage).not.toHaveBeenCalled();
});

it('honors cancellation and refuses truncated model output', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(generateModelAssistantProposal({ ...input(), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(postAgentChatRequest).not.toHaveBeenCalled();
    vi.mocked(readAgentChatStream).mockImplementation(async options => { options.onTruncated?.(true); return '{}'; });
    await expect(generateModelAssistantProposal(input())).rejects.toThrow('截断');
});

it('does not expose authentication response bodies and redacts returned errors', async () => {
    vi.mocked(postAgentChatRequest).mockResolvedValueOnce(new Response('assistant-private', { status: 401 }));
    await expect(generateModelAssistantProposal(input())).rejects.toThrow('助手认证失败');
    vi.mocked(postAgentChatRequest).mockRejectedValueOnce(new Error('connection failed assistant-private target-private'));
    await expect(generateModelAssistantProposal(input())).rejects.toThrow('connection failed [REDACTED] [REDACTED]');
});

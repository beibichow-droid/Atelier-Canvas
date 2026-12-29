import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
vi.mock('../../config', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://fallback.test', getGlobalApiKey: () => 'global-key' } }));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: vi.fn(), readAgentChatStream: vi.fn() }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: vi.fn(() => 'selected-channel-key') }));
vi.mock('../../utils/webSearchChat', () => ({ loadChatApiProtocol: () => 'chat' }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ chatApiShouldUseOss: vi.fn(() => false), resolveAgentImageUrlForApi: vi.fn(async () => 'data:image/jpeg;base64,reference') }));
import { chatApiShouldUseOss, resolveAgentImageUrlForApi } from '../../utils/agentAliyunOssMedia';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { analyzeCommerceReference } from './commerceAnalysis';

const blueprint = { layout: 'top', product: 'center', lighting: 'left', palette: 'white', typography: 'title', text: 'none' };
const config: ApiConfig = { id: 'vision', modelName: 'vision-model', type: 'Chat', provider: 'test', url: 'https://vision.test', key: '', savedApiKeyId: 'saved-key', chatCapabilities: { images: true } };
beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(chatApiShouldUseOss).mockReturnValue(false);
    vi.mocked(resolveAgentImageUrlForApi).mockResolvedValue('data:image/jpeg;base64,reference');
    vi.mocked(postAgentChatRequest).mockResolvedValue(new Response(''));
    vi.mocked(readAgentChatStream).mockImplementation(async options => { options.onTruncated?.(false); return JSON.stringify(blueprint); });
});
afterEach(() => vi.unstubAllGlobals());

describe('commerce analysis uses canvas LLM transport', () => {
    it('resolves the selected model/channel credentials and sends image bytes', async () => {
        expect(await analyzeCommerceReference('asset://reference', config, 'selected-group')).toEqual(blueprint);
        expect(resolveNodeApiKey).toHaveBeenCalledWith('', 'global-key', 'saved-key', expect.objectContaining({ platformGroup: 'selected-group', modelId: 'vision', baseUrl: config.url }));
        expect(postAgentChatRequest).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'selected-channel-key', baseUrl: config.url, modelId: 'vision', messages: [{ role: 'user', content: [expect.objectContaining({ type: 'text' }), { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,reference' } }] }] }));
        expect(readAgentChatStream).toHaveBeenCalledWith(expect.objectContaining({ format: 'openai' }));
    });
    it('uses the canvas OSS resolver and passes its URL without re-encoding', async () => {
        vi.mocked(chatApiShouldUseOss).mockReturnValue(true);
        vi.mocked(resolveAgentImageUrlForApi).mockResolvedValue('https://assets.test/reference.png');
        await analyzeCommerceReference('https://assets.test/reference.png', config, 'auto');
        expect(resolveAgentImageUrlForApi).toHaveBeenCalledWith('https://assets.test/reference.png', expect.objectContaining({ useOss: true, purpose: 'chat', baseUrl: config.url }));
        expect(postAgentChatRequest).toHaveBeenCalledWith(expect.objectContaining({ messages: [{ role: 'user', content: [expect.anything(), { type: 'image_url', image_url: { url: 'https://assets.test/reference.png' } }] }] }));
    });
    it('matches Responses and native model stream formats', async () => {
        await analyzeCommerceReference('ref', { ...config, chatProtocol: 'responses' }, 'auto');
        expect(readAgentChatStream).toHaveBeenLastCalledWith(expect.objectContaining({ format: 'openai-responses' }));
        await analyzeCommerceReference('ref', { ...config, chatProtocol: 'responses', nativeChat: { protocol: 'gemini' } }, 'auto');
        expect(readAgentChatStream).toHaveBeenLastCalledWith(expect.objectContaining({ format: 'openai' }));
    });
    it('rejects truncated content, malformed JSON, unsupported vision and provider errors', async () => {
        vi.mocked(readAgentChatStream).mockImplementationOnce(async options => { options.onTruncated?.(true); return JSON.stringify(blueprint); });
        await expect(analyzeCommerceReference('ref', config, 'auto')).rejects.toThrow('截断');
        vi.mocked(readAgentChatStream).mockResolvedValueOnce('not JSON');
        await expect(analyzeCommerceReference('ref', config, 'auto')).rejects.toThrow('JSON');
        const calls = vi.mocked(postAgentChatRequest).mock.calls.length;
        await expect(analyzeCommerceReference('ref', { ...config, chatCapabilities: { images: false } }, 'auto')).rejects.toThrow('图片输入');
        expect(postAgentChatRequest).toHaveBeenCalledTimes(calls);
        vi.mocked(postAgentChatRequest).mockResolvedValueOnce(new Response('{"error":{"message":"余额不足","code":"insufficient_balance"}}', { status: 402 }));
        await expect(analyzeCommerceReference('ref', config, 'auto')).rejects.toMatchObject({ status: 402, message: '余额不足', retryable: false });
    });
});

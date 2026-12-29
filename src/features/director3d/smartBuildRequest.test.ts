import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
const mocks = vi.hoisted(() => ({ post: vi.fn(), read: vi.fn(), key: vi.fn(), codex: vi.fn() }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://example.test/v1' } }));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: mocks.post, readAgentChatStream: mocks.read }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: mocks.key }));
vi.mock('../../utils/webSearchChat', () => ({ loadChatApiProtocol: () => 'chat' }));
vi.mock('../../utils/reasoningEffort', () => ({ loadChatReasoningEffort: () => 'medium', resolveReasoningEffortForModel: () => 'medium' }));
vi.mock('../../services/codexAgentCompletion', () => ({ completeCodexAgentTurn: mocks.codex }));
import { requestSmartBuild } from './smartBuildRequest';

const config: ApiConfig = { id: 'custom-scene', provider: 'Test', modelName: 'test-llm', type: 'Chat', key: '', url: '', isCustom: true };
describe('smart build request', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.key.mockReturnValue('test-key');
        mocks.post.mockResolvedValue(new Response('{}'));
        mocks.read.mockResolvedValue('{"objects":[]}');
    });
    it('uses the shared transport, configured model, resolved key and scene prompt', async () => {
        const controller = new AbortController();
        await requestSmartBuild(config, '咖啡馆', 'global-key', controller.signal);
        expect(mocks.key).toHaveBeenCalledWith('', 'global-key', undefined, expect.objectContaining({
            modelId: config.id, modelName: 'test-llm', baseUrl: 'https://example.test/v1',
        }));
        expect(mocks.post).toHaveBeenCalledWith(expect.objectContaining({
            baseUrl: 'https://example.test/v1', modelId: config.id, modelName: 'test-llm', apiKey: 'test-key', signal: controller.signal,
            messages: [{ role: 'system', content: expect.stringContaining('3D场景搭建师') }, { role: 'user', content: '咖啡馆' }],
        }));
    });
    it('keeps Responses and native model transport routing consistent', async () => {
        await requestSmartBuild({ ...config, chatProtocol: 'responses' }, '客厅', '', new AbortController().signal);
        expect(mocks.read).toHaveBeenLastCalledWith(expect.objectContaining({ format: 'openai-responses' }));
        await requestSmartBuild({ ...config, nativeChat: { protocol: 'anthropic' }, chatProtocol: 'responses' }, '客厅', '', new AbortController().signal);
        expect(mocks.post).toHaveBeenLastCalledWith(expect.objectContaining({ apiProtocol: 'chat', format: 'openai' }));
    });
    it.each(['custom-scene', 'codex-chat:test'])('sends geometry-only planning rules through %s', async id => {
        mocks.codex.mockResolvedValue({ message: { content: '{}' } });
        await requestSmartBuild({ ...config, id }, '双垂尾战机', '', new AbortController().signal, { style: 'blockout' });
        const request = id.startsWith('codex-chat:') ? mocks.codex.mock.calls[0][0] : mocks.post.mock.calls[0][0];
        expect(request.messages[0].content).toContain('当前方式：几何雏形');
        expect(request.messages[0].content).toContain('objects只允许geometry和light');
        expect(request.messages[0].content).not.toContain('道具目录');
        expect(request.messages[1].content).toBe('双垂尾战机');
    });
    it('does not write late results after cancellation', async () => {
        const controller = new AbortController();
        mocks.read.mockImplementation(async () => { controller.abort(); return '{}'; });
        await expect(requestSmartBuild(config, '客厅', '', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    });
    it('rejects missing key, server failures and truncated responses', async () => {
        mocks.key.mockReturnValue('');
        await expect(requestSmartBuild(config, '客厅', '', new AbortController().signal)).rejects.toThrow('Key');
        expect(mocks.post).not.toHaveBeenCalled();
        mocks.key.mockReturnValue('test-key');
        mocks.post.mockResolvedValue(new Response('', { status: 429 }));
        await expect(requestSmartBuild(config, '客厅', '', new AbortController().signal)).rejects.toThrow();
        mocks.post.mockResolvedValue(new Response('{}'));
        mocks.read.mockImplementation(async ({ onTruncated }) => { onTruncated(true); return '{}'; });
        await expect(requestSmartBuild(config, '客厅', '', new AbortController().signal)).rejects.toThrow('未生成完整');
    });
    it('uses the existing Codex channel without keys or tools', async () => {
        mocks.codex.mockResolvedValue({ message: { content: '{"scene":true}' } });
        expect(await requestSmartBuild({ ...config, id: 'codex-chat:test' }, '客厅', '', new AbortController().signal)).toBe('{"scene":true}');
        expect(mocks.codex).toHaveBeenCalledWith(expect.objectContaining({ modelName: 'codex-chat:test', tools: [], toolChoice: 'none', webSearchEnabled: false }));
        expect(mocks.post).not.toHaveBeenCalled();
    });
    it('reports actual thinking, received text and validation stages', async () => {
        const progress = vi.fn();
        mocks.read.mockImplementation(async ({ onReasoning, onReasoningText, onDelta }) => {
            onReasoning(); onReasoningText('先规划路径');
            onDelta('{"summary":"12秒环绕","cameraPlans":[]}');
            return '{}';
        });
        await requestSmartBuild(config, '环绕', '', new AbortController().signal, { mode: 'camera', style: 'blockout', onProgress: progress });
        expect(mocks.post.mock.calls[0][0].messages[0].content).toContain('3D镜头编排师');
        expect(progress.mock.calls.map(([p]) => p.stage)).toEqual(['connecting', 'thinking', 'thinking', 'generating', 'validating']);
        expect(progress).toHaveBeenCalledWith(expect.objectContaining({ summary: '12秒环绕', receivedChars: 36 }));
    });
    it('accumulates Codex reasoning deltas without sending them to the scene parser', async () => {
        const progress = vi.fn();
        mocks.codex.mockImplementation(async ({ onStreamDelta }) => {
            onStreamDelta({ reasoning: '规划', reasoningMode: 'delta' });
            onStreamDelta({ reasoning: '运镜', reasoningMode: 'delta' });
            return { message: { content: '{}' } };
        });
        const content = await requestSmartBuild({ ...config, id: 'codex-chat:test' }, '环绕', '', new AbortController().signal, { onProgress: progress });
        expect(content).toBe('{}');
        expect(progress).toHaveBeenCalledWith({ stage: 'thinking', reasoning: '规划运镜' });
    });
});

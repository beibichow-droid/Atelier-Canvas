import { describe, expect, it, vi } from 'vitest';
import { ANTIGRAVITY_MODELS, antigravityVariant } from '../config/antigravityModels';
import { antigravityReferenceModeFromSettings, completeAntigravityHarnessTurn, detectAntigravityModels, generateAntigravityText, getAntigravityCatalog, refreshAntigravityCatalog } from './antigravityChat';
import { invokeCodexChat } from '../utils/codexChat';
import { parseSelectedChatModelChannel, resolveChatModelChannel, TEXT_NODE_CHAT_CHANNEL_TABS } from '../utils/genModelChannel';
import { blobToVideoDataUrl, resolveAgentImageUrlForApi, urlToVideoBlob } from '../utils/agentAliyunOssMedia';
import { extractCodexVideoFrames } from '../utils/codexVideoFrames';

vi.mock('../utils/agentAliyunOssMedia', () => ({ CHAT_API_IMAGE_COMPRESS_DEFAULTS: {}, blobToVideoDataUrl: vi.fn(), resolveAgentImageUrlForApi: vi.fn(), urlToVideoBlob: vi.fn() }));
vi.mock('../utils/codexVideoFrames', () => ({ extractCodexVideoFrames: vi.fn() }));
vi.mock('../hooks/useCacheDirectory', () => ({ localCacheManager: {
    ensureManifestLoaded: vi.fn(),
    getManifest: () => ({ assets: { cached: { remoteUrl: 'https://media.example.org/original.mp4' } } }),
} }));

vi.mock('../utils/tauriProxy', async importOriginal => ({ ...await importOriginal<object>(), isTauriEnvironment: () => true }));
vi.mock('../utils/codexChat', async importOriginal => ({ ...await importOriginal<object>(), invokeCodexChat: vi.fn() }));

describe('反重力文本渠道', () => {
    const signal = new AbortController().signal;
    it('lists the account model families in desktop order in the Antigravity channel', () => {
        expect(ANTIGRAVITY_MODELS.map(model => model.provider)).toEqual([
            'Gemini 4 Neon Medium', 'Gemini 4 Argon Medium', 'Gemini 4 Hydrogen Medium',
            'Orchestrator (Neon)', 'Orchestrator (Argon)', 'Gemini 3.8 Flash Medium',
            'Claude Opus 5.5 Medium', 'Claude Sonnet 5.5 Medium', 'GPT-OSS 120B (Medium)', 'Gemini 4 Carbon',
        ]);
        expect(ANTIGRAVITY_MODELS.every(model => resolveChatModelChannel(model) === 'antigravity')).toBe(true);
        expect(parseSelectedChatModelChannel('antigravity')).toBe('antigravity');
        const index = TEXT_NODE_CHAT_CHANNEL_TABS.findIndex(tab => tab.id === 'codex');
        expect(TEXT_NODE_CHAT_CHANNEL_TABS.slice(index, index + 2).map(tab => tab.id)).toEqual(['codex', 'antigravity']);
    });
    it('reads the account catalog and rejects a response from an older desktop connector', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ models: ['claude-sonnet-5-5-high'] });
        await expect(detectAntigravityModels(signal)).resolves.toEqual(['claude-sonnet-5-5-high']);
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ models: [{ model: 'codex' }] });
        await expect(detectAntigravityModels(signal)).rejects.toThrow('连接器');
    });
    it('shares a single catalog check across menu opens and only rechecks on manual refresh', async () => {
        const cli = vi.mocked(invokeCodexChat).mockClear();
        const models = ['gemini-4-neon-medium', 'gemini-4-neon-xhigh'];
        cli.mockResolvedValueOnce({ models });
        await Promise.all([refreshAntigravityCatalog(), refreshAntigravityCatalog()]);
        await refreshAntigravityCatalog();
        expect(cli).toHaveBeenCalledTimes(1);
        expect(getAntigravityCatalog()).toMatchObject({ models, status: 'ready' });

        cli.mockRejectedValueOnce(new Error('offline'));
        const refreshing = refreshAntigravityCatalog(true);
        expect(getAntigravityCatalog()).toMatchObject({ models, status: 'checking' });
        await refreshing;
        expect(getAntigravityCatalog()).toMatchObject({ models, status: 'error', error: 'offline' });

        cli.mockResolvedValueOnce({ models: [] });
        await refreshAntigravityCatalog(true);
        await refreshAntigravityCatalog();
        expect(getAntigravityCatalog()).toEqual({ models: [], status: 'ready' });
        expect(cli).toHaveBeenCalledTimes(3);
    });
    it.each([
        ['gemini-4-neon-xhigh', 'gemini-4-neon-medium', 'Gemini 4 Neon Extra'],
        ['gemini-4-hydrogen-xhigh', 'gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen Extra'],
        ['gemini-3.8-flash-high', 'gemini-3.8-flash-medium', 'Gemini 3.8 Flash High'],
        ['claude-sonnet-5-5-high', 'claude-sonnet-5-5-medium', 'Claude Sonnet 5.5 High'],
        ['claude-opus-5-5-low', 'claude-opus-5-5-medium', 'Claude Opus 5.5 Low'],
        ['gemini-pro-orchestrator-neon', 'gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'],
        ['gemini-pro-orchestrator-g1-pro', 'gemini-pro-orchestrator-g1-pro', 'Orchestrator (Argon)'],
        ['claude-sonnet-4-6', 'claude-sonnet-4-6', 'Claude Sonnet 4.6 (Thinking)'],
    ])('resolves %s to the exact account ID and display name', (slug, family, provider) => {
        const variant = antigravityVariant('antigravity:' + slug);
        expect(variant?.family.modelName).toBe(family);
        expect(variant?.config).toMatchObject({ id: 'antigravity:' + slug, modelName: slug, provider });
    });
    it('sends image bytes and labelled video frames in reference order at the selected effort', async () => {
        vi.mocked(resolveAgentImageUrlForApi).mockResolvedValueOnce('data:image/png;base64,YWJj');
        vi.mocked(urlToVideoBlob).mockResolvedValueOnce(new Blob(['clip']));
        vi.mocked(extractCodexVideoFrames).mockResolvedValueOnce([{ time: 1.25, url: 'data:image/jpeg;base64,ZA==' }]);
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ text: '结果' });
        await generateAntigravityText('antigravity:gemini-3.8-flash-low', '对比', signal, vi.fn(), [
            { type: 'image', url: 'blob:image' }, { type: 'video', url: '', assetId: 'clip' },
        ]);
        expect(urlToVideoBlob).toHaveBeenCalledWith('local-asset://clip', 'clip');
        expect(invokeCodexChat).toHaveBeenLastCalledWith(expect.objectContaining({
            model: 'gemini-3.8-flash-low', media: [
                { type: 'text', text: expect.stringContaining('参考 1') }, { type: 'image', mimeType: 'image/png', data: 'YWJj' },
                { type: 'text', text: expect.stringContaining('参考 2') }, { type: 'text', text: '1.25 秒' }, { type: 'image', mimeType: 'image/jpeg', data: 'ZA==' },
            ],
        }), expect.any(Function), signal);
    });
    it('rejects unreadable attachments before sending any prompt', async () => {
        vi.mocked(invokeCodexChat).mockClear();
        await expect(generateAntigravityText('antigravity:gemini-3.8-flash-medium', '看看', signal, vi.fn(),
            [{ type: 'image', url: '' }])).rejects.toThrow('尚未就绪');
        await expect(generateAntigravityText('antigravity:gpt-oss-120b-medium', '看看', signal, vi.fn(),
            [{ type: 'image', url: 'blob:image' }])).rejects.toThrow('仅支持文字');
        expect(invokeCodexChat).not.toHaveBeenCalled();
    });
    it('sends only the ordered original URLs, including a cached video source, without decoding or uploading', async () => {
        vi.clearAllMocks();
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ text: '结果' });
        const signedUrl = 'https://media.example.org/image?id=2&signature=a%2Bb';
        await generateAntigravityText('antigravity:gemini-3.8-flash-low', '比较素材', signal, vi.fn(), [
            { type: 'image', url: signedUrl }, { type: 'video', url: 'local-asset://cached', assetId: 'cached' },
            { type: 'video', url: 'https://media.example.org/clip.mp4?vframe/jpg/offset/1' },
        ], 'link-only');
        expect(invokeCodexChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            prompt: expect.stringContaining('无法访问时明确说明'),
            media: [{ type: 'text', text: `参考 1（图片原链接）：${signedUrl}` },
                { type: 'text', text: '参考 2（视频原链接）：https://media.example.org/original.mp4' },
                { type: 'text', text: '参考 3（视频原链接）：https://media.example.org/clip.mp4' }],
        }), expect.any(Function), signal);
        expect(extractCodexVideoFrames).not.toHaveBeenCalled();
        expect(urlToVideoBlob).not.toHaveBeenCalled();
        expect(resolveAgentImageUrlForApi).not.toHaveBeenCalled();
    });
    it.each(['blob:local', 'https://asset.localhost/clip.mp4', 'http://192.168.1.2/clip.mp4',
        'https://user:pass@media.example.org/vid', 'https://media.example.org/poster.jpg'])(
        'declines an unavailable original URL without sending a partial request: %s', async url => {
            vi.mocked(invokeCodexChat).mockClear();
            await expect(generateAntigravityText('antigravity:gemini-3.8-flash-medium', '分析', signal, vi.fn(), [
                { type: 'image', url: 'https://media.example.org/a.png' }, { type: 'video', url },
            ], 'link-only')).rejects.toThrow('参考 2');
            expect(invokeCodexChat).not.toHaveBeenCalled();
        });
    it('migrates an existing URL node and attaches both remote and local original videos without sampling', async () => {
        vi.clearAllMocks();
        expect(antigravityReferenceModeFromSettings(undefined)).toBe('visual');
        expect(antigravityReferenceModeFromSettings('link-only')).toBe('link-only');
        const mode = antigravityReferenceModeFromSettings('url');
        expect(mode).toBe('original');
        vi.mocked(urlToVideoBlob).mockResolvedValue(new Blob(['clip'], { type: 'video/mp4' }));
        vi.mocked(blobToVideoDataUrl).mockResolvedValue('data:video/mp4;base64,Y2xpcA==');
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ text: '结果' });
        const url = 'https://media.example.org/clip.mp4';
        await generateAntigravityText('antigravity:gemini-4-argon-medium', '分析', signal, vi.fn(), [
            { type: 'video', url }, { type: 'video', url: 'local-asset://new', assetId: 'new' },
        ], mode);
        const attachment = { type: 'video', mimeType: 'video/mp4', data: 'Y2xpcA==' };
        expect(invokeCodexChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ media: [
            { type: 'text', text: expect.stringContaining(url) }, { type: 'text', text: expect.stringContaining('参考 1') }, attachment,
            { type: 'text', text: expect.stringContaining('参考 2') }, attachment,
        ] }), expect.any(Function), signal);
        expect(extractCodexVideoFrames).not.toHaveBeenCalled();
    });
    it('sends the exact model through the account transport and forwards only answer deltas', async () => {
        vi.mocked(invokeCodexChat).mockImplementationOnce(async (request, emit) => {
            expect(request).toMatchObject({ provider: 'antigravity', action: 'chat', model: 'gemini-3.8-flash-medium' });
            emit?.({ type: 'text', delta: '你' });
            emit?.({ type: 'text', delta: '好' });
            return { text: '你好' };
        });
        const update = vi.fn();
        await expect(generateAntigravityText('antigravity:gemini-3.8-flash-medium', '测试', signal, update)).resolves.toBe('你好');
        expect(update.mock.calls).toEqual([['你'], ['你好']]);
        await expect(generateAntigravityText('antigravity:unknown', '测试', signal, update)).rejects.toThrow('请选择');
    });
    it('publishes a final answer when the connector returns it in one piece', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ text: '完整回复' });
        const update = vi.fn();
        await expect(generateAntigravityText('antigravity:gemini-4-neon-medium', '测试', signal, update)).resolves.toBe('完整回复');
        expect(update.mock.calls).toEqual([['完整回复']]);
    });

    it('passes the selected variant, tools and prior tool result to the account and streams the answer', async () => {
        const onStreamDelta = vi.fn();
        const read = { name: 'read_file', description: 'Read a file', parameters: { type: 'object', properties: { path: { type: 'string' } } } };
        const call = { id: 'read-1', type: 'function', function: { name: read.name, arguments: '{"path":"sample.txt"}' } };
        const options = { modelName: 'antigravity:gemini-4-neon-xhigh', tools: [{ function: read }], signal, onStreamDelta };
        vi.mocked(invokeCodexChat).mockResolvedValueOnce({ text: '', toolCalls: [call] });
        const first = await completeAntigravityHarnessTurn({ ...options, messages: [{ role: 'user', content: '读取样本' }] });
        expect(first.message.tool_calls).toEqual([call]);
        vi.mocked(invokeCodexChat).mockImplementationOnce(async (request, emit) => {
            expect(request).toMatchObject({ provider: 'antigravity', action: 'agent', model: 'gemini-4-neon-xhigh',
                tools: [{ name: read.name, description: read.description, inputSchema: read.parameters }] });
            expect((request as { prompt: string }).prompt).toContain('"tool_call_id":"read-1","content":"sample code"');
            emit?.({ type: 'reasoning', delta: '检查样本' });
            expect(onStreamDelta).toHaveBeenLastCalledWith({ content: '', reasoning: '检查样本', reasoningMode: 'delta', toolCallCount: 0 });
            emit?.({ type: 'text', delta: 'sample' });
            expect(onStreamDelta).toHaveBeenLastCalledWith({ content: 'sample', reasoning: '', toolCallCount: 0 });
            return { text: 'sample code' };
        });
        const final = await completeAntigravityHarnessTurn({ ...options, messages: [
            { role: 'assistant', content: '', tool_calls: first.message.tool_calls }, { role: 'tool', tool_call_id: call.id, content: 'sample code' },
        ] });
        expect(final.message).toEqual({ role: 'assistant', content: 'sample code', tool_calls: [] });
        expect(onStreamDelta).toHaveBeenCalledWith({ content: 'sample', reasoning: '', toolCallCount: 0 });
    });
});

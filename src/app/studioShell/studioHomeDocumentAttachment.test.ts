import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { apiConfigManager } from '../../config';
import { appendChatAttachmentFiles, type ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import { clearStudioHomeChat, sendStudioHomeChat, setStudioHomeChatModel } from './studioHomeChat';
import { postAgentChatRequest } from '../../utils/agentChatStream';
import { invokeCodexChat } from '../../utils/codexChat';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }));
vi.mock('../../utils/promptEnhance', () => ({
    listEnhanceChatModels: () => [{ id: 'doc-test', modelName: 'doc-test', key: 'test', url: 'https://example.invalid/v1' }],
    resolveEnhanceChatModelId: (id: string) => id || 'doc-test',
}));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: vi.fn(async () => new Response('')), readAgentChatStream: async () => '已读取' }));
vi.mock('../../utils/codexChat', async original => ({
    ...await original<object>(),
    withCodexChatModels: (models: unknown[]) => [...models, { id: 'codex-chat:doc-test' }],
    loadCodexChatCatalog: async () => ({ models: [{ model: 'doc-test', inputModalities: ['text'] }] }),
    resolveCodexCheckpoint: async () => null,
    invokeCodexChat: vi.fn(async () => ({ threadId: 'test', turnId: 'turn', text: '已读取' })),
}));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(['doc-test', 'codex-chat:doc-test'])('%s receives extracted DOCX text, including attachments with no MIME type', async modelId => {
    const alert = vi.fn(); vi.stubGlobal('alert', alert);
    vi.spyOn(apiConfigManager, 'getResolvedModelBaseUrl').mockReturnValue('https://example.invalid/v1');
    clearStudioHomeChat(); setStudioHomeChatModel(modelId);
    vi.mocked(postAgentChatRequest).mockClear(); vi.mocked(invokeCodexChat).mockClear();
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document><w:p><w:r><w:t>协议正文：服务期限为三个月。</w:t></w:r></w:p></w:document>');
    const doc = new File([await zip.generateAsync({ type: 'arraybuffer' })], '推广服务协议（对个人）2026.9.24(1).docx');
    let files: ChatPanelAttachmentFile[] = [];
    await appendChatAttachmentFiles([doc], 0, update => { files = typeof update === 'function' ? update(files) : update; });
    expect(alert).not.toHaveBeenCalled();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ isDoc: true, isText: true, content: '协议正文：服务期限为三个月。' });
    await sendStudioHomeChat('概括附件内容', files);
    const calls = modelId.startsWith('codex-chat:') ? vi.mocked(invokeCodexChat).mock.calls : vi.mocked(postAgentChatRequest).mock.calls;
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0][0])).toContain('协议正文：服务期限为三个月。');
    expect(JSON.stringify(calls[0][0])).toContain(doc.name);
});

it.each([
    ['UTF-8', new TextEncoder().encode('中文')],
    ['UTF-16LE', new Uint8Array([0xff, 0xfe, 0x2d, 0x4e, 0x87, 0x65])],
    ['GBK', new Uint8Array([0xd6, 0xd0, 0xce, 0xc4])],
] as const)('reads %s TXT attachments and keeps their file name in the API request', async (_encoding, bytes) => {
    const alert = vi.fn(); vi.stubGlobal('alert', alert);
    let files: ChatPanelAttachmentFile[] = [];
    await appendChatAttachmentFiles([new File([Uint8Array.from(bytes)], '中文说明.txt')], 0,
        update => { files = typeof update === 'function' ? update(files) : update; });
    expect(alert).not.toHaveBeenCalled();
    expect(files[0]).toMatchObject({ name: '中文说明.txt', content: '中文', isText: true });
    clearStudioHomeChat(); setStudioHomeChatModel('doc-test');
    vi.spyOn(apiConfigManager, 'getResolvedModelBaseUrl').mockReturnValue('https://example.invalid/v1');
    await sendStudioHomeChat('阅读附件', files);
    const payload = vi.mocked(postAgentChatRequest).mock.calls.at(-1)![0];
    expect(JSON.stringify(payload)).toContain('【附件 中文说明.txt】');
    expect(JSON.stringify(payload)).toContain('中文');
});

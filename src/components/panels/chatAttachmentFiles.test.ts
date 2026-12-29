import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendChatAttachmentFiles, CHAT_FILE_ACCEPT, CHAT_MAX_ATTACHMENTS, type ChatPanelAttachmentFile, type SetChatFilesFn } from './chatAttachmentFiles';
const io = vi.hoisted(() => ({ save: vi.fn(), preview: vi.fn(async () => 'steady'), revoke: vi.fn() }));
vi.mock('../../utils/chatLocalMedia', () => ({ saveChatMediaBlobLocally: io.save, resolveChatAttachmentPreviewAfterSave: io.preview,
    revokeChatComposerEphemeralPreview: io.revoke, compressImageFileForChat: async (file: File) => file }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: () => false }));
vi.mock('../../utils/globalOssMaterial', () => ({ isOssPublicHttpUrl: () => false, isOssBareOriginalImageUrl: () => false }));
vi.mock('../../utils/helpers', () => ({ resizeBlobForDisplay: async (file: File) => file, generateId: () => crypto.randomUUID() }));
vi.mock('../../utils/yieldToMain', () => ({ yieldBeforeGenCompletionUi: async () => {} }));
function fixture() {
    let files: ChatPanelAttachmentFile[] = [];
    const set: SetChatFilesFn = update => { files = typeof update === 'function' ? update(files) : update; };
    return { set, read: () => files };
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('Chat 文件附件发布', () => {
    it('accepts shared code formats as actual text attachments', async () => {
        vi.stubGlobal('FileReader', class {
            onload?: (event: { target: { result: string } }) => void;
            readAsText(file: File) { void file.text().then(result => this.onload?.({ target: { result } })); }
        });
        const f = fixture();
        for (const ext of ['rs', 'go', 'vue', 'cjs', 'ipynb', 'ps1']) {
            expect(CHAT_FILE_ACCEPT.split(',')).toContain(`.${ext}`);
            await appendChatAttachmentFiles([new File(['source'], `code.${ext}`)], f.read().length, f.set);
        }
        expect(f.read()).toHaveLength(6);
        expect(f.read().every(file => file.isText && file.content === 'source')).toBe(true);
        expect(CHAT_FILE_ACCEPT.split(',')).toContain('.xlsb');
    });
    it('同毫秒两次上传的占位独立，乱序完成保留发送顺序', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(100);
        const f = fixture(), release: Array<(value: string) => void> = [];
        io.save.mockImplementation(() => new Promise(resolve => release.push(resolve)));
        const first = appendChatAttachmentFiles([new File(['a'], 'a.png', { type: 'image/png' })], 0, f.set);
        await vi.waitFor(() => expect(release).toHaveLength(1));
        const second = appendChatAttachmentFiles([new File(['b'], 'b.png', { type: 'image/png' })], 0, f.set);
        await vi.waitFor(() => expect(release).toHaveLength(2));
        expect(new Set(f.read().map(file => file._pendingToken)).size).toBe(2);
        release[1]('second'); await second; release[0]('first'); await first;
        expect(f.read().map(file => file._assetId)).toEqual(['first', 'second']);
    });
    for (const type of ['image/png', 'video/mp4']) {
        it(`${type} 移除占位后不恢复迟到结果`, async () => {
            const f = fixture(); let release!: (value: string) => void;
            io.save.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
            const running = appendChatAttachmentFiles([new File(['test'], 'test', { type })], 0, f.set);
            await vi.waitFor(() => expect(release).toBeDefined());
            expect(f.read()).toHaveLength(1); f.set([]); release('asset'); await running;
            expect(f.read()).toEqual([]);
        });
        it(`${type} 正常替换保持位置且释放临时预览`, async () => {
            const f = fixture(); io.save.mockResolvedValueOnce('asset'); io.revoke.mockClear();
            await appendChatAttachmentFiles([new File(['test'], 'test', { type })], 0, f.set);
            expect(f.read()).toHaveLength(1); expect(f.read()[0]).toMatchObject({ _assetId: 'asset', preview: 'steady' });
            expect(f.read()[0]._pendingToken).toBeUndefined(); expect(io.revoke).toHaveBeenCalled();
        });
    }
    it('容量已满不读取文件或进入落盘', async () => {
        vi.stubGlobal('alert', vi.fn()); io.save.mockClear();
        await appendChatAttachmentFiles([new File(['test'], 'test.png', { type: 'image/png' })], CHAT_MAX_ATTACHMENTS, fixture().set);
        expect(io.save).not.toHaveBeenCalled();
    });
    it('落盘失败清理占位并保留其他附件', async () => {
        vi.stubGlobal('alert', vi.fn()); const f = fixture(); f.set([{ name: 'other' } as ChatPanelAttachmentFile]);
        io.save.mockResolvedValueOnce(null);
        await appendChatAttachmentFiles([new File(['test'], 'test.png', { type: 'image/png' })], 1, f.set);
        expect(f.read()).toEqual([{ name: 'other' }]);
    });
});

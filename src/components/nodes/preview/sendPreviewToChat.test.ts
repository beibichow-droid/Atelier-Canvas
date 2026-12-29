import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendPreviewToChat } from './sendPreviewToChat';

const media = vi.hoisted(() => ({ build: vi.fn() }));
vi.mock('../../../utils/chatLocalMedia', () => ({ buildChatComposerMediaFromUrl: media.build, acceptChatListDisplayUrl: (url: string) => url === 'asset-only' ? undefined : url }));
const input = { primaryPreviewUrl: 'image.png', isAudio: false, isVideo: false, generateId: () => 'one' };
function fixture() {
    let files: File[] = [], open = false, alive = true;
    const ports: Parameters<typeof sendPreviewToChat>[1] = {
        valid: () => alive,
        setChatFiles: update => { files = typeof update === 'function' ? update(files) : update; },
        setIsChatOpen: update => { open = typeof update === 'function' ? update(open) : update; },
    };
    return { ports, files: () => files, open: () => open, invalidate() { alive = false; } };
}
afterEach(() => vi.restoreAllMocks());
describe('预览对话附件命令', () => {
    it('用户移除占位后，迟到结果不恢复附件或影响其他文件', async () => {
        const f = fixture(); let complete!: (value: unknown) => void;
        media.build.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        const running = sendPreviewToChat(input, f.ports);
        await vi.waitFor(() => expect(complete).toBeDefined());
        f.ports.setChatFiles([{ name: 'other' } as File]);
        complete({ name: 'removed' }); await running;
        expect(f.files()).toEqual([{ name: 'other' }]);
    });
    it('结果已排队但 updater 尚未执行时移除，占位仍不能复活', async () => {
        const f = fixture(), queued: Array<Parameters<typeof f.ports.setChatFiles>[0]> = [];
        media.build.mockResolvedValueOnce({ name: 'removed' });
        await sendPreviewToChat(input, { ...f.ports, setChatFiles: update => queued.push(update) });
        f.ports.setChatFiles(queued[0]);
        f.ports.setChatFiles([]);
        queued.slice(1).forEach(update => f.ports.setChatFiles(update));
        expect(f.files()).toEqual([]);
    });
    it('原本无法显示占位的素材仍允许首次追加成功结果', async () => {
        const f = fixture(); media.build.mockResolvedValueOnce({ name: 'resolved-asset' });
        await sendPreviewToChat({ ...input, primaryPreviewUrl: 'asset-only' }, f.ports);
        expect(f.files()).toEqual([{ name: 'resolved-asset', fromPreview: true }]);
    });
    it('先展示占位并打开对话，再原位替换附件', async () => {
        const f = fixture(); let complete!: (value: unknown) => void;
        media.build.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        const running = sendPreviewToChat({ ...input, assetId: 'asset' }, f.ports);
        await vi.waitFor(() => expect(complete).toBeDefined());
        expect(f.open()).toBe(true); expect(f.files()).toHaveLength(1);
        expect(media.build).toHaveBeenLastCalledWith(expect.objectContaining({ assetId: 'asset', sourceUrl: 'image.png' }));
        complete({ name: 'ready', content: 'local' }); await running;
        expect(f.files()).toEqual([{ name: 'ready', content: 'local', fromPreview: true }]);
    });
    it('同毫秒并发完成乱序时不会互相替换或改变发送顺序', async () => {
        await import('../../../utils/chatLocalMedia');
        vi.spyOn(Date, 'now').mockReturnValue(100);
        const f = fixture(), complete: Array<(value: unknown) => void> = []; let id = 0;
        media.build.mockImplementation(() => new Promise(resolve => complete.push(resolve)));
        const first = sendPreviewToChat({ ...input, generateId: () => String(++id) }, f.ports);
        await vi.waitFor(() => expect(complete).toHaveLength(1));
        const second = sendPreviewToChat({ ...input, generateId: () => String(++id) }, f.ports);
        await vi.waitFor(() => expect(complete).toHaveLength(2));
        complete[1]({ name: 'second' }); await second; complete[0]({ name: 'first' }); await first;
        expect(f.files().map(file => file.name)).toEqual(['first', 'second']);
    });
    it('失效结果只清理自己的占位，保留其他附件', async () => {
        const f = fixture(); let complete!: (value: unknown) => void;
        media.build.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        const running = sendPreviewToChat(input, f.ports); await vi.waitFor(() => expect(complete).toBeDefined());
        f.ports.setChatFiles(previous => [...previous, { name: 'other' } as File]);
        f.invalidate(); complete({ name: 'late' }); await running;
        expect(f.files()).toEqual([{ name: 'other' }]);
    });
    it('空结果和异常清理占位，不留下假附件', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        for (const fail of [false, true]) {
            const f = fixture();
            if (fail) media.build.mockRejectedValueOnce(Error('失败')); else media.build.mockResolvedValueOnce(null);
            await sendPreviewToChat(input, f.ports); expect(f.files()).toEqual([]);
        }
    });
    it('音频直接追加既有结构，不进入图片视频解析', async () => {
        const f = fixture(); media.build.mockClear();
        await sendPreviewToChat({ ...input, isAudio: true }, f.ports);
        expect(media.build).not.toHaveBeenCalled();
        expect(f.files()[0]).toMatchObject({ name: 'Preview.mp3', isAudio: true, content: 'image.png' });
        expect(f.open()).toBe(true);
    });
    it('延迟 updater 执行时失效，不打开对话或写入附件', async () => {
        const f = fixture(), files: Array<Parameters<typeof f.ports.setChatFiles>[0]> = [], opens: Array<Parameters<typeof f.ports.setIsChatOpen>[0]> = [];
        media.build.mockResolvedValueOnce({ name: 'ready' });
        await sendPreviewToChat(input, { valid: f.ports.valid, setChatFiles: update => files.push(update), setIsChatOpen: update => opens.push(update) });
        f.invalidate(); files.forEach(update => f.ports.setChatFiles(update)); opens.forEach(update => f.ports.setIsChatOpen(update));
        expect(f.files()).toEqual([]); expect(f.open()).toBe(false);
    });
});

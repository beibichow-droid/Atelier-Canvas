import { describe, expect, it, vi } from 'vitest';
import { sendPreviewImagesToStoryboard } from './sendPreviewImagesToStoryboard';

const input = { targetId: 'board', primaryUrl: 'first', images: ['first', 'second', 'third'], isMultiImage: true };
describe('预览分镜顺序命令', () => {
    it('单图使用 2x2，不弹多图确认', async () => {
        const split = vi.fn(async () => {}), confirm = vi.fn(() => true), current = () => true;
        await sendPreviewImagesToStoryboard({ ...input, isMultiImage: false }, { split, confirm, current });
        expect(confirm).not.toHaveBeenCalled(); expect(split).toHaveBeenCalledWith('board', 'first', { rows: 2, cols: 2 }, current);
    });
    it('确认多图后逐张等待，不并行覆盖分镜内容', async () => {
        const seen: string[] = []; let release!: () => void;
        const split = vi.fn(async (_id: string, url: string) => { seen.push(url); if (url === 'first') await new Promise<void>(r => { release = r; }); });
        const running = sendPreviewImagesToStoryboard(input, { current: () => true, confirm: () => true, split });
        expect(seen).toEqual(['first']); release(); await running;
        expect(seen).toEqual(input.images); expect(split.mock.calls).toHaveLength(3);
    });
    it('取消多图确认仍按原网格拆主图，不视为取消任务', async () => {
        const split = vi.fn(async () => {}), current = () => true;
        await sendPreviewImagesToStoryboard({ ...input, images: ['1', '2', '3', '4', '5'] }, { current, confirm: () => false, split });
        expect(split).toHaveBeenCalledWith('board', 'first', { rows: 2, cols: 3 }, current);
    });
    it('确认后失效和首张完成后失效都阻止后续拆图', async () => {
        let alive = true; const split = vi.fn(async () => { alive = false; });
        await sendPreviewImagesToStoryboard(input, { current: () => alive, confirm: () => true, split });
        expect(split).toHaveBeenCalledOnce(); split.mockClear(); alive = true;
        await sendPreviewImagesToStoryboard(input, { current: () => alive, confirm: () => { alive = false; return false; }, split });
        expect(split).not.toHaveBeenCalled();
    });
    it('拆图失败向调用方传播，停止后续图片', async () => {
        const split = vi.fn(async () => { throw Error('拆图失败'); });
        await expect(sendPreviewImagesToStoryboard(input, { current: () => true, confirm: () => true, split })).rejects.toThrow('拆图失败');
        expect(split).toHaveBeenCalledOnce();
    });
});

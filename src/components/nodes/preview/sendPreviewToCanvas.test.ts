import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { CanvasNode } from '../../../types';
import { sendPreviewToCanvas } from './sendPreviewToCanvas';
import { createPreviewActionScope } from './previewActionScope';
import { createGenerationDocumentSession } from '../../../app/generation/generationDocumentSession';

const io = vi.hoisted(() => ({ image: vi.fn(), video: vi.fn() }));
vi.mock('../../../utils/inputImageCanvasDrop', () => ({ resolveUrlForInputImageCanvas: io.image, buildGenNodeVideoDrop: io.video,
    defaultCanvasNodeSizeForMediaDrop: () => ({ width: 400, height: 240 }) }));
vi.mock('../../../utils/canvasStorageMode', () => ({ isCanvasLocalCacheMode: () => false, isTauriAssetProtocolUrl: () => false }));

function fixture() {
    const node: CanvasNode = { id: 'preview', type: 'preview', x: 10, y: 20, width: 300, height: 200, content: 'original' };
    let nodes = [node];
    const document = createGenerationDocumentSession(); document.replace('A', false);
    const scope = createPreviewActionScope(() => ({ node, nodes, document, setNodes: update => { nodes = typeof update === 'function' ? update(nodes) : update; } }));
    const input = { node, isMultiImage: false, referencedPreviewIndex: 0, previewMjImages: ['one.png', 'two.png'],
        allPreviewImages: ['one.png', 'two.png'], primaryPreviewUrl: 'one.png', generateId: () => 'sent' };
    return { input, scope, document, read: () => nodes, replace(next: CanvasNode[]) { nodes = next; scope.observe(nodes); } };
}
beforeEach(() => { vi.clearAllMocks(); io.image.mockResolvedValue({ content: 'resolved.png', settings: { _assetId: 'asset' } }); });
describe('预览发送命令', () => {
    it('多图发送当前引用并保留素材 ID 和画布位置', async () => {
        const f = fixture(); f.input.isMultiImage = true; f.input.referencedPreviewIndex = 1;
        f.input.node._previewMjAssetIds = ['first', 'second'];
        const action = f.scope.begin(); try { await sendPreviewToCanvas(f.input, action); } finally { action.finish(); }
        expect(io.image).toHaveBeenCalledWith('two.png', { assetId: 'second', sourceNode: undefined });
        expect(f.read()[1]).toMatchObject({ id: 'sent', x: 410, y: 20, width: 280, content: 'resolved.png', _contentAssetId: 'asset' });
    });
    it('OSS 拼接直接发布完整拼接关联，不调用普通图片解析', async () => {
        const f = fixture(); f.input.node.settings = { _isStoryboardMosaic: true, _ossUrlOnlyMode: true,
            _stitchedFullUrl: 'https://example.com/full.png', _stitchedPreviewUrl: 'https://example.com/thumb.png' };
        const action = f.scope.begin(); try { await sendPreviewToCanvas(f.input, action); } finally { action.finish(); }
        expect(io.image).not.toHaveBeenCalled();
        expect(f.read()[1]).toMatchObject({ width: 320, height: 280, content: 'https://example.com/thumb.png' });
    });
    it('上游视频沿用视频解析尺寸、海报与名称', async () => {
        const f = fixture(); f.input.node.previewType = 'video';
        io.video.mockResolvedValue({ mediaType: 'video', content: 'clip.mp4', settings: {}, nodeName: '视频', videoPosterUrl: 'poster.png' });
        const action = f.scope.begin(); try { await sendPreviewToCanvas({ ...f.input, upstreamGen: { ...f.input.node, type: 'gen-video' } }, action); } finally { action.finish(); }
        expect(f.read()[1]).toMatchObject({ width: 400, height: 240, nodeName: '视频', videoPosterUrl: 'poster.png' });
    });
    it('解析期间切项目或删除重建，迟到结果均不能追加', async () => {
        for (const change of ['project', 'recreate']) {
            const f = fixture(); let resolve!: (value: { content: string; settings: object }) => void;
            io.image.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
            const action = f.scope.begin(); const running = sendPreviewToCanvas(f.input, action);
            await vi.waitFor(() => expect(resolve).toBeDefined());
            if (change === 'project') f.document.replace('B', false);
            else { f.replace([]); f.replace([{ ...f.input.node }]); }
            resolve({ content: 'late.png', settings: {} }); await running; action.finish();
            expect(f.read()).toHaveLength(1);
        }
    });
    it('空 URL 与无解析结果不发布，异常向调用方传播', async () => {
        const f = fixture(), action = f.scope.begin();
        await sendPreviewToCanvas({ ...f.input, primaryPreviewUrl: null }, action);
        expect(io.image).not.toHaveBeenCalled();
        io.image.mockResolvedValueOnce(null); await sendPreviewToCanvas(f.input, action);
        io.image.mockRejectedValueOnce(new Error('解析失败'));
        await expect(sendPreviewToCanvas(f.input, action)).rejects.toThrow('解析失败');
        action.finish(); expect(f.read()).toHaveLength(1);
    });
});

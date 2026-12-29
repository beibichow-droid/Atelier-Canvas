import type { CanvasNode } from '../../types';
import { addToast, removeToast, toastError, toastSuccess } from '../../utils/toastStore';
import { encodeDoodleExport } from './doodleExportRaster';
import type { DoodleExportServices } from './doodleExportTypes';

export const browserDoodleExportServices: DoodleExportServices = {
    encode: encodeDoodleExport,
    async prepare(blob, request, id, current) {
        const [{ persistDoodleBlobToInputImageNode }, { unregisterDisplayUrlMappings }] = await Promise.all([
            import('../../utils/doodleInputImageExport'), import('../../utils/helpers'),
        ]);
        if (!current()) throw new DOMException('涂鸦导出已取消', 'AbortError');
        // Reuse the existing OSS/local pipeline, but its placeholder stays private until ready.
        let staged = [{ id, type: 'input-image', settings: {} }] as CanvasNode[];
        let disposed = false;
        const dispose = () => {
            if (disposed) return; disposed = true;
            const content = staged[0]?.content;
            if (content?.startsWith('blob:')) { unregisterDisplayUrlMappings(content); URL.revokeObjectURL(content); }
        };
        try {
            await persistDoodleBlobToInputImageNode({ blob, nodeId: id, wPx: request.width, hPx: request.height,
                setNodes: update => { staged = typeof update === 'function' ? update(staged) : update; },
                assetId: `doodle_board_${id}`, ossFileName: `doodle_board_${id}.png`, sourceLabel: 'file://doodle-board', isCurrent: current });
            if (!current()) throw new DOMException('涂鸦导出已取消', 'AbortError');
            const node = staged[0];
            if (!node.content) throw new Error('涂鸦图片未生成可用内容');
            return { content: node.content, width: node.width, height: node.height, settings: node.settings || {}, assetId: node._contentAssetId, dispose };
        } catch (error) { dispose(); throw error; }
    },
    loading() { const id = addToast({ type: 'loading', message: '正在导出涂鸦画板…' }); return () => removeToast(id); },
    success() { toastSuccess('已创建画板图片节点'); },
    error(error) { console.error('[DoodleExport]', error); toastError('导出涂鸦画板失败，请重试'); },
};

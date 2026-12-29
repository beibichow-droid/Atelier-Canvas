import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { contentStore } from '../../utils/contentStore';

export async function placeRetouchedImage(options: {
    source: CanvasNode;
    dataUrl: string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: (id: string | null) => void;
    generateId?: () => string;
}): Promise<void> {
    const { source, dataUrl, setNodes, setSelectedNodeId, generateId } = options;
    if (!setNodes || !generateId) throw new Error('画布还不能接收新节点');
    await contentStore.init();
    const content = await contentStore.storeImageUrlAsRef(dataUrl);
    const base = source.nodeName?.trim() && source.nodeName.trim() !== '未命名节点'
        ? source.nodeName.trim()
        : '图片';
    const id = generateId();
    const node: CanvasNode = {
        id,
        type: 'input-image',
        nodeName: `${base}_人像精修`,
        x: source.x + source.width + 24,
        y: source.y,
        width: source.width,
        height: source.height,
        content,
        prompt: '',
        settings: {},
    };
    setNodes((prev) => [...prev, node]);
    setSelectedNodeId?.(id);
}

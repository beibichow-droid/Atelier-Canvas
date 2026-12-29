import type { CanvasNode, Connection } from '../../types';
import { createNode } from '../../utils/nodeFactory';

/** 与画布图片节点顶栏 HD 按钮相同的默认值（InputImageNode.ensureHdUpscaleLinked）。 */
const IMAGE_UPSCALE_SETTINGS: Record<string, unknown> = {
    superResMode: 'image',
    topazProvider: 'Topazlabs',
    topazModel: 'Standard V2',
    topazFactor: 2,
    topazFormat: 'jpeg',
};

export type HdUpscaleLink =
    | { kind: 'existing'; nodeId: string; patch: Partial<CanvasNode> }
    | { kind: 'created'; node: CanvasNode; connection: Connection };

/**
 * 画布「高清放大」：源图已连着图片增强节点就复用它（切回图片模式），否则在右侧新建一个并连线。
 * 纯函数，调用方负责写入节点和连线、选中并定位，用户在节点上选 Topazlabs / SeedVR2 / 即梦后生成。
 */
export function planHdUpscaleLink(source: CanvasNode, nodes: readonly CanvasNode[], connections: readonly Connection[], generateId: () => string): HdUpscaleLink {
    const existing = connections.find(edge => edge.from === source.id && (!edge.inputType || edge.inputType === 'default')
        && nodes.find(node => node.id === edge.to)?.type === 'topaz-upscale');
    if (existing) {
        const target = nodes.find(node => node.id === existing.to);
        const hasResult = Boolean(String(target?.content || '').trim());
        return {
            kind: 'existing', nodeId: existing.to,
            patch: { nodeName: '图片增强', settings: { ...(target?.settings || {}), ...IMAGE_UPSCALE_SETTINGS } as CanvasNode['settings'], ...(hasResult ? {} : { width: 250, height: 250 }) },
        };
    }
    const id = generateId();
    const node = createNode(id, 'topaz-upscale', source.x + (source.width || 300) + 88, source.y, '图片增强', IMAGE_UPSCALE_SETTINGS, [...nodes]);
    node.width = 250;
    node.height = 250;
    return { kind: 'created', node, connection: { id: generateId(), from: source.id, to: id } };
}

/** 只有图片类节点能接图片增强。 */
export function isUpscalableNode(node: CanvasNode | undefined): node is CanvasNode {
    if (!node) return false;
    const media = String(node.settings?.mediaType || '');
    return (node.type === 'input-image' && media !== 'video' && media !== 'audio') || node.type === 'gen-image';
}

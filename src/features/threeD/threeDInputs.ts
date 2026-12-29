import type { CanvasNode, Connection } from '../../types';
import { buildThreeDGenerationRequest } from './threeDModel';

export function buildThreeDNodeRequest(node: CanvasNode, connections: Connection[], nodes: CanvasNode[]) {
    return buildThreeDGenerationRequest({
        nodeId: node.id,
        prompt: node.prompt,
        settings: node.settings,
        imageUrls: collectThreeDInputImages(node.id, connections, nodes),
        textContents: collectThreeDInputTexts(node.id, connections, nodes),
    });
}

export function collectThreeDInputImages(
    nodeId: string,
    connections: Connection[],
    nodes: CanvasNode[],
): string[] {
    const index = new Map(nodes.map((node) => [node.id, node]));
    const urls: string[] = [];
    for (const connection of connections.filter((item) => item.to === nodeId)) {
        const from = index.get(connection.from);
        if (!from) continue;
        const content = typeof from.content === 'string' ? from.content.trim() : '';
        if (!content) continue;
        if (
            from.type === 'input-image' ||
            from.type === 'gen-image' ||
            from.type === 'preview' ||
            from.type === 'fal-rembg' ||
            from.type === 'topaz-upscale' ||
            from.type === 'jimeng-super-resolution' ||
            from.type === 'virtual-try-on'
        ) {
            urls.push(content);
        }
    }
    return urls;
}

export function collectThreeDInputTexts(
    nodeId: string,
    connections: Connection[],
    nodes: CanvasNode[],
): string[] {
    const index = new Map(nodes.map((node) => [node.id, node]));
    const texts: string[] = [];
    for (const connection of connections.filter((item) => item.to === nodeId)) {
        const from = index.get(connection.from);
        if (!from || from.type !== 'text-node') continue;
        const text = (from.prompt || from.content || '').trim();
        if (text) texts.push(text);
    }
    return texts;
}

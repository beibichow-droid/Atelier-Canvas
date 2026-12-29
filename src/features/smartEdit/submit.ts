import type { CanvasNode } from '../../types';
import {
    getCompactGenViewportResizePatch,
    parseCompactGenViewportRatio,
} from '../../components/nodes/genImageVideo/utils/compactPreviewUtils';
import { requestCompactGenPromptAutoOpen } from '../../utils/compactGenPromptAutoOpen';
import { createNode } from '../../utils/nodeFactory';
import { saveAnnotationAsDownstreamGenImage } from '../../utils/imageAnnotationSave';
import { getSmartEditDocumentLease, type SmartEditDocumentLease } from './canvasLease';
import { compositeSmartEditImage } from './composite';
import { buildSmartEditProtocolPrompt } from './protocol';
import type { SmartEditElement, SmartEditPromptSegment, SmartEditSource } from './types';

function resolveRatioLabel(sourceNode: CanvasNode): string | null {
    const settings = (sourceNode.settings || {}) as Record<string, unknown>;
    const fromSettings = typeof settings.ratio === 'string' ? settings.ratio.trim() : '';
    if (fromSettings && fromSettings.toLowerCase() !== 'auto' && fromSettings !== '自适应') {
        if (parseCompactGenViewportRatio(fromSettings)) return fromSettings;
    }
    return null;
}

/** 有笔迹时先保存合成图，再连接下游绘画节点；不自动发送。 */
export async function submitSmartEdit(params: {
    source: SmartEditSource;
    elements: SmartEditElement[];
    segments: SmartEditPromptSegment[];
    modelId?: string;
    resolution?: string;
    sourceWidth: number;
    sourceHeight: number;
    documentLease?: SmartEditDocumentLease;
}): Promise<CanvasNode> {
    const lease = params.documentLease || getSmartEditDocumentLease();
    if (!lease) throw new Error('画布尚未就绪，请稍后再试');
    const nodes = lease.getNodes();
    const sourceNode = nodes.find((node) => node.id === params.source.nodeId);
    if (!sourceNode) throw new Error('原图节点已不存在');

    const prompt = buildSmartEditProtocolPrompt({
        segments: params.segments,
        elements: params.elements,
        sourceWidth: params.sourceWidth,
        sourceHeight: params.sourceHeight,
    }).trim();
    if (!prompt) throw new Error('请先填写改图说明或添加标记');

    if (params.elements.some((element) => element.type !== 'marker')) {
        const blob = await compositeSmartEditImage({
            imageUrl: params.source.imageUrl,
            elements: params.elements,
            sourceWidth: params.sourceWidth,
            sourceHeight: params.sourceHeight,
        });
        const { genNode } = await saveAnnotationAsDownstreamGenImage({
            blob,
            // 智能改图笔迹已烧录到图片，普通标注编辑器从空图层继续编辑。
            annotationDocument: { version: 1, sourceWidth: params.sourceWidth, sourceHeight: params.sourceHeight, elements: [] },
            sourceNode,
            nodes,
            connections: lease.getConnections(),
            generateId: lease.generateId,
            setNodes: lease.setNodes,
            setConnections: lease.setConnections,
            setSelectedNodeId: lease.setSelectedNodeId,
            prompt,
            modelId: params.modelId,
            resolution: params.resolution,
            annotatedNodeName: '智能改图标注',
            isolatedSettings: { smartEditMode: true },
            openPrompt: !params.documentLease,
        });
        return genNode;
    }

    const genNodeId = lease.generateId();
    const outbound = lease.getConnections().filter((connection) => connection.from === sourceNode.id).length;
    const genNode = createNode(
        genNodeId,
        'gen-image',
        sourceNode.x + sourceNode.width + 80,
        sourceNode.y + outbound * 48,
        undefined,
        params.modelId ? { model: params.modelId } : undefined,
        nodes,
    );
    genNode.prompt = prompt;
    genNode.settings = {
        ...(genNode.settings || {}),
        ...(params.modelId ? { model: params.modelId } : {}),
        ...(params.resolution ? { resolution: params.resolution } : {}),
        smartEditMode: true,
    };
    const ratioLabel = resolveRatioLabel(sourceNode);
    if (ratioLabel) {
        genNode.settings = { ...(genNode.settings || {}), ratio: ratioLabel };
        const ratioPatch = getCompactGenViewportResizePatch(genNode, ratioLabel);
        if (ratioPatch) {
            genNode.x = ratioPatch.x;
            genNode.y = ratioPatch.y;
            genNode.width = ratioPatch.width;
            genNode.height = ratioPatch.height;
        }
    }

    lease.setNodes((current) => [...current, genNode]);
    lease.setConnections((current) => [
        ...current,
        { id: lease.generateId(), from: sourceNode.id, to: genNodeId },
    ]);
    if (!params.documentLease) requestCompactGenPromptAutoOpen(genNodeId);
    lease.setSelectedNodeId?.(genNodeId);
    return genNode;
}

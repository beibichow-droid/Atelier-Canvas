import { useCallback, useRef, useState } from 'react';
import type { CanvasNode } from '../../../types';
import type { InputImageNodeProps } from '../inputImage/inputImageNodeTypes';
import { getResolutionsForModel } from '../../../config/api.constants';
import { captureRefreshCanvasWrites } from '../../../app/generation/generationDocumentCanvasWrites';
import { loadCanvasNodeDefaultSettings } from '../../../app/canvasNodes/canvasNodeCreationPolicy';
import { placeLayerSplitBlobs } from '../../../services/layerSplitApi';
import { applyFusionSnapshot, composeFusionBoard, fusionMemberRefForDownstream, publishFusionSnapshot } from '../../../services/imageFusionBoard';
import { buildFusionPrompt, canRunFusion, readFusionBoard, type FusionBoard } from '../../../utils/imageFusionBoard';
import { createNode } from '../../../utils/nodeFactory';
import { showAppToast } from '../../../utils/appToastBridge';

/** 绘画节点最多带的参考图：画板构图 1 张 + 原图若干 */
const FUSION_MAX_REFS = 6;

type Options = Pick<InputImageNodeProps, 'documentSession' | 'setNodes' | 'setConnections' | 'setSelectedNodeId' | 'setSelectedNodeIds'> & {
    node: CanvasNode; generateId: () => string;
};

/**
 * 多图融合（参考即梦：提交的是一张冻结的画板快照，比例由画板决定，档位 2K）：
 * 在画板右侧建一个绘画节点并连线、选中它，由用户在绘画节点里选模型后自己发送。
 * 连线带过去的第一张参考图是画板快照（含标注），节点 referenceImages 里是各图层原图；比例用自适应。
 */
export function useFusionRun({ node, documentSession, setNodes, setConnections, setSelectedNodeId, setSelectedNodeIds, generateId }: Options) {
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);

    const fuse = useCallback(async (board: FusionBoard) => {
        const gate = canRunFusion(board, { busy: inFlight.current });
        if (!gate.ok) { showAppToast('warning', gate.reason); return; }
        if (!setNodes || !setConnections) return;
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        const snapshot = structuredClone(board);
        const refs = snapshot.members.filter(member => member.visible !== false).reverse().slice(0, FUSION_MAX_REFS - 1);
        inFlight.current = true; setBusy(true);
        try {
            // 冻结这一刻的画板快照写成画板输出；各图层原图转成参考图条能显示的地址
            // OSS 模式下按当前画板内容上传一张新快照；内容没变过就复用上次的，不重复上传
            const [snapshotPatch, refImages] = await Promise.all([
                publishFusionSnapshot(snapshot, { upload: true }), Promise.all(refs.map(fusionMemberRefForDownstream))]);
            if (!writes.isCurrent()) return;
            const genId = generateId();
            writes.setNodes(previous => {
                const owner = previous.find(item => item.id === node.id);
                if (!owner) return previous;
                const gen = createNode(genId, 'gen-image', owner.x + owner.width + 80, owner.y, '融合结果',
                    loadCanvasNodeDefaultSettings('gen-image'), previous);
                // 多次融合：新节点依次往下排，不叠在上一个融合结果上
                const overlaps = (y: number) => previous.some(item => item.id !== owner.id
                    && item.x < gen.x + gen.width && item.x + item.width > gen.x && item.y < y + gen.height && item.y + item.height > y);
                while (overlaps(gen.y)) {
                    const below = previous.filter(item => item.x < gen.x + gen.width && item.x + item.width > gen.x
                        && item.y < gen.y + gen.height && item.y + item.height > gen.y);
                    gen.y = Math.max(...below.map(item => item.y + item.height)) + 40;
                }
                const model = String(gen.settings?.model || '');
                gen.prompt = buildFusionPrompt(snapshot.prompt || '', refs, snapshot.annotations.length > 0);
                gen.settings = { ...gen.settings, ratio: 'Auto',
                    ...(getResolutionsForModel(model).includes('2K') ? { resolution: '2K' } : {}),
                    referenceImages: refImages, imageFusionSourceId: node.id };
                const saved = readFusionBoard(owner);
                return [...previous.map(item => item.id === node.id && saved?.members === snapshot.members
                    ? applyFusionSnapshot(item, snapshotPatch) : item), gen];
            });
            setConnections(previous => [...previous, { id: generateId(), from: node.id, to: genId }]);
            // 选中绘画节点，用户在它的面板里选模型、确认后再发送
            setSelectedNodeId?.(genId); setSelectedNodeIds?.(new Set([genId]));
        } catch (error) { showAppToast('error', error instanceof Error ? error.message : '融合失败'); }
        finally { inFlight.current = false; setBusy(false); }
    }, [documentSession, generateId, node.id, setConnections, setNodes, setSelectedNodeId, setSelectedNodeIds]);

    const merge = useCallback(async (board: FusionBoard) => {
        const gate = canRunFusion({ ...board, mode: 'merge' }, { busy: inFlight.current });
        if (!gate.ok) { showAppToast('warning', gate.reason); return; }
        if (!setNodes) return;
        const writes = captureRefreshCanvasWrites(setNodes, documentSession), snapshot = structuredClone(board);
        inFlight.current = true; setBusy(true);
        try {
            const result = await composeFusionBoard(snapshot, { annotations: true });
            const mergedId = generateId();
            await placeLayerSplitBlobs({ blobs: [result.blob], sourceNode: node, setNodes: writes.setNodes,
                generateId: () => mergedId, names: [`${node.nodeName || '图层编辑'}_合并`] });
            if (writes.isCurrent()) setConnections?.(previous => [...previous, { id: generateId(), from: node.id, to: mergedId }]);
            showAppToast('success', '已合并为新图片，画板仍可继续编辑');
        } catch (error) { showAppToast('error', error instanceof Error ? error.message : '合并失败'); }
        finally { inFlight.current = false; setBusy(false); }
    }, [documentSession, generateId, node, setConnections, setNodes]);

    return { busy, fuse, merge };
}

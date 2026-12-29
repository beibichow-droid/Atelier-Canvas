import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';
import { bindCanvasDocumentIdentity, commitCanvasNodes } from '../nodeCommands/useCanvasDocumentState';
import type { GenerationNodeWrites } from './generationNodeWriteTypes';

/** 文档 writer 保留提交回执；先套身份闸门，切项目后不按同 ID 追加预览。 */
export function publishGenerationChartPreview(params: {
    preview: CanvasNode; connection: Connection; writes: GenerationNodeWrites;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
}): void {
    const { preview, connection, writes, setNodes, setConnections } = params;
    if (!writes.isCurrent()) return;
    writes.claimTarget(preview.id);
    const documentWriter = bindCanvasDocumentIdentity(setNodes, writes.isCurrent);
    const reduce = (previous: CanvasNode[]) => !writes.isCurrent(previous)
        ? { nodes: previous, result: false }
        : { nodes: [...previous, preview], result: true };
    const connect = writes.guardSetter(setConnections);
    const receive = (applied: boolean) => { if (applied && writes.isCurrent()) connect(previous => [...previous, connection]); };
    if (commitCanvasNodes(documentWriter, reduce, receive)) return;
    // 独立旧调用方只有普通 setter 时保留原来的追加语义，不假报已提交。
    writes.setNodes(previous => reduce(previous).nodes);
    receive(writes.isCurrent());
}

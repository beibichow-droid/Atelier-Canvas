import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../../types';
import { createNode } from '../../../utils/nodeFactory';

type Request = { source: CanvasNode; nodes: CanvasNode[]; historyId: string; startedAt: number; region: boolean;
    modelId: string; modelName: string; prompt: string; rawPrompt: string; ratio: string; resolution: string };
/** Build all fallible IDs/node defaults before scheduling any document write. */
export function createEditImageStartPlan(r: Request, generateId: () => string, makeNode: typeof createNode = createNode) {
    const history: HistoryItem = { id: r.historyId, url: '', type: 'image', prompt: r.prompt,
        time: new Date(r.startedAt).toLocaleTimeString(), status: 'generating', progress: 5,
        modelName: r.modelName, sourceNodeId: r.source.id, startTime: r.startedAt };
    let preview: (CanvasNode & { _expandPending: boolean; _expandTaskStartTime: number }) | null = null;
    let connection: Connection | null = null;
    if (!r.region) {
        const id = generateId();
        preview = { ...makeNode(id, 'preview', r.source.x + r.source.width + 80, r.source.y, '改图结果', {
            editImageModelId: r.modelId, editImageModelName: r.modelName, editImagePrompt: r.rawPrompt,
            editImageRatio: r.ratio, editImageResolution: r.resolution,
        }, r.nodes), _expandPending: true, _expandTaskStartTime: r.startedAt };
        connection = { id: generateId(), from: r.source.id, to: id };
    }
    return { history, preview, connection };
}
export function publishEditImageStart(plan: ReturnType<typeof createEditImageStartPlan>, p: {
    valid: () => boolean; keepAllHistory: boolean;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>; setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
}) {
    if (!p.valid()) return;
    p.setHistory?.(previous => !p.valid() ? previous : [plan.history, ...(p.keepAllHistory ? previous : previous.slice(0, 99))]);
    if (plan.preview) p.setNodes(previous => p.valid() ? [...previous, plan.preview!] : previous);
    if (plan.connection) p.setConnections(previous => p.valid() ? [...previous, plan.connection!] : previous);
}

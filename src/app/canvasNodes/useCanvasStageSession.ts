import { useCallback, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { useGenerationDocumentToken } from '../generation/useGenerationDocumentToken';
import { resetCanvasInteracting, setCanvasPanning, setCanvasZooming } from '../../utils/canvasDragState';
import { canvasViewCenteredOnWorld } from '../../utils/canvasRenderScale';

export type CanvasStageSessionOptions<T> = {
    document: GenerationDocumentSession; nodes: CanvasNode[]; nodesRef: MutableRefObject<CanvasNode[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    nodeIdRef: MutableRefObject<string | null>; justClosedRef: MutableRefObject<boolean>;
    cancelFocus: () => void;
    viewportSize: Parameters<typeof canvasViewCenteredOnWorld>[3];
    commitView: (view: ReturnType<typeof canvasViewCenteredOnWorld>) => void;
    /** 承载该全屏编辑器的节点类型、存档字段与打开事件 */
    nodeType: string;
    settingKey: string;
    openEvent: string;
    parse: (raw: unknown) => T | null;
};
const resetInteraction = () => { resetCanvasInteracting(); setCanvasPanning(false); setCanvasZooming(false); };

/** 画布节点 ↔ 全屏编辑器会话：打开、关闭回到节点、按节点缓存并回写存档。 */
export function useCanvasStageSession<T>({ document, nodes, nodesRef, setNodes, nodeIdRef, justClosedRef, cancelFocus, viewportSize, commitView,
    nodeType, settingKey, openEvent, parse }: CanvasStageSessionOptions<T>) {
    const [open, setOpen] = useState(false);
    const [nodeId, setNodeId] = useState<string | null>(null);
    const cache = useRef(new Map<string, T>());
    const [entryToken, setEntryToken] = useState({});
    const entryRef = useRef(entryToken);
    const token = useGenerationDocumentToken(document);
    const lease = useMemo(() => document.lease(), [document, token, nodeId, open]);
    const isHost = useCallback((node: CanvasNode | undefined) => node?.type === nodeType, [nodeType]);
    useLayoutEffect(() => {
        const clear = () => { entryRef.current = {}; cache.current.clear(); nodeIdRef.current = null; justClosedRef.current = false; };
        const unsubscribe = document.subscribe(() => { clear(); setNodeId(null); setOpen(false); });
        return () => { unsubscribe(); clear(); };
    }, [document, nodeIdRef, justClosedRef]);
    const initialDocument = useMemo(() => {
        if (!nodeId) return null;
        const node = nodes.find(n => n.id === nodeId && isHost(n));
        return node ? cache.current.get(nodeId) ?? parse(node.settings?.[settingKey]) : null;
    }, [nodeId, nodes, open, token, isHost, parse, settingKey]);
    const handleDocumentChange = useCallback((value: T) => {
        if (entryRef.current !== entryToken || !nodeId || !open || nodeIdRef.current !== nodeId || !lease.isCurrent() ||
            !nodesRef.current.some(n => n.id === nodeId && isHost(n))) return;
        cache.current.set(nodeId, value);
        setNodes(prev => !lease.isCurrent() ? prev : prev.map(node => node.id === nodeId && isHost(node)
            ? { ...node, settings: { ...node.settings, [settingKey]: value } } : node));
    }, [nodeId, open, lease, nodeIdRef, nodesRef, setNodes, entryToken, isHost, settingKey]);
    const openForNode = useCallback((id: string) => {
        const node = nodesRef.current.find(n => n.id === id && isHost(n));
        if (!node) return false;
        entryRef.current = {}; setEntryToken(entryRef.current);
        cancelFocus(); resetInteraction();
        const persisted = parse(node.settings?.[settingKey]);
        if (persisted) cache.current.set(id, persisted);
        nodeIdRef.current = id; setNodeId(id); setOpen(true);
        return true;
    }, [cancelFocus, nodesRef, nodeIdRef, isHost, parse, settingKey]);
    useLayoutEffect(() => {
        const onOpen = (event: Event) => {
            const targetId = String((event as CustomEvent<{ nodeId?: string }>).detail?.nodeId || '').trim();
            if (!targetId) return;
            if (openForNode(targetId)) return;
            // 新建节点在下一次提交后才进入 nodesRef，短暂重试。
            let tries = 0;
            const timer = window.setInterval(() => {
                tries += 1;
                if (openForNode(targetId) || tries >= 12) window.clearInterval(timer);
            }, 50);
        };
        window.addEventListener(openEvent, onOpen);
        return () => window.removeEventListener(openEvent, onOpen);
    }, [openForNode, openEvent]);
    const openDetached = useCallback(() => {
        entryRef.current = {}; setEntryToken(entryRef.current);
        cancelFocus(); resetInteraction(); nodeIdRef.current = null; setNodeId(null); setOpen(true);
    }, [cancelFocus, nodeIdRef]);
    const close = useCallback(() => {
        entryRef.current = {};
        const node = nodesRef.current.find(n => n.id === nodeIdRef.current);
        if (node) commitView(canvasViewCenteredOnWorld(node.x + node.width / 2, node.y + node.height / 2, 0.56, viewportSize));
        resetInteraction(); justClosedRef.current = true;
        setOpen(false); nodeIdRef.current = null; setNodeId(null);
    }, [nodesRef, nodeIdRef, commitView, viewportSize, justClosedRef]);
    return { open, setOpen, nodeId, initialDocument, handleDocumentChange, openForNode, openDetached, close };
}

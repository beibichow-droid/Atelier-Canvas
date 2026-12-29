import { useCallback, useLayoutEffect, useRef } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { CanvasPickSession, ReferencePickMode, StoryboardPick } from './canvasPickSession';
import { applyStoryboardCanvasPick, canConnectPickedReference, togglePickedReference, hasCanvasPickTarget } from './canvasPickUpdates';
import { isValidCanvasReferencePickSource, isValidStoryboardCanvasPickSource, getStoryboardCanvasPickImageUrl } from '../../utils/compactRefCanvasPick';

type Ports = {
    session: CanvasPickSession;
    document: GenerationDocumentSession;
    nodes: CanvasNode[];
    connections: Connection[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    canvasRef: RefObject<HTMLDivElement>;
    focusEditActive: boolean;
    dismissFocusEdit: () => void;
    selectNode: Dispatch<SetStateAction<string | null>>;
    resumePrompt: Dispatch<SetStateAction<{ genNodeId: string; t: number } | null>>;
    generateId: () => string;
};
export function useCanvasReferencePicking(ports: Ports) {
    const latest = useRef(ports); latest.current = ports;
    const mounted = useRef(false);
    const lifetime = useRef({});
    const { session, document: documentSession } = ports;
    useLayoutEffect(() => {
        mounted.current = true;
        lifetime.current = {};
        const off = documentSession.subscribe(() => session.cancel());
        return () => { mounted.current = false; lifetime.current = {}; off(); session.cancel(); };
    }, [session, documentSession]);
    useLayoutEffect(() => {
        const pick = session.getSnapshot();
        if (pick && !hasCanvasPickTarget(ports.nodes, pick)) session.cancel();
    }, [ports.nodes, session]);

    const finishCompactRefCanvasPick = useCallback(() => {
        const p = latest.current, pick = p.session.getSnapshot();
        if (!mounted.current || pick?.kind !== 'reference') return;
        if (!p.session.consume(pick) || !p.document.current().ready || !hasCanvasPickTarget(p.nodes, pick)) return;
        p.selectNode(pick.targetId);
        p.resumePrompt({ genNodeId: pick.targetId, t: Date.now() });
    }, []);
    const startCompactRefCanvasPick = useCallback((targetId: string, mode: ReferencePickMode = 'default') => {
        const p = latest.current;
        if (!mounted.current || !p.document.current().ready) return;
        if (!p.nodes.some(node => node.id === targetId)) return;
        p.dismissFocusEdit();
        p.session.startReference(targetId, mode);
    }, []);
    const startStoryboardShotCanvasPick = useCallback((boardNodeId: string, shotId: string, pickKind: StoryboardPick['pickKind'] = 'ref') => {
        const p = latest.current, target = { boardNodeId, shotId, pickKind };
        if (!mounted.current || !p.document.current().ready || !hasCanvasPickTarget(p.nodes, { kind: 'storyboard', target })) return;
        p.dismissFocusEdit();
        p.session.startStoryboard(target);
    }, []);
    const finalizeCompactRefCanvasPick = useCallback((sourceId: string) => {
        const p = latest.current, pick = p.session.getSnapshot(), lease = p.document.lease();
        if (!mounted.current || !lease.isCurrent() || pick?.kind !== 'reference') return;
        const source = p.nodes.find(node => node.id === sourceId), target = p.nodes.find(node => node.id === pick.targetId);
        if (pick.inputType === 'default') {
            if (!source || !isValidCanvasReferencePickSource(source, target)) return;
        } else {
            if (!canConnectPickedReference(p.nodes, p.connections, sourceId, pick.targetId, pick.inputType)) return;
        }
        const id = p.generateId();
        const origin = lifetime.current;
        p.setConnections(previous => mounted.current && lifetime.current === origin && lease.isCurrent()
            ? togglePickedReference(previous, latest.current.nodes, sourceId, pick.targetId, pick.inputType, id) : previous);
    }, []);
    const finalizeStoryboardShotCanvasPick = useCallback((sourceId: string) => {
        const p = latest.current, pick = p.session.getSnapshot(), lease = p.document.lease();
        if (!mounted.current || !lease.isCurrent() || pick?.kind !== 'storyboard') return;
        const source = p.nodes.find(node => node.id === sourceId);
        if (!source || !isValidStoryboardCanvasPickSource(source) || !getStoryboardCanvasPickImageUrl(source)) return;
        if (!p.session.consume(pick)) return;
        const origin = lifetime.current;
        p.setNodes(previous => mounted.current && lifetime.current === origin && lease.isCurrent()
            ? applyStoryboardCanvasPick(previous, pick.target, sourceId) : previous);
    }, []);
    useLayoutEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const p = latest.current;
            if (event.key !== 'Escape' || (!p.session.getSnapshot() && !p.focusEditActive)) return;
            if (p.session.getSnapshot()?.kind === 'reference') return;
            p.session.cancel();
            p.dismissFocusEdit();
        };
        const onContextMenu = (event: MouseEvent) => {
            const p = latest.current;
            if (p.session.getSnapshot()?.kind !== 'reference' || !(event.target instanceof Node) || !p.canvasRef.current?.contains(event.target)) return;
            event.preventDefault(); event.stopPropagation();
        };
        window.addEventListener('keydown', onKey);
        document.addEventListener('contextmenu', onContextMenu, true);
        return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('contextmenu', onContextMenu, true); };
    }, []);
    return { startCompactRefCanvasPick, finishCompactRefCanvasPick, startStoryboardShotCanvasPick, finalizeCompactRefCanvasPick, finalizeStoryboardShotCanvasPick };
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { CANVAS_AGENT_STATE_URL, hasLocalExtensionBridgeHost } from '../../config/extensionBridge';
import { getCachedCanvasClientSize } from '../../utils/canvasRenderScale';
import { getCanvasPanning, getCanvasZooming, isCanvasViewInteracting, isCanvasPanPending, isCanvasPanClassRemovalPending } from '../../utils/canvasDragState';
import { isCanvasReleaseSettling } from '../../utils/canvasReleaseSettle';
import { createCanvasAgentSnapshotReader, type CanvasAgentSnapshotInput } from './canvasAgentSnapshotReader';
import { createCanvasAgentSnapshotPublisher } from './canvasAgentSnapshotPublisher';

interface RefValue<T> { current: T }
export interface CanvasAgentSnapshotBindings {
    nodesRef: RefValue<CanvasNode[]>;
    connectionsRef: RefValue<Connection[]>;
    projectIdRef: RefValue<string | null>;
    viewRef: RefValue<CanvasAgentSnapshotInput['view']>;
    capabilitiesRef: RefValue<CanvasAgentCapabilities>;
    canvasRef: RefObject<HTMLElement>;
    flushStateRef: RefValue<() => void>;
    projectName: string;
    selectedNodeId: string | null;
    selectedNodeIds: CanvasAgentSnapshotInput['selectedNodeIds'];
    visibleApiConfigs: CanvasAgentSnapshotInput['visibleApiConfigs'];
    isDragging: boolean;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    draggingSelectionRef: RefValue<boolean>;
    // Notifications only; snapshots always read the authoritative refs.
    nodes: CanvasNode[];
    connections: Connection[];
}

/** React binds live reads and owns publisher lifetime; the reader/publisher stay testable without React. */
export function useCanvasAgentSnapshots(bindings: CanvasAgentSnapshotBindings) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [reader] = useState(() => createCanvasAgentSnapshotReader());
    const lastPublishedSnapshotRef = useRef<object | null>(null);
    const readSnapshot = useCallback(() => {
        const b = latest.current;
        return reader.read({
            projectId: b.projectIdRef.current, projectName: b.projectName,
            view: b.viewRef.current, canvasSize: getCachedCanvasClientSize(b.canvasRef.current),
            selectedNodeId: b.selectedNodeId, selectedNodeIds: b.selectedNodeIds,
            nodes: b.nodesRef.current, connections: b.connectionsRef.current,
            visibleApiConfigs: b.visibleApiConfigs, capabilities: b.capabilitiesRef.current,
        });
    // Stable identity: always reads latest.current so selection changes never recreate the publisher.
    }, [reader]);
    useEffect(() => {
        if (!hasLocalExtensionBridgeHost()) return;
        lastPublishedSnapshotRef.current = null;
        const publisher = createCanvasAgentSnapshotPublisher({
            isInteracting: () => {
                const b = latest.current;
                return isCanvasViewInteracting() || getCanvasPanning() || getCanvasZooming() ||
                    isCanvasPanPending() || isCanvasPanClassRemovalPending() || isCanvasReleaseSettling() ||
                    b.isDragging || b.draggingSelectionRef.current || !!b.dragNodeId || !!b.resizingNodeId;
            },
            publish: () => {
                const snapshot = readSnapshot();
                if (snapshot === lastPublishedSnapshotRef.current) return;
                lastPublishedSnapshotRef.current = snapshot;
                try {
                    return fetch(CANVAS_AGENT_STATE_URL, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(snapshot),
                    }).catch((error) => {
                        if (lastPublishedSnapshotRef.current === snapshot) lastPublishedSnapshotRef.current = null;
                        throw error;
                    });
                } catch (error) {
                    if (lastPublishedSnapshotRef.current === snapshot) lastPublishedSnapshotRef.current = null;
                    throw error;
                }
            },
            setTimer: (callback, delay) => window.setTimeout(callback, delay),
            clearTimer: (id) => window.clearTimeout(id),
            requestIdle: typeof window.requestIdleCallback === 'function'
                ? (callback, timeout) => window.requestIdleCallback(callback, { timeout }) : undefined,
            cancelIdle: typeof window.cancelIdleCallback === 'function' ? (id) => window.cancelIdleCallback(id) : undefined,
            onError: () => {}, // A disconnected optional bridge must not affect canvas editing.
        });
        const flushRef = latest.current.flushStateRef;
        flushRef.current = publisher.flush;
        return () => {
            publisher.dispose();
            if (flushRef.current === publisher.flush) flushRef.current = () => {};
        };
    }, [readSnapshot]);
    useEffect(() => {
        // Coalesced updates use the same interaction gate as explicit bridge flushes.
        const timer = window.setTimeout(() => latest.current.flushStateRef.current(), 250);
        return () => window.clearTimeout(timer);
    }, [bindings.nodes, bindings.connections, bindings.projectName, bindings.selectedNodeId,
        bindings.selectedNodeIds, bindings.visibleApiConfigs, bindings.isDragging, bindings.dragNodeId, bindings.resizingNodeId]);
    const readBackgroundSnapshot = useCallback((input: Pick<CanvasAgentSnapshotInput, 'projectId' | 'projectName' | 'view' | 'nodes' | 'connections'>) =>
        reader.read({ ...input, selectedNodeId: null, selectedNodeIds: new Set(),
            visibleApiConfigs: latest.current.visibleApiConfigs, capabilities: latest.current.capabilitiesRef.current }, false), [reader]);
    return { readSnapshot, readBackgroundSnapshot, invalidateSnapshot: reader.invalidate };
}

import { useLayoutEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../types';
import { requestCanvasNodeFocus } from '../utils/requestCanvasNodeFocus';
import { focusLocatedPinNode } from './canvasPinStore';
import {
    parseColorPins,
    withColorPins,
    type PinColorId,
} from '../utils/canvasColorPins';

export type CanvasPinActions = {
    togglePinOnNodes: (nodeIds: readonly string[], colorId: PinColorId) => void;
    clearPinsOnNodes: (nodeIds: readonly string[]) => void;
    removeAllFromGroup: (colorId: PinColorId) => void;
    downloadNodes: (nodeIds: readonly string[]) => void | Promise<void>;
};

let registered: CanvasPinActions | null = null;

export function registerCanvasPinActions(actions: CanvasPinActions): CanvasPinActions {
    registered = actions;
    return actions;
}

export function getCanvasPinActions(): CanvasPinActions | null {
    return registered;
}

export function togglePinOnNodes(nodeIds: readonly string[], colorId: PinColorId): void {
    registered?.togglePinOnNodes(nodeIds, colorId);
}

export function clearPinsOnNodes(nodeIds: readonly string[]): void {
    registered?.clearPinsOnNodes(nodeIds);
}

export function removeAllPinsFromGroup(colorId: PinColorId): void {
    registered?.removeAllFromGroup(colorId);
}

export function downloadPinnedNodes(nodeIds: readonly string[]): void {
    void registered?.downloadNodes(nodeIds);
}

export function locatePinnedNode(nodeId: string): void {
    requestCanvasNodeFocus(nodeId);
    focusLocatedPinNode(nodeId);
}

export function applySetPinOnNodes(
    nodes: CanvasNode[],
    nodeIds: readonly string[],
    colorId: PinColorId,
    assigned: boolean,
): CanvasNode[] {
    if (!nodeIds.length) return nodes;
    const wanted = new Set(nodeIds);
    let changed = false;
    const next = nodes.map((node) => {
        if (!wanted.has(node.id)) return node;
        const current = parseColorPins(node);
        const has = current.includes(colorId);
        if (assigned === has) return node;
        changed = true;
        return withColorPins(
            node,
            assigned ? [...current, colorId] : current.filter((id) => id !== colorId),
        );
    });
    return changed ? next : nodes;
}

/** 全员已打则整批撤掉，否则整批补齐（含 partial → 加满）。 */
export function applyTogglePinOnNodes(
    nodes: CanvasNode[],
    nodeIds: readonly string[],
    colorId: PinColorId,
): CanvasNode[] {
    if (!nodeIds.length) return nodes;
    const wanted = new Set(nodeIds);
    const targets = nodes.filter((node) => wanted.has(node.id));
    if (!targets.length) return nodes;
    const assigned = !targets.every((node) => parseColorPins(node).includes(colorId));
    return applySetPinOnNodes(nodes, nodeIds, colorId, assigned);
}

export function applyClearPinsOnNodes(
    nodes: CanvasNode[],
    nodeIds: readonly string[],
): CanvasNode[] {
    if (!nodeIds.length) return nodes;
    const wanted = new Set(nodeIds);
    let changed = false;
    const next = nodes.map((node) => {
        if (!wanted.has(node.id) || parseColorPins(node).length === 0) return node;
        changed = true;
        return withColorPins(node, []);
    });
    return changed ? next : nodes;
}

export function applyRemoveAllFromGroup(nodes: CanvasNode[], colorId: PinColorId): CanvasNode[] {
    let changed = false;
    const next = nodes.map((node) => {
        const current = parseColorPins(node);
        if (!current.includes(colorId)) return node;
        changed = true;
        return withColorPins(node, current.filter((id) => id !== colorId));
    });
    return changed ? next : nodes;
}

export function useCanvasPinActions(impl: {
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    downloadNodes: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}): void {
    const latestRef = useRef(impl);
    latestRef.current = impl;
    const forwarderRef = useRef<CanvasPinActions | null>(null);
    if (forwarderRef.current === null) {
        forwarderRef.current = {
            togglePinOnNodes(nodeIds, colorId) {
                latestRef.current.setNodes((prev) => applyTogglePinOnNodes(prev, nodeIds, colorId));
            },
            clearPinsOnNodes(nodeIds) {
                latestRef.current.setNodes((prev) => applyClearPinsOnNodes(prev, nodeIds));
            },
            removeAllFromGroup(colorId) {
                latestRef.current.setNodes((prev) => applyRemoveAllFromGroup(prev, colorId));
            },
            downloadNodes(nodeIds) {
                void latestRef.current.downloadNodes([...nodeIds]);
            },
        };
        registerCanvasPinActions(forwarderRef.current);
    }
    useLayoutEffect(() => {
        if (forwarderRef.current) registerCanvasPinActions(forwarderRef.current);
    }, []);
}

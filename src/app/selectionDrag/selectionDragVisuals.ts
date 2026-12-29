import type { CanvasNode } from '../../types';
import {
    captureBoxSelectDragChrome, prepareBoxSelectDragChromeForDrag, applyBoxSelectDragChromeOffset,
    clearBoxSelectDragChromeOffset, computeBoxSelectFrameBounds, queryNodeElementById,
    syncNodesTransformToPositions, type BoxSelectDragChrome,
} from '../../utils/boxSelectDragChrome';
import {
    beginBoxSelectDragGroupLayer, ensureBoxSelectDragGroupLayerMembers, endBoxSelectDragGroupLayer,
    setBoxSelectDragGroupLayerDelta, shouldUseBoxSelectDragGroupLayer,
} from '../../utils/boxSelectDragGroupLayer';
import { setCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
import { splitSelectionDragMembers, type DragPoint, type DragPositions } from './selectionDragGeometry';

export function setSelectionDragClasses(active: boolean) {
    for (const element of [document.body, document.getElementById('canvas-bg')]) {
        element?.classList.toggle('canvas-node-dragging', active);
        element?.classList.toggle('canvas-box-select-group-dragging', active);
    }
}
function currentNode(id: string, cache: Map<string, HTMLElement>) {
    const cached = cache.get(id);
    if (cached?.isConnected && cached.getAttribute('data-node-id') === id) return cached;
    const element = queryNodeElementById(id);
    if (element) cache.set(id, element); else cache.delete(id);
    return element;
}

/** DOM projection only; never writes React document state. */
export function createSelectionDragVisuals(ids: Set<string>, anchors: DragPositions, nodes: CanvasNode[], zoom: number) {
    const elements = new Map<string, HTMLElement>();
    ids.forEach(id => currentNode(id, elements)?.classList.add('node-dragging-self'));
    const { groupIds, directIds: heavyIds } = splitSelectionDragMembers(ids, nodes);
    const groupElements = new Map<string, HTMLElement>(), groupAnchors: DragPositions = new Map();
    groupIds.forEach(id => {
        const anchor = anchors.get(id), element = elements.get(id);
        // Keep anchors for late-mounted copies too; the group observer must know their IDs.
        if (anchor) groupAnchors.set(id, anchor);
        if (element) groupElements.set(id, element);
    });
    const grouped = shouldUseBoxSelectDragGroupLayer(groupIds.size, zoom)
        && beginBoxSelectDragGroupLayer(groupElements, groupAnchors);
    const directIds = grouped ? heavyIds : ids;
    let chrome: BoxSelectDragChrome = captureBoxSelectDragChrome();
    prepareBoxSelectDragChromeForDrag(chrome);
    const refreshChrome = (force = false) => {
        if (!force) {
            const disconnected =
                (chrome.boundsEl && !chrome.boundsEl.isConnected) ||
                (chrome.toolbarEl && !chrome.toolbarEl.isConnected) ||
                (chrome.batchConnectEl && !chrome.batchConnectEl.isConnected);
            if (!disconnected) return;
        }
        chrome = captureBoxSelectDragChrome();
    };
    const visuals = {
        hasMissingElements: () => elements.size < ids.size || !chrome.boundsEl,
        refresh(delta: DragPoint) { refreshChrome(true); visuals.paint(delta); },
        paint(delta: DragPoint) {
            if (grouped) {
                ensureBoxSelectDragGroupLayerMembers(groupElements, groupAnchors);
                setBoxSelectDragGroupLayerDelta(delta.x, delta.y);
                groupAnchors.forEach((point, id) => setCanvasNodeDragLivePosition(id, point.x + delta.x, point.y + delta.y));
            }
            directIds.forEach(id => {
                const point = anchors.get(id);
                if (!point) return;
                const x = point.x + delta.x, y = point.y + delta.y;
                setCanvasNodeDragLivePosition(id, x, y);
                const element = currentNode(id, elements);
                if (!element) return;
                element.classList.add('node-dragging-self');
                if (directIds.size <= 6) element.style.willChange = 'transform';
                element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
            });
            refreshChrome();
            applyBoxSelectDragChromeOffset(chrome, delta.x, delta.y);
        },
        releaseNodes(positions: DragPositions) {
            if (grouped) endBoxSelectDragGroupLayer(positions);
            syncNodesTransformToPositions(positions);
        },
        finishChrome(positions: DragPositions, currentNodes: CanvasNode[], currentZoom: number) {
            refreshChrome();
            clearBoxSelectDragChromeOffset(chrome, {
                finalBounds: computeBoxSelectFrameBounds(ids, positions, currentNodes), zoom: currentZoom,
            });
        },
    };
    return visuals;
}

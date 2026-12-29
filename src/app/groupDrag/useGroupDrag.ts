import { useCallback, useLayoutEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import { flushSync } from 'react-dom';
import type { CanvasNode, NodeGroup, Connection, ViewState } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { applyGroupDragGroups, applyGroupDragNodes, prepareGroupDrag } from './groupDragGeometry';
import { createGroupDragEdges } from './groupDragEdges';
import { startGroupDragBrowserSession } from './groupDragBrowserSession';
import type { GroupDragSession } from './groupDragSession';

export interface GroupDragBindings {
    nodesRef: MutableRefObject<CanvasNode[]>; groupsRef: MutableRefObject<NodeGroup[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>; setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
    viewRef: MutableRefObject<ViewState>; connectionsRef: MutableRefObject<Connection[]>; visibleConnectionsRef: MutableRefObject<Connection[]>;
    svgContainerRef: RefObject<SVGSVGElement>; collectionEndpointsRef: MutableRefObject<CollectionEndpoints>;
    intraGroupConnectionIdsRef: MutableRefObject<ReadonlySet<string>>;
    isDraggingGroupRef: MutableRefObject<boolean>;
    document: GenerationDocumentSession;
    stopPanning(): void;
    /** 让连线挂载计划按 activeNodeDragIds 重算：成员连线从静态 canvas 挪进跟手 SVG，否则旧位置留残影。 */
    setMountTick?: Dispatch<SetStateAction<number>>;
}
export function useGroupDrag(bindings: GroupDragBindings) {
    const latest = useRef(bindings), active = useRef<GroupDragSession | null>(null), epoch = useRef(0);
    const releaseTimer = useRef<number | null>(null);
    const mountFrame = useRef<number | null>(null);
    const clearMountFrame = () => {
        if (mountFrame.current !== null) window.cancelAnimationFrame(mountFrame.current);
        mountFrame.current = null;
    };
    useLayoutEffect(() => { latest.current = bindings; });
    const cancelActiveGroupDrag = useCallback(() => { active.current?.finish(false); active.current = null; }, []);
    useLayoutEffect(() => {
        const unsubscribe = bindings.document.subscribe(cancelActiveGroupDrag);
        return () => {
            unsubscribe(); cancelActiveGroupDrag(); epoch.current++; clearMountFrame();
            if (releaseTimer.current !== null) window.clearTimeout(releaseTimer.current);
            releaseTimer.current = null; latest.current.isDraggingGroupRef.current = false;
        };
    }, [bindings.document, cancelActiveGroupDrag]);
    const startGroupDragAtPoint = useCallback((groupId: string, x: number, y: number) => {
        const own = ++epoch.current;
        cancelActiveGroupDrag();
        if (releaseTimer.current !== null) window.clearTimeout(releaseTimer.current);
        releaseTimer.current = null;
        const r = latest.current, lease = r.document.lease();
        r.isDraggingGroupRef.current = true; r.stopPanning();
        const snapshot = prepareGroupDrag(groupId, r.groupsRef.current, r.nodesRef.current);
        if (!snapshot || !lease.isCurrent()) { r.isDraggingGroupRef.current = false; return; }
        let checkedGroups = r.groupsRef.current, groupPresent = true;
        const current = () => {
            if (!lease.isCurrent()) return false;
            // Mouse input can run at 1000 Hz; scan groups only when the document array changes.
            if (checkedGroups !== r.groupsRef.current) {
                checkedGroups = r.groupsRef.current; groupPresent = checkedGroups.some(group => group.id === groupId);
            }
            return groupPresent;
        };
        const dragConnections = r.connectionsRef.current.length ? r.connectionsRef.current : r.visibleConnectionsRef.current;
        const hasConnections = dragConnections.length > 0;
        const edges = createGroupDragEdges(snapshot, dragConnections, () => ({
            view: r.viewRef.current, svg: r.svgContainerRef.current, endpoints: r.collectionEndpointsRef.current, intraGroupIds: r.intraGroupConnectionIdsRef.current,
            nodes: r.nodesRef.current, connections: r.connectionsRef.current,
        }));
        let finished = false;
        const session = startGroupDragBrowserSession(snapshot, { x, y }, {
            edges, current, zoom: () => r.viewRef.current.zoom,
            readLayout: () => ({ nodes: r.nodesRef.current, frame: prepareGroupDrag(groupId, r.groupsRef.current, r.nodesRef.current)?.frame }),
            commit: delta => {
                const now = Date.now();
                flushSync(() => {
                    r.setNodes(previous => current() ? applyGroupDragNodes(previous, snapshot, delta) : previous);
                    r.setGroups(previous => current() ? applyGroupDragGroups(previous, snapshot, delta, now) : previous);
                });
            },
            release: () => {
                finished = true; active.current = null;
                clearMountFrame();
                if (hasConnections) r.setMountTick?.(tick => tick + 1);
                // Keep the same-frame pan guard; an old timeout cannot clear a new drag's flag.
                releaseTimer.current = window.setTimeout(() => {
                    if (epoch.current === own) { releaseTimer.current = null; r.isDraggingGroupRef.current = false; }
                }, 0);
            },
            report: error => console.warn('[GroupDrag] 分组拖拽异常:', error),
        });
        if (!finished) {
            active.current = session;
            // 首帧先让 DOM 跟手，下一帧再重算挂载计划，避免起手帧叠一次 App 提交
            if (hasConnections && r.setMountTick) {
                clearMountFrame();
                mountFrame.current = window.requestAnimationFrame(() => {
                    mountFrame.current = null;
                    if (active.current === session) latest.current.setMountTick?.(tick => tick + 1);
                });
            }
        }
    }, [cancelActiveGroupDrag]);
    return { startGroupDragAtPoint, cancelActiveGroupDrag };
}

import { useCallback, useRef, useLayoutEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { getNodeIdsInsideGroupFrame } from '../../utils/groupHelpers';

type Options = {
    nodes: CanvasNode[];
    groupsRef: MutableRefObject<NodeGroup[]>;
    selectedGroupIdRef: MutableRefObject<string | null>;
    isResizingGroupFrameRef: MutableRefObject<boolean>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
    setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
    freezeGroupFrameIfNeeded: (id: string) => void;
    document: GenerationDocumentSession;
};
/** 分组缩放命令和延迟收尾的唯一所有者。 */
export function useCanvasGroupResize({ nodes, groupsRef, selectedGroupIdRef, isResizingGroupFrameRef,
    setGroups, setSelectedGroupId, freezeGroupFrameIfNeeded, document }: Options) {
    const groupResizeSessionRef = useRef(0);
    const frameRef = useRef<number | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useLayoutEffect(() => {
        const clear = () => {
            groupResizeSessionRef.current += 1;
            if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
            if (timerRef.current !== null) clearTimeout(timerRef.current);
            frameRef.current = timerRef.current = null;
            isResizingGroupFrameRef.current = false;
        };
        const unsubscribe = document.subscribe(clear);
        return () => { unsubscribe(); clear(); };
    }, [document, isResizingGroupFrameRef]);
    /** 仅调整打组氛围框尺寸，不缩放组内节点；调整后按新框范围同步成员 */
    const handleGroupResize = useCallback(
        (groupId: string, newBounds: { x: number; y: number; width: number; height: number }) => {
            const updatedAt = Date.now();
            setGroups((prev) =>
                prev.map((g) => {
                    if (g.id !== groupId) return g;
                    const updated: NodeGroup = {
                        ...g,
                        frameX: newBounds.x,
                        frameY: newBounds.y,
                        frameWidth: newBounds.width,
                        frameHeight: newBounds.height,
                        updatedAt,
                    };
                    const idsInFrame = getNodeIdsInsideGroupFrame(updated, nodes);
                    const ordered = [
                        ...g.nodeIds.filter((id) => idsInFrame.includes(id)),
                        ...idsInFrame.filter((id) => !g.nodeIds.includes(id)),
                    ];
                    // 缩放过程中即使瞬时无成员也不删组，避免手柄卸载导致指针会话残留
                    return { ...updated, nodeIds: ordered };
                }),
            );
        },
        [setGroups, nodes],
    );


    const handleGroupResizeStart = useCallback(
        (groupId: string) => {
            groupResizeSessionRef.current += 1;
            isResizingGroupFrameRef.current = true;
            freezeGroupFrameIfNeeded(groupId);
        },
        [freezeGroupFrameIfNeeded, isResizingGroupFrameRef],
    );

    const handleGroupResizeEnd = useCallback(() => {
        const selectedId = selectedGroupIdRef.current;
        const session = groupResizeSessionRef.current;
        // 延迟到 React commit 后再按最新 groupsRef 清理：组框缩放已改为松手一次性提交，
        // 此时 groupsRef 可能仍是提交前的旧值，立即过滤会误删「刚扩进节点的组」。
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        frameRef.current = requestAnimationFrame(() => {
            frameRef.current = null;
            if (groupResizeSessionRef.current !== session) return;
            const next = groupsRef.current.filter((g) => g.collapsed || g.nodeIds.length > 0);
            if (next.length !== groupsRef.current.length) {
                setGroups(next);
            }
            if (selectedId && !next.some((g) => g.id === selectedId)) {
                setSelectedGroupId(null);
            }
        });
        // 略延后清旗，避免松手同帧的 canvas mousedown 误开平移；
        // 用 session 抵消「旧 End 的 timeout」误清正在进行的新缩放。
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            if (groupResizeSessionRef.current === session) {
                isResizingGroupFrameRef.current = false;
            }
        }, 50);
    }, [setGroups, setSelectedGroupId, groupsRef, selectedGroupIdRef, isResizingGroupFrameRef]);
    
    return { handleGroupResize, handleGroupResizeStart, handleGroupResizeEnd };
}

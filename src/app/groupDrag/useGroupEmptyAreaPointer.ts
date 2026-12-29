import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { beginGroupEmptyAreaPointer } from './groupEmptyAreaPointer';

/**
 * Group-blank pointer session. App remains the document owner;
 * this only projects selection chrome and starts the existing drag session.
 */
export function useGroupEmptyAreaPointer(params: {
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
    setShowCollectionForBoxSelect: Dispatch<SetStateAction<boolean>>;
    setShowBoxSelectBounds: Dispatch<SetStateAction<boolean>>;
    startGroupDragAtPoint: (groupId: string, clientX: number, clientY: number) => void;
}) {
    return useCallback(
        (groupId: string, clientX: number, clientY: number) => {
            beginGroupEmptyAreaPointer({
                groupId,
                clientX,
                clientY,
                selection: {
                    setSelectedNodeId: params.setSelectedNodeId,
                    setSelectedNodeIds: params.setSelectedNodeIds,
                    setSelectedGroupId: params.setSelectedGroupId,
                    setShowCollectionForBoxSelect: params.setShowCollectionForBoxSelect,
                    setShowBoxSelectBounds: params.setShowBoxSelectBounds,
                },
                startGroupDragAtPoint: params.startGroupDragAtPoint,
            });
        },
        [params.startGroupDragAtPoint],
    );
}

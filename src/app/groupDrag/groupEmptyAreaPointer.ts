/** 组空白按下：先清节点选区与框选条，再选中该组并开拖。不写 nodes，也不走 generate()。 */
export function beginGroupEmptyAreaPointer(params: {
    groupId: string;
    clientX: number;
    clientY: number;
    selection: {
        setSelectedNodeId: (id: null) => void;
        setSelectedNodeIds: (ids: Set<string>) => void;
        setSelectedGroupId: (id: string) => void;
        setShowCollectionForBoxSelect: (visible: boolean) => void;
        setShowBoxSelectBounds: (visible: boolean) => void;
    };
    startGroupDragAtPoint: (groupId: string, clientX: number, clientY: number) => void;
}): void {
    params.selection.setSelectedNodeId(null);
    params.selection.setSelectedNodeIds(new Set());
    params.selection.setShowCollectionForBoxSelect(false);
    params.selection.setShowBoxSelectBounds(false);
    params.selection.setSelectedGroupId(params.groupId);
    params.startGroupDragAtPoint(params.groupId, params.clientX, params.clientY);
}

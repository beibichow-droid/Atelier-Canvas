export type BatchConnectionMenu = {
  visible: boolean; stickyConnectionMenu?: boolean;
  sourceNodeIds?: string[]; sourceNodeId?: string; targetNodeId?: string;
};

export function keepsBatchConnectionPreview(menu: BatchConnectionMenu): boolean {
  return Boolean(menu.visible && menu.stickyConnectionMenu &&
    (menu.sourceNodeIds?.length || menu.sourceNodeId || menu.targetNodeId));
}

/** Releasing Shift is an edge, not a level: ordinary box-plus wires do not require Shift. */
export function shouldClearBatchPreview(wasShiftPressed: boolean, shiftPressed: boolean,
  selectionEmpty: boolean, sticky: boolean): boolean {
  return !sticky && ((wasShiftPressed && !shiftPressed) || selectionEmpty);
}

/** Tools affect their old/new owners, not every node in the document. */
export type CanvasNodeToolTargets = {
  cropSelectModeNodeId: string | null; markerModeNodeId: string | null;
  doodleDrawingNodeId: string | null; focusEditAnalyzingNodeId: string | null;
};
export function nodeToolFlags(id: string, targets?: CanvasNodeToolTargets): number {
  if (!targets) return 0;
  return (targets.cropSelectModeNodeId === id ? 1 : 0) |
    (targets.markerModeNodeId === id ? 2 : 0) |
    (targets.doodleDrawingNodeId === id ? 4 : 0) |
    (targets.focusEditAnalyzingNodeId === id ? 8 : 0);
}

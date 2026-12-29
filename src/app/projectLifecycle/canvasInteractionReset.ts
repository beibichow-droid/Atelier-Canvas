/** Reset ports accept only their empty value; they are not another interaction state store. */
export interface CanvasInteractionReset {
    setSelectedNodeId(value: null): void;
    setSelectedNodeIds(value: Set<string>): void;
    setSelectedConnectionId(value: null): void;
    clearConnectionDial(): void;
    setEditingCanvasTextId(value: null): void;
    setSelectedCanvasTextId(value: null): void;
    setSelectedDoodleIds(value: string[]): void;
    setMultiConnectingSourceIds(value: null): void;
    setMultiConnectingTargetIds(value: null): void;
    clearBatchConnectionCandidate(): void;
    setCropSelectModeNodeId(value: null): void;
    setSelectionBox(value: null): void;
    setIsSelecting(value: false): void;
    setConnectingSource(value: null): void;
    setConnectingTarget(value: null): void;
    setConnectingInputType(value: null): void;
    setActiveTool(value: 'select'): void;
    setAlignPanelOpen(value: false): void;
    setLightboxOpen(value: false): void;
    setLightboxItem(value: null): void;
}
export function resetCanvasInteraction(r: CanvasInteractionReset) {
    r.setSelectedNodeId(null); r.setSelectedNodeIds(new Set()); r.setSelectedConnectionId(null);
    r.clearConnectionDial(); r.setEditingCanvasTextId(null); r.setSelectedCanvasTextId(null);
    r.setSelectedDoodleIds([]);
    r.setMultiConnectingSourceIds(null); r.setMultiConnectingTargetIds(null);
    r.clearBatchConnectionCandidate();
    r.setCropSelectModeNodeId(null); r.setSelectionBox(null); r.setIsSelecting(false);
    r.setConnectingSource(null); r.setConnectingTarget(null); r.setConnectingInputType(null);
    r.setActiveTool('select'); r.setAlignPanelOpen(false); r.setLightboxOpen(false); r.setLightboxItem(null);
}

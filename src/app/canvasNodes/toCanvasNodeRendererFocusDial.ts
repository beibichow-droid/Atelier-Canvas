import type { CanvasNodeRendererRuntime } from '../../components/Canvas/canvasNodeRuntime';
import type { CanvasConnectionDialController } from '../canvasConnection/useCanvasConnectionDial';
import type { useCanvasFocusEdit } from '../focusEdit/useCanvasFocusEdit';

export type CanvasNodeRendererFocusDial = Pick<
    CanvasNodeRendererRuntime,
    | 'connectionDial'
    | 'focusEditTargetGenNodeId'
    | 'focusEditActiveSourceNodeId'
    | 'focusEditAnalyzingNodeId'
    | 'focusEditAnalysesByNodeId'
    | 'toggleFocusEdit'
    | 'handleShowConnectionDial'
    | 'handleHideConnectionDial'
    | 'handleConnectionDialSelect'
    | 'handleFocusEditSelectSourceNode'
    | 'handleFocusEditPointPick'
    | 'handleFocusEditLevelChange'
    | 'clearFocusEditAnalysis'
    | 'handleFocusEditOpenTargetPrompt'
>;

type FocusEditShell = Pick<
    ReturnType<typeof useCanvasFocusEdit>,
    | 'state'
    | 'toggle'
    | 'selectSource'
    | 'openTargetPrompt'
    | 'pointPick'
    | 'changeLevel'
    | 'remove'
>;

type ConnectionDialShell = Pick<
    CanvasConnectionDialController,
    | 'connectionDial'
    | 'handleShowConnectionDial'
    | 'handleHideConnectionDial'
    | 'handleConnectionDialSelect'
>;

/**
 * Node-shell focus-edit + endpoint dial. Projects session names onto runtime.
 * Does not leak dial clear, focus dismiss, vision-model prefs, or prompt snap.
 */
export function toCanvasNodeRendererFocusDial(params: {
    dial: ConnectionDialShell;
    focusEdit: FocusEditShell;
}): CanvasNodeRendererFocusDial {
    const { dial, focusEdit } = params;
    return {
        connectionDial: dial.connectionDial,
        handleShowConnectionDial: dial.handleShowConnectionDial,
        handleHideConnectionDial: dial.handleHideConnectionDial,
        handleConnectionDialSelect: dial.handleConnectionDialSelect,
        focusEditTargetGenNodeId: focusEdit.state.targetId,
        focusEditActiveSourceNodeId: focusEdit.state.activeSourceId,
        focusEditAnalyzingNodeId: focusEdit.state.analyzingId,
        focusEditAnalysesByNodeId: focusEdit.state.analyses,
        toggleFocusEdit: focusEdit.toggle,
        handleFocusEditSelectSourceNode: focusEdit.selectSource,
        handleFocusEditOpenTargetPrompt: focusEdit.openTargetPrompt,
        handleFocusEditPointPick: focusEdit.pointPick,
        handleFocusEditLevelChange: focusEdit.changeLevel,
        clearFocusEditAnalysis: focusEdit.remove,
    };
}

import type { CanvasGroupChromeLayerProps } from '../../components/Canvas/CanvasSelectionGroupLayer';
import type { GroupFrameBackgroundLayerProps } from '../../components/Canvas/GroupFrameBackgroundLayer';

export type GroupFrameAtmosphere = Pick<
    GroupFrameBackgroundLayerProps,
    'groups' | 'nodes' | 'isDark' | 'selectedGroupId'
>;

export type CanvasGroupChromeVisual = Pick<
    CanvasGroupChromeLayerProps,
    | 'groups'
    | 'nodes'
    | 'view'
    | 'selectedGroupId'
    | 'isDark'
    | 'isDownloading'
    | 'connectingGroupId'
    | 'selectionBox'
    | 'selectionBoxDivRef'
    | 'isSelecting'
>;

export type CanvasGroupChromeCommands = Pick<
    CanvasGroupChromeLayerProps,
    | 'onGroupSelect'
    | 'onGroupResize'
    | 'onGroupNameChange'
    | 'onGroupResizeStart'
    | 'onGroupResizeEnd'
    | 'onStartGroupConnect'
    | 'onGroupColorChange'
    | 'onGroupDelete'
    | 'onGroupExecute'
    | 'onArrangeGroup'
    | 'onDownloadGroup'
    | 'onDemoGroup'
>;

/**
 * Group-frame document/marquee chrome. connectingGroupOutputId → connectingGroupId.
 * Does not take overlay's handleGroupSelect or the shared blocked flag.
 */
export function toCanvasGroupChromeVisual(params: {
    groups: CanvasGroupChromeVisual['groups'];
    nodes: CanvasGroupChromeVisual['nodes'];
    effectiveView: CanvasGroupChromeVisual['view'];
    selectedGroupId: CanvasGroupChromeVisual['selectedGroupId'];
    isDark: CanvasGroupChromeVisual['isDark'];
    isDownloading: CanvasGroupChromeVisual['isDownloading'];
    connectingGroupOutputId: CanvasGroupChromeVisual['connectingGroupId'];
    selectionBox: CanvasGroupChromeVisual['selectionBox'];
    selectionBoxDivRef: CanvasGroupChromeVisual['selectionBoxDivRef'];
    isSelecting: CanvasGroupChromeVisual['isSelecting'];
}): CanvasGroupChromeVisual {
    return {
        groups: params.groups,
        nodes: params.nodes,
        view: params.effectiveView,
        selectedGroupId: params.selectedGroupId,
        isDark: params.isDark,
        isDownloading: params.isDownloading,
        connectingGroupId: params.connectingGroupOutputId,
        selectionBox: params.selectionBox,
        selectionBoxDivRef: params.selectionBoxDivRef,
        isSelecting: params.isSelecting,
    };
}

/**
 * Group-frame commands. onGroupSelect is setSelectedGroupId, not overlay select.
 */
export function toCanvasGroupChromeCommands(params: {
    setSelectedGroupId: CanvasGroupChromeCommands['onGroupSelect'];
    handleGroupResize: CanvasGroupChromeCommands['onGroupResize'];
    updateGroupName: CanvasGroupChromeCommands['onGroupNameChange'];
    handleGroupResizeStart: CanvasGroupChromeCommands['onGroupResizeStart'];
    handleGroupResizeEnd: CanvasGroupChromeCommands['onGroupResizeEnd'];
    handleStartGroupConnect: CanvasGroupChromeCommands['onStartGroupConnect'];
    updateGroupColor: CanvasGroupChromeCommands['onGroupColorChange'];
    deleteGroup: CanvasGroupChromeCommands['onGroupDelete'];
    executeGroup: CanvasGroupChromeCommands['onGroupExecute'];
    handleArrangeGroup: CanvasGroupChromeCommands['onArrangeGroup'];
    handleDownloadGroup: CanvasGroupChromeCommands['onDownloadGroup'];
    handleDemoGroup: CanvasGroupChromeCommands['onDemoGroup'];
}): CanvasGroupChromeCommands {
    return {
        onGroupSelect: params.setSelectedGroupId,
        onGroupResize: params.handleGroupResize,
        onGroupNameChange: params.updateGroupName,
        onGroupResizeStart: params.handleGroupResizeStart,
        onGroupResizeEnd: params.handleGroupResizeEnd,
        onStartGroupConnect: params.handleStartGroupConnect,
        onGroupColorChange: params.updateGroupColor,
        onGroupDelete: params.deleteGroup,
        onGroupExecute: params.executeGroup,
        onArrangeGroup: params.handleArrangeGroup,
        onDownloadGroup: params.handleDownloadGroup,
        onDemoGroup: params.handleDemoGroup,
    };
}

/**
 * World atmosphere under the wire SVG. Same document fields as group chrome
 * visual, without marquee, download, or overlay commands.
 */
export function toGroupFrameAtmosphere(params: {
    groups: GroupFrameAtmosphere['groups'];
    nodes: GroupFrameAtmosphere['nodes'];
    isDark: NonNullable<GroupFrameAtmosphere['isDark']>;
    selectedGroupId: GroupFrameAtmosphere['selectedGroupId'];
}): GroupFrameAtmosphere {
    return {
        groups: params.groups,
        nodes: params.nodes,
        isDark: params.isDark,
        selectedGroupId: params.selectedGroupId,
    };
}

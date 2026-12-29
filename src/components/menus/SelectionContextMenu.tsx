import React from 'react';
import { CanvasActionMenu, CanvasActionMenuItem } from './CanvasActionMenu';
import { Save } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface SelectionContextMenuState {
    visible: boolean;
    x: number;
    y: number;
}

interface SelectionContextMenuProps {
    selectionContextMenu: SelectionContextMenuState;
    setSelectionContextMenu: React.Dispatch<React.SetStateAction<SelectionContextMenuState>>;
    isDark: boolean;
    selectedNodeIds: Set<string>;
    selectedNodeId: string | null;
    handleSaveSelectedWorkflow: () => void;
    nodes: CanvasNode[];
    isPanning?: boolean;
    isCompactUiMode?: boolean;
}

export const SelectionContextMenu: React.FC<SelectionContextMenuProps> = ({
    selectionContextMenu,
    setSelectionContextMenu,
    isDark,
    selectedNodeIds,
    selectedNodeId,
    handleSaveSelectedWorkflow,
    nodes,
    isPanning = false,
    isCompactUiMode = false,
}) => {
    useUiLanguage();
    if (!selectionContextMenu.visible || isPanning || isCompactUiMode) return null;

    const nodeCount = selectedNodeIds.size > 0 ? selectedNodeIds.size : (selectedNodeId ? 1 : 0);

    return (
        <CanvasActionMenu
            x={selectionContextMenu.x}
            y={selectionContextMenu.y}
            isDark={isDark}
            onMouseLeave={() => setSelectionContextMenu({ visible: false, x: 0, y: 0 })}
        >
            <div className="canvas-command-menu-heading">
                {tUi("选中 ")}{nodeCount}{tUi(" 个节点")}</div>
            <CanvasActionMenuItem
                icon={Save}
                label={tUi('保存当前选取工作流')}
                description={tUi('保存选中节点及其连接')}
                onClick={handleSaveSelectedWorkflow}
            />
        </CanvasActionMenu>
    );
};

export default SelectionContextMenu;

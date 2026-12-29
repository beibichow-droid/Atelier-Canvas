import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode } from '../../../types';

export interface GenCompactUiBundle {
    compactWidgetPromptOpen: boolean;
    compactWidgetPromptOpenRef: MutableRefObject<boolean>;
    compactPromptAutoFocusSeq: number;
    isCompactFloatingPromptPanel: boolean;
    suppressCompactPromptOnPreviewClick: boolean;
    compactWidgetRootRef: MutableRefObject<HTMLDivElement | null>;
    compactGenPreviewRef: MutableRefObject<HTMLDivElement | null>;
    compactGenPreviewAnchorRef: MutableRefObject<HTMLElement | null>;
    compactGenStackRef: MutableRefObject<HTMLDivElement | null>;
    computeCompactStackAlignRef: MutableRefObject<() => void>;
    compactGenAlignSettleUntilRef: MutableRefObject<number>;
    openCompactWidgetPromptPanel: () => void;
    closeCompactWidgetPromptPanel: () => void;
    restoreGenNodeCanvasSelection: () => void;
    handleCompactPreviewPointerDown: (e: React.PointerEvent) => void;
}

const noop = () => undefined;

export function createGenCompactUiStub(): GenCompactUiBundle {
    const noopRef = { current: null } as MutableRefObject<HTMLDivElement | null>;
    const noopAnchorRef = { current: null } as MutableRefObject<HTMLElement | null>;
    const noopBoolRef = { current: false };
    const noopFnRef = { current: () => undefined };
    const noopNumRef = { current: 0 };
    return {
        compactWidgetPromptOpen: false,
        compactWidgetPromptOpenRef: noopBoolRef,
        compactPromptAutoFocusSeq: 0,
        isCompactFloatingPromptPanel: false,
        suppressCompactPromptOnPreviewClick: false,
        compactWidgetRootRef: noopRef,
        compactGenPreviewRef: noopRef,
        compactGenPreviewAnchorRef: noopAnchorRef,
        compactGenStackRef: noopRef,
        computeCompactStackAlignRef: noopFnRef,
        compactGenAlignSettleUntilRef: noopNumRef,
        openCompactWidgetPromptPanel: noop,
        closeCompactWidgetPromptPanel: noop,
        restoreGenNodeCanvasSelection: noop,
        handleCompactPreviewPointerDown: noop,
    };
}

export interface UseGenCompactWidgetRuntimeParams {
    node: CanvasNode;
    selectedNodeId?: string | null;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds?: Dispatch<SetStateAction<Set<string>>>;
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    setActiveDropdown?: Dispatch<SetStateAction<{ nodeId: string; type: string } | null>>;
    storyboardCanvasPickTarget?: {
        boardNodeId: string;
        shotId: string;
        pickKind: 'ref' | 'startFrame' | 'endFrame';
    } | null;
    compactRefCanvasPickTargetId?: string | null;
    compactCanvasPickResumeSnap?: { genNodeId: string; t: number } | null;
    /** 焦点编辑：点击目标节点后展开提示词 */
    focusEditPromptOpenSnap?: { genNodeId: string; t: number } | null;
    currentModel: string;
    connectingSource: string | null;
    connectingTarget: string | null;
    isVideoNode: boolean;
    /** Wan/Kling 上传/选主体弹层打开时：不响应画布外 pointerdown 关闭提示词 */
    genOverlayUiOpen?: boolean;
    /** 焦点编辑模式：点击画布选图时不关闭悬浮提示词面板 */
    focusEditActive?: boolean;
}

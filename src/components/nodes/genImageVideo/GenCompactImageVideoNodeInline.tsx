import { useRef } from 'react';
import type { GenImageVideoNodeInlineProps } from '../GenImageVideoNodeInline';
import { GenImageVideoNodeInline } from '../GenImageVideoNodeInline';
import type { GenFullOverlayLatestVideoInfo } from './genFullOverlayTypes';
import { isGenOverlayUiOpen } from './genOverlayUiOpen';
import { useGenCompactWidgetRuntime } from './useGenCompactWidgetRuntime';
import { useGenFullOverlayState } from './useGenFullOverlayState';

/** 紧凑绘画/视频节点：独立 lazy chunk */
export function GenCompactImageVideoNodeInline(props: GenImageVideoNodeInlineProps) {
    const isVideoNode = props.node.type === 'gen-video';
    const currentModel =
        (props.node.settings?.model as string) ||
        (props.node.type === 'gen-image' ? 'qwen-image-edit' : 'sora-2');

    const latestVideoInfoRef = useRef<GenFullOverlayLatestVideoInfo>({});

    const fullOverlay = useGenFullOverlayState({
        node: props.node,
        updateNode: props.updateNode,
        latestVideoInfoRef,
    });
    const overlayUiOpen = isGenOverlayUiOpen(fullOverlay);

    const compactUi = useGenCompactWidgetRuntime({
        node: props.node,
        selectedNodeId: props.selectedNodeId,
        setSelectedNodeId: props.setSelectedNodeId,
        setSelectedNodeIds: props.setSelectedNodeIds,
        onGenPromptPanelUiChange: props.onGenPromptPanelUiChange,
        setActiveDropdown: props.setActiveDropdown,
        storyboardCanvasPickTarget: props.storyboardCanvasPickTarget,
        compactRefCanvasPickTargetId: props.compactRefCanvasPickTargetId,
        compactCanvasPickResumeSnap: props.compactCanvasPickResumeSnap,
        focusEditPromptOpenSnap: props.focusEditPromptOpenSnap,
        currentModel,
        connectingSource: props.connectingSource,
        connectingTarget: props.connectingTarget,
        isVideoNode,
        genOverlayUiOpen: overlayUiOpen,
        focusEditActive: props.focusEditActive,
    });

    return (
        <GenImageVideoNodeInline
            {...props}
            renderVariant="compact"
            compactUi={compactUi}
            compactWidgetPromptOpen={compactUi.compactWidgetPromptOpen}
            genOverlayUiOpen={overlayUiOpen}
            fullOverlay={fullOverlay}
            latestVideoInfoRef={latestVideoInfoRef}
        />
    );
}

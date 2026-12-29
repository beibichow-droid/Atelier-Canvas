import { useRef } from 'react';
import type { GenImageVideoNodeInlineProps } from '../GenImageVideoNodeInline';
import { GenImageVideoNodeInline } from '../GenImageVideoNodeInline';
import type { GenFullOverlayLatestVideoInfo } from './genFullOverlayTypes';
import { isGenOverlayUiOpen } from './genOverlayUiOpen';
import { useGenFullOverlayState } from './useGenFullOverlayState';

/** 完整绘画/视频节点：独立 lazy chunk，含 Wan/Kling 弹层状态 */
export function GenFullImageVideoNodeInline(props: GenImageVideoNodeInlineProps) {
    const latestVideoInfoRef = useRef<GenFullOverlayLatestVideoInfo>({});
    const fullOverlay = useGenFullOverlayState({
        node: props.node,
        updateNode: props.updateNode,
        latestVideoInfoRef,
    });

    return (
        <GenImageVideoNodeInline
            {...props}
            renderVariant="full"
            fullOverlay={fullOverlay}
            latestVideoInfoRef={latestVideoInfoRef}
            genOverlayUiOpen={isGenOverlayUiOpen(fullOverlay)}
        />
    );
}

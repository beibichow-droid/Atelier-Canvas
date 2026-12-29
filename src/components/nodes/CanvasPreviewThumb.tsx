import React, { useRef } from 'react';
import type { CanvasNode, Connection } from '../../types';
import { useCanvasPreviewThumbSrc } from '../../hooks/useCanvasPreviewThumbSrc';
import { CanvasMediaThumbShell } from './CanvasMediaThumbShell';

export interface CanvasPreviewThumbProps {
    node: CanvasNode;
    isDark: boolean;
    nodes: CanvasNode[];
    connections: Connection[];
}

/** 预览节点 — 平移/屏外轻量壳；连线 upstream 时同步显示缩略图占位 */
export function CanvasPreviewThumb({ node, isDark, nodes, connections }: CanvasPreviewThumbProps) {
    const { src: resolved, onMediaError } = useCanvasPreviewThumbSrc(node, nodes, connections);
    const lastSrcRef = useRef('');
    if (resolved.trim()) lastSrcRef.current = resolved;
    const src = resolved.trim() || lastSrcRef.current;
    return (
        <CanvasMediaThumbShell
            src={src}
            isDark={isDark}
            nodeType="preview"
            nodeId={node.id}
            worldWidth={node.width}
            worldHeight={node.height}
            onMediaError={onMediaError}
        />
    );
}

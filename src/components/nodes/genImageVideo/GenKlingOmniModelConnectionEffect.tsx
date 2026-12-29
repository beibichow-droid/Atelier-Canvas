import { useEffect, useRef } from 'react';
import type { CanvasNode, Connection } from '../../../types';
import { isKlingOmniVideoModel } from '../../../config/api.constants';
import { tUi } from '../../../i18n/uiLanguage';


interface GenKlingOmniModelConnectionEffectProps {
    node: CanvasNode;
    currentModel: string;
    connections: Connection[];
    nodes: CanvasNode[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
}

/**
 * 完整模式专用：切换到 Kling Omni 时断开图片输入连线。
 * 紧凑模式不挂载此组件，避免无效 effect 与连接扫描。
 */
export function GenKlingOmniModelConnectionEffect({
    node,
    currentModel,
    connections,
    nodes,
    setConnections,
}: GenKlingOmniModelConnectionEffectProps) {
    const previousModelRef = useRef(currentModel);
    const isKlingOmni = isKlingOmniVideoModel(currentModel);

    useEffect(() => {
        if (previousModelRef.current === currentModel) return;
        previousModelRef.current = currentModel;

        if (node.type !== 'gen-video' || !isKlingOmni) return;

        const imageConnections = connections.filter((conn) => {
            if (conn.to !== node.id) return false;
            const sourceNode = nodes.find((n) => n.id === conn.from);
            const isImageNode =
                sourceNode &&
                (sourceNode.type === 'input-image' || sourceNode.type === 'preview');
            const isImageInput =
                !conn.inputType ||
                conn.inputType === 'image' ||
                conn.inputType === 'start-frame' ||
                conn.inputType === 'end-frame' ||
                conn.inputType === 'reference-image' ||
                conn.inputType === 'input-image';
            return isImageNode && isImageInput;
        });

        if (imageConnections.length === 0) return;

        const connectionIdsToRemove = new Set(imageConnections.map((c) => c.id));
        setConnections((prev) => prev.filter((conn) => !connectionIdsToRemove.has(conn.id)));
        alert(
            tUi("可灵 Omni 模型不支持多图引用，已自动断开图片输入节点连接。\n\n请使用\"上传图片\"按钮单独上传图片。"),
        );
    }, [currentModel, node.id, node.type, connections, nodes, setConnections, isKlingOmni]);

    return null;
}

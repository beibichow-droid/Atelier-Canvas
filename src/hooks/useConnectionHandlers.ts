// 连接处理逻辑 Hook
// 提取所有连接相关的事件处理函数

import { useCallback, useRef, useEffect } from 'react';
import type { CanvasNode, Connection } from '../types';
import { withWireFingerWorldOffset } from '../utils/connectingWireFingerOffset';

interface UseConnectionHandlersProps {
    view: { x: number; y: number; zoom: number };
    canvasRef: React.RefObject<HTMLDivElement>;
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    setMousePos: (pos: { x: number; y: number }) => void;
    setConnectingSource: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingTarget: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType: React.Dispatch<React.SetStateAction<'default' | 'oref' | 'sref' | 'veo_start' | 'veo_end' | null>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    nodes: CanvasNode[];
    generateId: () => string;
    /**
     * 从单节点「+/-」开始拉线时：清掉先前选中（含框选描边/包围框），
     * 避免未点空白就从其它节点拉线时旧选中仍高亮。
     * 框选/Shift 批量拉线不走本 Hook，不受影响。
     */
    onSingleNodeWireStart?: () => void;
}

export function useConnectionHandlers({
    view,
    canvasRef,
    connectingSource,
    connectingTarget,
    connectingInputType,
    setMousePos,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setConnections,
    setNodes,
    nodes,
    generateId,
    onSingleNodeWireStart,
}: UseConnectionHandlersProps) {
    const syncPreviewFromSource = useCallback((sourceId: string, previewId: string) => {
        setNodes(prev => {
            const source = prev.find(n => n.id === sourceId);
            const target = prev.find(n => n.id === previewId);
            if (!source || !target || target.type !== 'preview') return prev;

            const sourceSettings = (source.settings || {}) as Record<string, unknown>;
            const sourcePrompt = (source.prompt || '').trim();
            const sourceContent = typeof source.content === 'string' ? source.content : '';
            const sourceSelectedPreviewImage = typeof source.selectedPreviewImage === 'string' ? source.selectedPreviewImage : '';
            const sourcePreviewActualSize = typeof sourceSettings.previewActualSize === 'string'
                ? sourceSettings.previewActualSize
                : (typeof sourceSettings.previewSize === 'string' ? sourceSettings.previewSize : undefined);
            const sourceMjImages = Array.isArray(source.previewMjImages)
                ? (source.previewMjImages as string[])
                : (Array.isArray(sourceSettings.mjImages) ? (sourceSettings.mjImages as string[]) : []);
            const primaryImage = sourceSelectedPreviewImage || sourceContent || sourceMjImages[0] || '';

            const isInputImagePassthrough = source.type === 'input-image';
            const isGenImagePassthrough = source.type === 'gen-image';

            return prev.map(n => {
                if (n.id === sourceId) {
                    return { ...n, settings: { ...(n.settings || {}), selectedPreviewId: previewId } };
                }
                if (n.id !== previewId) return n;
                // input-image / gen-image → preview：不写 content，由 PreviewNodeInline 按连线读上游
                if (isInputImagePassthrough || isGenImagePassthrough) {
                    return {
                        ...n,
                        prompt: sourcePrompt || n.prompt,
                        previewType: 'image',
                        settings: {
                            ...(n.settings || {}),
                            ...(sourcePreviewActualSize
                                ? { previewActualSize: sourcePreviewActualSize, previewSize: sourcePreviewActualSize }
                                : {}),
                            previewSourceModel:
                                (sourceSettings.model as string | undefined) ||
                                (n.settings as Record<string, unknown> | undefined)?.previewSourceModel,
                            sourceNodeName: source.nodeName || n.nodeName,
                        },
                    };
                }
                if (!primaryImage) return n;

                return {
                    ...n,
                    content: primaryImage,
                    prompt: sourcePrompt || n.prompt,
                    previewType: 'image',
                    previewMjImages: sourceMjImages.length > 0 ? sourceMjImages : (n.previewMjImages as string[] | undefined),
                    settings: {
                        ...(n.settings || {}),
                        ...(sourcePreviewActualSize ? { previewActualSize: sourcePreviewActualSize, previewSize: sourcePreviewActualSize } : {}),
                        previewSourceModel: (sourceSettings.model as string | undefined) || (n.settings as Record<string, unknown> | undefined)?.previewSourceModel,
                        sourceNodeName: source.nodeName || n.nodeName,
                    },
                };
            });
        });
    }, [setNodes]);
    
    // 【修复】使用 ref 存储最新的连接状态，避免闭包捕获旧值
    const connectingTargetRef = useRef(connectingTarget);
    const connectingInputTypeRef = useRef(connectingInputType);
    
    useEffect(() => {
        connectingTargetRef.current = connectingTarget;
        connectingInputTypeRef.current = connectingInputType;
    }, [connectingTarget, connectingInputType]);
    
    // 从输出端口开始连接
    const handleStartConnectFromOutput = useCallback((e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        e.preventDefault();
        onSingleNodeWireStart?.();
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
            const worldX = (e.clientX - rect.left - view.x) / view.zoom;
            const worldY = (e.clientY - rect.top - view.y) / view.zoom;
            setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
        }
        setConnectingSource(nodeId);
    }, [view, canvasRef, setMousePos, setConnectingSource, onSingleNodeWireStart]);

    // 从输入端口开始连接（反向）
    const handleStartConnectFromInput = useCallback((e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        e.preventDefault();
        onSingleNodeWireStart?.();
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
            const worldX = (e.clientX - rect.left - view.x) / view.zoom;
            const worldY = (e.clientY - rect.top - view.y) / view.zoom;
            setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
        }
        setConnectingTarget(nodeId);
    }, [view, canvasRef, setMousePos, setConnectingTarget, onSingleNodeWireStart]);

    // 连接到输入端口
    const handleConnectToInput = useCallback((e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        if (connectingSource && connectingSource !== nodeId) {
            // 【去重】与 canvas 级 mouseup 路径一致：非 default 口先按 (to, inputType) 移除旧边再连，
            // default 口（Agent 引用媒体等）允许并存多条，避免同源重复边导致参考条双缩略图。
            const inputTypeForDedupe = connectingInputTypeRef.current;
            const allowMultiple = inputTypeForDedupe === 'default' || inputTypeForDedupe === 'agent_user_input' || inputTypeForDedupe === 'agent_meta_prompt';
            setConnections(prev => {
                const filtered =
                    inputTypeForDedupe && !allowMultiple
                        ? prev.filter(c => !(c.to === nodeId && (c.inputType || 'default') === inputTypeForDedupe))
                        : prev;
                return [...filtered, { id: generateId(), from: connectingSource, to: nodeId }];
            });
            // 连接完成：目标节点边框播放一次“银白边缘流光”高亮（类似参考视频2）
            try { window.dispatchEvent(new CustomEvent('nodeConnectionFlash', { detail: { nodeId, mode: 'commit', side: 'left' } })); } catch (_) {}
            const targetNode = nodes.find(n => n.id === nodeId);
            if (targetNode?.type === 'preview') {
                syncPreviewFromSource(connectingSource, nodeId);
            }
            setConnectingSource(null);
        }
        if (connectingTarget && connectingTarget !== nodeId) {
            // 【修复】反向连接时也要包含 inputType
            const newConnection: Connection = { 
                id: generateId(), 
                from: nodeId, 
                to: connectingTarget,
                ...(connectingInputType && connectingInputType !== 'default' ? { inputType: connectingInputType } : {})
            };
            setConnections(prev => [...prev, newConnection]);
            // 反向连接完成：目标节点（connectingTarget）边框播放一次高亮
            try { window.dispatchEvent(new CustomEvent('nodeConnectionFlash', { detail: { nodeId: connectingTarget, mode: 'commit', side: 'right' } })); } catch (_) {}
            const targetNode = nodes.find(n => n.id === connectingTarget);
            if (targetNode?.type === 'preview') {
                syncPreviewFromSource(nodeId, connectingTarget);
            }
            setConnectingTarget(null);
            setConnectingInputType(null);
        }
    }, [connectingSource, connectingTarget, connectingInputType, generateId, setConnections, nodes, setConnectingSource, setConnectingTarget, setConnectingInputType, syncPreviewFromSource]);

    // 连接到输出端口（反向连接：从输入端口拖拽到输出端口）
    const handleConnectToOutput = useCallback((e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        const currentTarget = connectingTargetRef.current;
        const currentInputType = connectingInputTypeRef.current;
        
        if (currentTarget && currentTarget !== nodeId) {
            const newConnection: Connection = { 
                id: generateId(), 
                from: nodeId, 
                to: currentTarget,
                inputType: currentInputType || undefined
            };
            
            // default 常用于 Agent 引用媒体，也允许多条连线，避免新素材替换已有引用。
            const allowMultiple =
                currentInputType === 'default' ||
                currentInputType === 'agent_user_input' ||
                currentInputType === 'agent_meta_prompt';
            if (currentInputType && !allowMultiple) {
                setConnections(prev => {
                    const filtered = prev.filter(c => 
                        !(c.to === currentTarget && c.inputType === currentInputType)
                    );
                    return [...filtered, newConnection];
                });
            } else {
                setConnections(prev => [...prev, newConnection]);
            }
            // 反向连接完成：目标节点（currentTarget）边框播放一次高亮
            try { window.dispatchEvent(new CustomEvent('nodeConnectionFlash', { detail: { nodeId: currentTarget, mode: 'commit', side: 'left' } })); } catch (_) {}
            const targetNode = nodes.find(n => n.id === currentTarget);
            if (targetNode?.type === 'preview') {
                syncPreviewFromSource(nodeId, currentTarget);
            }
            setConnectingTarget(null);
            setConnectingInputType(null);
        }
    }, [generateId, setConnections, nodes, setConnectingTarget, setConnectingInputType, syncPreviewFromSource]);

    return {
        handleStartConnectFromOutput,
        handleStartConnectFromInput,
        handleConnectToInput,
        handleConnectToOutput,
    };
}

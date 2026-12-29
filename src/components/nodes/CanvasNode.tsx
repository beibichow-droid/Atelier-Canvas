// 画板节点组件
// 在画布上独立展开的画板节点，支持绘制、文本、图片等功能

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { PenTool, X, MousePointer2, Type, Eraser, Download, Square, Circle, User, Layers, FlipHorizontal, FlipVertical, Maximize2 } from 'lucide-react';
import type { CanvasNode as CanvasNodeType, Connection, CanvasData, ImageData, LayerInfo } from '../../types';
import { CanvasEditor, ToolType, type BrushSettings, type TextSettings, type EraserSettings, type ShapeSettings, type StickFigureSettings } from './CanvasEditor';
import { drawCanvasToImage, drawCanvasRegionToBlob, pickCanvasExportImageRegion } from '../../utils/canvasExporter';
import { compressImageForCanvas, getFullBlobUrlForDisplayUrl } from '../../utils/helpers';
import { createNode } from '../../utils/nodeFactory';
import { LayerPanel } from './LayerPanel';
import { getGenNodeOssOriginalUrl, getInputImageOssRemoteUrl } from '../../utils/globalOssMaterial';
import { getGenImageVideoOutputUrlAndAssetId } from '../../utils/genNodeOutputUrl';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { CANVAS_NODE_CHROME_H, getCanvasNodeEditorSize } from '../../utils/canvasNodeChrome';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 从 `imported-${sourceNodeId}-${timestamp}` 解析来源图片节点 id */
function extractImportedSourceNodeId(imageId: string): string | null {
    const m = /^imported-(.+)-(\d+)$/.exec(imageId);
    return m?.[1] ?? null;
}

function hasImportedImageFromNode(images: ImageData[], sourceNodeId: string): boolean {
    return images.some((img) => img.id.startsWith(`imported-${sourceNodeId}-`));
}

function loadImageNaturalSize(src: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
        img.onerror = () => reject(new Error('image load failed'));
        img.src = src;
    });
}

interface CanvasNodeProps {
    node: CanvasNodeType;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNodeType>) => void;
    deleteNode: (id: string) => void;
    viewZoom: number;
    connections: Connection[];
    nodes: CanvasNodeType[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNodeType[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    generateId: () => string;
    /** 当前主选中节点 id：用于限定画板内 Del 仅在自身选中时生效 */
    selectedNodeId?: string | null;
}

// 工具按钮组件
const ToolButton: React.FC<{
    tool: ToolType;
    activeTool: ToolType;
    onClick: () => void;
    icon: React.ReactNode;
    isDark: boolean;
    title?: string;
}> = ({ tool, activeTool, onClick, icon, isDark, title }) => {
    useUiLanguage();
    const isActive = tool === activeTool;
    return (
        <button
            type="button"
            title={title}
            onClick={(e) => {
                e.stopPropagation();
                onClick();
            }}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${
                isActive
                    ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                    : isDark
                        ? 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800'
                        : 'text-zinc-600 hover:text-zinc-800 hover:bg-zinc-200'
            }`}
        >
            {icon}
        </button>
    );
};

// 颜色选择器组件（简化版）
const ColorPicker: React.FC<{
    color: string;
    onChange: (color: string) => void;
    isDark: boolean;
}> = ({ color, onChange, isDark }) => {
    useUiLanguage();
    const colors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff', '#000000'];
    
    return (
        <div className="flex items-center gap-1">
            {colors.map(c => (
                <button
                    key={c}
                    onClick={(e) => {
                        e.stopPropagation();
                        onChange(c);
                    }}
                    className={`w-5 h-5 rounded-full border-2 transition-all ${
                        color === c
                            ? (isDark ? 'border-blue-500 scale-110' : 'border-black scale-110')
                            : isDark
                                ? 'border-zinc-600 hover:border-zinc-500'
                                : 'border-zinc-300 hover:border-zinc-400'
                    }`}
                    style={{ backgroundColor: c }}
                />
            ))}
        </div>
    );
};

// 画笔粗细选择器组件
const BrushSizeSelector: React.FC<{
    size: number;
    onChange: (size: number) => void;
    isDark: boolean;
}> = ({ size, onChange, isDark }) => {
    useUiLanguage();
    const sizes = [2, 4, 8];
    
    return (
        <div className="flex items-center gap-1">
            {sizes.map(s => (
                <button
                    key={s}
                    onClick={(e) => {
                        e.stopPropagation();
                        onChange(s);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] transition-colors ${
                        size === s
                            ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                            : isDark
                                ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'
                    }`}
                >
                    {s}px
                </button>
            ))}
        </div>
    );
};

export const CanvasNode: React.FC<CanvasNodeProps> = ({
    node,
    isDark,
    updateNode,
    deleteNode,
    viewZoom,
    connections,
    nodes,
    setNodes,
    setConnections,
    generateId,
    selectedNodeId = null,
}) => {
    useUiLanguage();
    const isCanvasNodeSelected = selectedNodeId === node.id;

    /** 解析上游图片输入 / 绘画节点原图（OSS 公网优先，本地优先 convertSrc） */
    const resolveConnectedImageOriginalSource = useCallback(
        async (imageNode: CanvasNodeType): Promise<string | null> => {
            if (imageNode.type === 'gen-image') {
                const oss = getGenNodeOssOriginalUrl(imageNode);
                if (
                    typeof oss === 'string' &&
                    /^https?:\/\//i.test(oss) &&
                    !/\/thumbnails\//i.test(oss)
                ) {
                    return oss;
                }
                const out = getGenImageVideoOutputUrlAndAssetId(imageNode);
                const assetId = out?.assetId?.trim() || '';
                if (isCanvasLocalCacheMode() && assetId) {
                    try {
                        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                        await localCacheManager.ensureRestored();
                        const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
                        if (convertSrc) return convertSrc;
                    } catch {
                        /* fall through */
                    }
                }
                const url = String(out?.url || imageNode.content || '').trim();
                if (!url) return null;
                if (url.startsWith('blob:') && assetId) {
                    const fullBlobUrl = await getFullBlobUrlForDisplayUrl(url, assetId, null);
                    if (fullBlobUrl) return fullBlobUrl;
                }
                return url;
            }

            const settings = (imageNode.settings || {}) as Record<string, unknown>;
            const mediaType = String(settings.mediaType || 'image').toLowerCase();
            if (mediaType !== 'image') return null;

            const ossRemote = getInputImageOssRemoteUrl(imageNode);
            if (typeof ossRemote === 'string' && /^https?:\/\//i.test(ossRemote)) return ossRemote;

            const originalBlob = typeof settings._blobUrl === 'string' ? settings._blobUrl.trim() : '';
            if (originalBlob.startsWith('blob:')) return originalBlob;

            const display = typeof imageNode.content === 'string' ? imageNode.content : '';
            if (display.startsWith('blob:')) {
                const assetIdHint =
                    (imageNode as { _contentAssetId?: string })._contentAssetId ||
                    (typeof settings._contentAssetId === 'string' ? settings._contentAssetId : '') ||
                    (typeof settings._assetId === 'string' ? settings._assetId : '');
                const localRelPathHint =
                    typeof settings._compactOriginalRelPath === 'string'
                        ? settings._compactOriginalRelPath
                        : null;
                const fullBlobUrl = await getFullBlobUrlForDisplayUrl(
                    display,
                    assetIdHint || null,
                    localRelPathHint,
                );
                if (fullBlobUrl) return fullBlobUrl;
            }
            return display || null;
        },
        [],
    );

    // 获取所有连接的图片输入 / 绘画节点（创建画板后把图导入画布）
    const connectedImageNodes = useMemo(() => {
        return connections
            .filter((c) => c.to === node.id)
            .map((c) => {
                const source = nodes.find((n) => n.id === c.from);
                if (!source) return undefined;
                if (source.type === 'input-image' || source.type === 'gen-image') return source;
                return undefined;
            })
            .filter((n): n is CanvasNodeType => n !== undefined && n !== null);
    }, [connections, nodes, node.id]);

    const connectedSourcePreviewUrl = useMemo(() => {
        const source = connectedImageNodes[0];
        if (!source) return '';
        if (typeof source.content === 'string' && source.content.trim()) return source.content.trim();
        if (source.type === 'gen-image') {
            return String(getGenImageVideoOutputUrlAndAssetId(source)?.url || '').trim();
        }
        return '';
    }, [connectedImageNodes]);
    
    // 获取画板数据
    const canvasData = (node.settings?.canvasData as CanvasData) || {
        strokes: [],
        maskStrokes: [],
        textElements: [],
        images: [],
        backgroundColor: 'transparent',
        aspectRatio: '1:1',
        width: node.width,
        height: node.height,
    };
    
    // 【新增】跟踪已导入的节点 ID（使用 ref 避免重复导入）
    // 【修复】视口剪裁卸挂后 remount 时，先从已持久化的 images 回填，避免再导入一份
    const importedNodeIdsRef = useRef<Set<string>>(new Set());
    const importInFlightRef = useRef<Set<string>>(new Set());

    // 从已有画板图片回填导入记录（应对可见区卸载/重新挂载）
    // 若同来源已有多份（历史视口剪裁 bug），挂载时清掉多余一份
    useEffect(() => {
        const seenSourceIds = new Set<string>();
        const keepImages: ImageData[] = [];
        const dropLayerIds = new Set<string>();
        let hasDup = false;

        for (const img of canvasData.images) {
            const sourceId = extractImportedSourceNodeId(img.id);
            if (sourceId) {
                importedNodeIdsRef.current.add(sourceId);
                if (seenSourceIds.has(sourceId)) {
                    hasDup = true;
                    if (img.layerId) dropLayerIds.add(img.layerId);
                    continue;
                }
                seenSourceIds.add(sourceId);
            }
            keepImages.push(img);
        }

        if (!hasDup) return;

        const keepLayers = (canvasData.layers || []).filter((l) => !dropLayerIds.has(l.id));
        setNodes((prev) =>
            prev.map((n) => {
                if (n.id !== node.id) return n;
                const prevData = (n.settings?.canvasData as CanvasData) || canvasData;
                return {
                    ...n,
                    settings: {
                        ...n.settings,
                        canvasData: {
                            ...prevData,
                            images: keepImages,
                            layers: keepLayers,
                        },
                    },
                };
            })
        );
        // 仅在挂载时清理历史重复；依赖固定为节点 id
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [node.id]);

    // 图片列表变化时同步导入记录（含本会话新增）
    useEffect(() => {
        for (const img of canvasData.images) {
            const sourceId = extractImportedSourceNodeId(img.id);
            if (sourceId) importedNodeIdsRef.current.add(sourceId);
        }
    }, [canvasData.images]);
    
    // 【新增】自动导入连接的图片输入节点内容
    useEffect(() => {
        if (!connectedImageNodes.length) return;

        const editorW = node.width;
        const editorH = Math.max(1, node.height - CANVAS_NODE_CHROME_H);
        
        // 检查是否有新连接的图片需要导入
        const newImages: ImageData[] = [];
        const newLayers: LayerInfo[] = []; // 【新增】收集新创建的图层
        const imageLoadPromises: Promise<void>[] = [];
        
        connectedImageNodes.forEach((imageNode, index) => {
            const hasLikelySource =
                (typeof imageNode.content === 'string' && imageNode.content.trim()) ||
                imageNode.type === 'gen-image';
            if (!hasLikelySource) return;
            
            // 已导入 / 导入中 / 画板里已有该来源图 → 跳过（防视口剪裁回来重复创建）
            if (
                importedNodeIdsRef.current.has(imageNode.id) ||
                importInFlightRef.current.has(imageNode.id) ||
                hasImportedImageFromNode(canvasData.images, imageNode.id)
            ) {
                importedNodeIdsRef.current.add(imageNode.id);
                return;
            }
            
            // 标记为已导入 / 进行中
            importedNodeIdsRef.current.add(imageNode.id);
            importInFlightRef.current.add(imageNode.id);
            
            // 【优化】导入画板时压缩到约 1MB，避免大图导致显示异常
            const loadPromise = (async () => {
                let srcToUse: string;
                let revokeOriginalUrl: string | null = null;
                try {
                    const originalSource = await resolveConnectedImageOriginalSource(imageNode);
                    if (!originalSource) {
                        // 解析失败允许后续 content/OSS 就绪后重试
                        importedNodeIdsRef.current.delete(imageNode.id);
                        return;
                    }
                    const nodeOriginalBlob =
                        typeof ((imageNode.settings as Record<string, unknown> | undefined)?._blobUrl) === 'string'
                            ? String((imageNode.settings as Record<string, unknown> | undefined)?._blobUrl)
                            : '';
                    revokeOriginalUrl =
                        originalSource.startsWith('blob:') &&
                        originalSource !== imageNode.content &&
                        originalSource !== nodeOriginalBlob
                            ? originalSource
                            : null;
                    try {
                        srcToUse = await compressImageForCanvas(originalSource);
                    } catch (e) {
                        console.error('[CanvasNode] 图片压缩失败，使用原图:', e);
                        srcToUse = originalSource;
                    }
                    await new Promise<void>((resolve) => {
                        const img = new Image();
                        img.onload = () => {
                            // 计算等比例缩放后的尺寸（相对编辑区，不含顶/底栏）
                            const maxWidth = editorW * 0.7;
                            const maxHeight = editorH * 0.7;
                            
                            let scaledWidth = img.width;
                            let scaledHeight = img.height;
                            
                            const widthRatio = maxWidth / img.width;
                            const heightRatio = maxHeight / img.height;
                            const scale = Math.min(widthRatio, heightRatio, 1);
                            
                            scaledWidth = img.width * scale;
                            scaledHeight = img.height * scale;
                            
                            const initialX = (editorW - scaledWidth) / 2;
                            const initialY = (editorH - scaledHeight) / 2;
                            
                            const offsetX = index * 30;
                            const offsetY = index * 30;
                            
                            const stamp = Date.now();
                            const imageLayerId = `layer-image-${imageNode.id}-${stamp}`;
                            const layers = canvasData.layers || [];
                            const maxZIndex = layers.length > 0 ? Math.max(...layers.map(l => l.zIndex)) : -1;
                            const newLayer: LayerInfo = {
                                id: imageLayerId,
                                name: `图片 ${index + 1}`,
                                visible: true,
                                locked: false,
                                zIndex: maxZIndex + 1 + index,
                            };
                            
                            const newImage: ImageData = {
                                id: `imported-${imageNode.id}-${stamp}`,
                                x: initialX + offsetX,
                                y: initialY + offsetY,
                                width: scaledWidth,
                                height: scaledHeight,
                                src: srcToUse,
                                opacity: 1.0,
                                rotation: 0,
                                contentWidth: undefined,
                                contentHeight: undefined,
                                contentX: 0,
                                contentY: 0,
                                layerId: imageLayerId,
                            };
                            
                            newImages.push(newImage);
                            newLayers.push(newLayer);
                            if (revokeOriginalUrl) {
                                try {
                                    URL.revokeObjectURL(revokeOriginalUrl);
                                } catch {
                                    /* ignore */
                                }
                            }
                            resolve();
                        };
                        
                        img.onerror = () => {
                            console.error('[CanvasNode] 图片加载失败:', imageNode.id);
                            if (revokeOriginalUrl) {
                                try {
                                    URL.revokeObjectURL(revokeOriginalUrl);
                                } catch {
                                    /* ignore */
                                }
                            }
                            resolve();
                        };
                        
                        img.src = srcToUse;
                    });
                } finally {
                    importInFlightRef.current.delete(imageNode.id);
                }
            })();
            
            imageLoadPromises.push(loadPromise);
        });
        
        // 用 setNodes 原子合并，避免 remount 后闭包 / 并发写入再叠一份图
        Promise.all(imageLoadPromises).then(() => {
            if (newImages.length === 0) return;
            setNodes((prev) =>
                prev.map((n) => {
                    if (n.id !== node.id) return n;
                    const prevData = (n.settings?.canvasData as CanvasData) || canvasData;
                    const prevImages = prevData.images || [];
                    const prevLayers = prevData.layers || [];
                    const imagesToAdd = newImages.filter((img) => {
                        const sourceId = extractImportedSourceNodeId(img.id);
                        return !sourceId || !hasImportedImageFromNode(prevImages, sourceId);
                    });
                    if (imagesToAdd.length === 0) return n;
                    const layerIds = new Set(imagesToAdd.map((img) => img.layerId).filter(Boolean));
                    const layersToAdd = newLayers.filter((l) => layerIds.has(l.id) && !prevLayers.some((pl) => pl.id === l.id));
                    return {
                        ...n,
                        settings: {
                            ...n.settings,
                            canvasData: {
                                ...prevData,
                                images: [...prevImages, ...imagesToAdd],
                                layers: [...prevLayers, ...layersToAdd],
                            },
                        },
                    };
                })
            );
        });
    }, [
        connectedImageNodes
            .map((n) => `${n.id}-${n.type}-${n.content || ''}-${getGenNodeOssOriginalUrl(n) || ''}`)
            .join(','),
        node.width,
        node.height,
        node.id,
        canvasData.images,
        canvasData.layers,
        setNodes,
        resolveConnectedImageOriginalSource,
    ]);
    
    // 清理已删除连接的节点 ID（仅在断开连接时允许再次导入）
    useEffect(() => {
        const currentNodeIds = new Set(connectedImageNodes.map(n => n.id));
        importedNodeIdsRef.current.forEach(nodeId => {
            if (!currentNodeIds.has(nodeId)) {
                importedNodeIdsRef.current.delete(nodeId);
                importInFlightRef.current.delete(nodeId);
            }
        });
    }, [connectedImageNodes.map(n => n.id).join(',')]);
    
    // 【新增】当画板节点连接到图片输入节点时，自动将画板内容传入图片输入节点
    // 获取画板节点连接到的下游图片输入节点
    const downstreamImageNodes = useMemo(() => {
        return connections
            .filter(c => c.from === node.id)
            .map(c => nodes.find(n => n.id === c.to && n.type === 'input-image'))
            .filter((n): n is CanvasNodeType => n !== undefined && n !== null);
    }, [connections, nodes, node.id]);
    
    // 【新增】跟踪已更新的下游节点（避免重复更新）
    const updatedDownstreamNodesRef = useRef<Set<string>>(new Set());
    
    // 【新增】当连接建立时，自动更新下游图片输入节点
    useEffect(() => {
        if (!downstreamImageNodes.length) {
            updatedDownstreamNodesRef.current.clear();
            return;
        }
        
        // 检查是否有新的连接
        const currentConnectionIds = downstreamImageNodes.map(n => n.id);
        const newConnectionIds = currentConnectionIds.filter(
            id => !updatedDownstreamNodesRef.current.has(id)
        );
        
        if (newConnectionIds.length > 0) {
            // 检查画板是否有内容（避免空画板也更新）
            const hasContent = canvasData.strokes.length > 0 || 
                              canvasData.textElements.length > 0 || 
                              canvasData.images.length > 0;
            
            if (!hasContent) {
                // 画板为空，标记为已更新但不执行更新
                newConnectionIds.forEach(id => updatedDownstreamNodesRef.current.add(id));
                return;
            }
            
            // 标记为已更新
            newConnectionIds.forEach(id => updatedDownstreamNodesRef.current.add(id));
            
            // 更新新连接的图片输入节点
            const newConnections = downstreamImageNodes.filter(n => 
                newConnectionIds.includes(n.id)
            );
            
            (async () => {
                try {
                    const { width: exportW, height: exportH } = getCanvasNodeEditorSize(node.width, node.height);
                    const canvasImage = await drawCanvasToImage(
                        canvasData,
                        exportW,
                        exportH,
                        false,
                        true // 使用编辑区实际尺寸，避免顶/底栏变成黑边
                    );
                    
                    // 更新新连接的图片输入节点
                    newConnections.forEach(imageNode => {
                        updateNode(imageNode.id, {
                            content: canvasImage,
                        });
                    });
                } catch (error) {
                    console.error('[CanvasNode] 自动更新下游图片输入节点失败:', error);
                }
            })();
        }
        
        // 清理已断开连接的节点
        const currentNodeIds = new Set(currentConnectionIds);
        updatedDownstreamNodesRef.current.forEach(nodeId => {
            if (!currentNodeIds.has(nodeId)) {
                updatedDownstreamNodesRef.current.delete(nodeId);
            }
        });
    }, [downstreamImageNodes.map(n => n.id).join(','), node.width, node.height, updateNode]);
    
    // 工具状态
    const [activeTool, setActiveTool] = useState<ToolType>(ToolType.SELECT);
    const [selectedImageIdFromEditor, setSelectedImageIdFromEditor] = useState<string | null>(null);

    useEffect(() => {
        if (!isCanvasNodeSelected) {
            setSelectedImageIdFromEditor(null);
        }
    }, [isCanvasNodeSelected]);
    const [showLayerPanel, setShowLayerPanel] = useState(false); // 【新增】图层面板显示状态
    const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null); // 【新增】选中的图层ID
    const toolbarRef = useRef<HTMLDivElement>(null); // 【新增】工具栏引用，用于自动调整节点宽度
    const [brushSettings, setBrushSettings] = useState<BrushSettings>({
        color: '#ef4444',
        width: 4,
        opacity: 1.0,
    });
    const [textSettings, setTextSettings] = useState<TextSettings>({
        color: '#ffffff',
        fontFamily: 'sans',
        fontSize: 'M',
        align: 'left',
        opacity: 1.0,
    });
    const [eraserSettings, setEraserSettings] = useState<EraserSettings>({
        size: 20, // 默认橡皮擦大小
    });
    // 【新增】几何图形设置
    const [shapeSettings, setShapeSettings] = useState<ShapeSettings>({
        type: 'rectangle',
        color: '#3b82f6',
        fillMode: 'stroke',
        strokeWidth: 2,
        opacity: 1.0,
    });
    // 【新增】火柴人设置
    const [stickFigureSettings, setStickFigureSettings] = useState<StickFigureSettings>({
        color: '#000000',
        strokeWidth: 2,
        opacity: 1.0,
    });
    
    // 【新增】自动调整节点宽度以适应工具栏内容
    useEffect(() => {
        const toolbar = toolbarRef.current;
        if (!toolbar) return;
        
        // 延迟检查，确保DOM已更新
        const checkTimer = setTimeout(() => {
            const toolbarScrollWidth = toolbar.scrollWidth;
            const toolbarClientWidth = toolbar.clientWidth;
            
            // 如果工具栏内容溢出，增加节点宽度
            if (toolbarScrollWidth > toolbarClientWidth + 10) {
                const neededWidth = Math.min(toolbarScrollWidth + 60, 1200); // 最大1200px，增加padding
                if (neededWidth > node.width) {
                    updateNode(node.id, { width: neededWidth });
                }
            }
        }, 100);
        
        return () => clearTimeout(checkTimer);
    }, [node.id, node.width, updateNode, activeTool, selectedImageIdFromEditor, showLayerPanel]);
    
    // 【PureRef 风格】按 T 键切换到文字注释工具，方便在画布任意位置添加备注
    // 使用 capture 阶段监听，避免被 React Flow 等其它 keydown 逻辑拦截
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 't' && e.key !== 'T') return;
            const el = e.target as HTMLElement | null;
            if (el?.closest?.('input, textarea, [contenteditable="true"]')) return;
            e.preventDefault();
            e.stopPropagation();
            setActiveTool(ToolType.TEXT);
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, []);
    
    // 更新画板数据
    const handleCanvasUpdate = useCallback((updates: Partial<CanvasData>) => {
        updateNode(node.id, {
            settings: {
                ...node.settings,
                canvasData: {
                    ...canvasData,
                    ...updates,
                },
            },
        });
    }, [node.id, node.settings, canvasData, updateNode]);
    
    // 【新增】初始化图层（如果没有图层，创建默认图层）
    useEffect(() => {
        if (!canvasData.layers || canvasData.layers.length === 0) {
            const defaultLayer: LayerInfo = {
                id: 'layer-default',
                name: '图层 1',
                visible: true,
                locked: false,
                zIndex: 0,
            };
            // 直接调用 updateNode 避免依赖 handleCanvasUpdate
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    canvasData: {
                        ...canvasData,
                        layers: [defaultLayer],
                    },
                },
            });
        }
    }, []); // 只在组件挂载时执行一次
    
    // 【新增】获取当前活动图层（优先使用选中的图层，否则使用 zIndex 最大的可见未锁定图层）
    const activeLayer = useMemo(() => {
        const layers = canvasData.layers || [];
        
        // 如果有选中的图层，且该图层可见未锁定，使用它
        if (selectedLayerId) {
            const selected = layers.find(l => l.id === selectedLayerId);
            if (selected && selected.visible && !selected.locked) {
                return selected;
            }
        }
        
        // 否则使用 zIndex 最大的可见未锁定图层
        return layers
            .filter(l => l.visible && !l.locked)
            .sort((a, b) => b.zIndex - a.zIndex)[0] || layers[0];
    }, [canvasData.layers, selectedLayerId]);
    
    // 【新增】图层管理函数
    const handleUpdateLayer = useCallback((layerId: string, updates: Partial<LayerInfo>) => {
        const layers = canvasData.layers || [];
        const newLayers = layers.map(l => 
            l.id === layerId ? { ...l, ...updates } : l
        );
        handleCanvasUpdate({ layers: newLayers });
    }, [canvasData.layers, handleCanvasUpdate]);
    
    // 【新增】批量更新图层
    const handleUpdateLayers = useCallback((updates: { layerId: string; updates: Partial<LayerInfo> }[]) => {
        const layers = canvasData.layers || [];
        const updateMap = new Map(updates.map(u => [u.layerId, u.updates]));
        const newLayers = layers.map(l => {
            const layerUpdates = updateMap.get(l.id);
            return layerUpdates ? { ...l, ...layerUpdates } : l;
        });
        handleCanvasUpdate({ layers: newLayers });
    }, [canvasData.layers, handleCanvasUpdate]);
    
    const handleDeleteLayer = useCallback((layerId: string) => {
        const layers = canvasData.layers || [];
        const newLayers = layers.filter(l => l.id !== layerId);
        
        // 删除该图层上的所有元素
        const newStrokes = canvasData.strokes.filter(s => s.layerId !== layerId);
        const newTexts = canvasData.textElements.filter(t => t.layerId !== layerId);
        const newImages = canvasData.images.filter(i => i.layerId !== layerId);
        const newShapes = (canvasData.shapes || []).filter(s => s.layerId !== layerId);
        const newFigures = (canvasData.stickFigures || []).filter(f => f.layerId !== layerId);
        
        handleCanvasUpdate({
            layers: newLayers,
            strokes: newStrokes,
            textElements: newTexts,
            images: newImages,
            shapes: newShapes,
            stickFigures: newFigures,
        });
    }, [canvasData, handleCanvasUpdate]);
    
    const handleMoveLayer = useCallback((layerId: string, direction: 'up' | 'down') => {
        const layers = canvasData.layers || [];
        const sortedLayers = [...layers].sort((a, b) => b.zIndex - a.zIndex);
        const currentIndex = sortedLayers.findIndex(l => l.id === layerId);
        
        if (currentIndex === -1) return;
        
        if (direction === 'up' && currentIndex > 0) {
            // 与上一个图层交换 zIndex
            const targetLayer = sortedLayers[currentIndex - 1];
            const currentLayer = sortedLayers[currentIndex];
            const tempZIndex = currentLayer.zIndex;
            
            const newLayers = layers.map(l => {
                if (l.id === currentLayer.id) return { ...l, zIndex: targetLayer.zIndex };
                if (l.id === targetLayer.id) return { ...l, zIndex: tempZIndex };
                return l;
            });
            
            handleCanvasUpdate({ layers: newLayers });
        } else if (direction === 'down' && currentIndex < sortedLayers.length - 1) {
            // 与下一个图层交换 zIndex
            const targetLayer = sortedLayers[currentIndex + 1];
            const currentLayer = sortedLayers[currentIndex];
            const tempZIndex = currentLayer.zIndex;
            
            const newLayers = layers.map(l => {
                if (l.id === currentLayer.id) return { ...l, zIndex: targetLayer.zIndex };
                if (l.id === targetLayer.id) return { ...l, zIndex: tempZIndex };
                return l;
            });
            
            handleCanvasUpdate({ layers: newLayers });
        }
    }, [canvasData.layers, handleCanvasUpdate]);
    
    const handleCreateLayer = useCallback(() => {
        const layers = canvasData.layers || [];
        const maxZIndex = layers.length > 0 ? Math.max(...layers.map(l => l.zIndex)) : -1;
        const newLayerId = `layer-${Date.now()}`;
        const newLayer: LayerInfo = {
            id: newLayerId,
            name: `图层 ${layers.length + 1}`,
            visible: true,
            locked: false,
            zIndex: maxZIndex + 1,
        };
        handleCanvasUpdate({ layers: [...layers, newLayer] });
        // 【新增】自动选中新创建的图层
        setSelectedLayerId(newLayerId);
    }, [canvasData.layers, handleCanvasUpdate]);
    
    // 【新增】选中图片的旋转与翻转（供底部工具栏调用）
    const handleSetImageRotation = useCallback((angleDeg: number) => {
        if (!selectedImageIdFromEditor) return;
        const normalized = ((angleDeg % 360) + 360) % 360;
        const newImages = canvasData.images.map(img =>
            img.id === selectedImageIdFromEditor
                ? { ...img, rotation: normalized }
                : img
        );
        handleCanvasUpdate({ images: newImages });
    }, [selectedImageIdFromEditor, canvasData.images, handleCanvasUpdate]);
    
    const handleRotateImage = useCallback((deltaDeg: number) => {
        if (!selectedImageIdFromEditor) return;
        const img = canvasData.images.find(i => i.id === selectedImageIdFromEditor);
        handleSetImageRotation((img?.rotation ?? 0) + deltaDeg);
    }, [selectedImageIdFromEditor, canvasData.images, handleSetImageRotation]);
    
    const handleFlipImageHorizontal = useCallback(() => {
        if (!selectedImageIdFromEditor) return;
        const newImages = canvasData.images.map(img =>
            img.id === selectedImageIdFromEditor
                ? { ...img, flipHorizontal: !img.flipHorizontal }
                : img
        );
        handleCanvasUpdate({ images: newImages });
    }, [selectedImageIdFromEditor, canvasData.images, handleCanvasUpdate]);
    
    const handleFlipImageVertical = useCallback(() => {
        if (!selectedImageIdFromEditor) return;
        const newImages = canvasData.images.map(img =>
            img.id === selectedImageIdFromEditor
                ? { ...img, flipVertical: !img.flipVertical }
                : img
        );
        handleCanvasUpdate({ images: newImages });
    }, [selectedImageIdFromEditor, canvasData.images, handleCanvasUpdate]);
    
    // 【新增】选中图层的回调
    const handleSelectLayer = useCallback((layerId: string | null) => {
        setSelectedLayerId(layerId);
    }, []);

    /** 编辑区宽高（不含顶/底栏）——导出与摆图以此为准避免黑边 */
    const getEditorSize = useCallback(
        () => getCanvasNodeEditorSize(node.width, node.height),
        [node.width, node.height]
    );

    /** 解析输入图上已显示的原尺寸（settings.imageSize），没有则回退测 natural */
    const resolveOriginalExportSize = useCallback(async (): Promise<{ w: number; h: number } | null> => {
        const { parseImageSizeString } = await import('../../utils/cropAspectRatioRecommend');

        // 优先：连接的输入图节点上已显示的 imageSize
        for (const imageNode of connectedImageNodes) {
            const fromLabel = parseImageSizeString(
                (imageNode.settings as Record<string, unknown> | undefined)?.imageSize
            );
            if (fromLabel) return fromLabel;
        }

        // 其次：从选中/导入图或连接原图测 natural
        let src = '';
        const targetImage =
            (selectedImageIdFromEditor
                ? canvasData.images.find((i) => i.id === selectedImageIdFromEditor)
                : undefined) ||
            canvasData.images.find((i) => extractImportedSourceNodeId(i.id)) ||
            canvasData.images[0];
        if (targetImage?.src) src = targetImage.src;

        if (!src && connectedImageNodes[0]) {
            const originalSource = await resolveConnectedImageOriginalSource(connectedImageNodes[0]);
            if (originalSource) src = originalSource;
        }
        if (!src) return null;

        try {
            const natural = await loadImageNaturalSize(src);
            if (natural.width > 0 && natural.height > 0) {
                return { w: Math.round(natural.width), h: Math.round(natural.height) };
            }
        } catch {
            /* ignore */
        }
        return null;
    }, [
        connectedImageNodes,
        selectedImageIdFromEditor,
        canvasData.images,
        resolveConnectedImageOriginalSource,
    ]);

    /**
     * 原尺寸导出：裁当前图片在画板上的内容框 → 拉到输入图原像素尺寸 → 创建图片输入节点（无黑边）
     */
    const handleExportAtOriginalSize = useCallback(async () => {
        try {
            const originalSize = await resolveOriginalExportSize();
            if (!originalSize) {
                console.warn('[CanvasNode] 原尺寸导出：无法解析原尺寸');
                return;
            }
            const { w: origW, h: origH } = originalSize;

            const region = pickCanvasExportImageRegion(
                canvasData.images,
                selectedImageIdFromEditor
            );
            if (!region) {
                console.warn('[CanvasNode] 原尺寸导出：画板内没有可导出的图片');
                return;
            }

            const { width: editorW, height: editorH } = getEditorSize();
            const blob = await drawCanvasRegionToBlob(
                canvasData,
                editorW,
                editorH,
                region,
                origW,
                origH
            );
            if (!blob?.size) return;

            const {
                buildDoodleInputImageBaseSettings,
                persistDoodleBlobToInputImageNode,
            } = await import('../../utils/doodleInputImageExport');
            const { OSS_UPLOADING_SETTING_KEY } = await import('../../utils/globalOssMaterial');
            const { isGlobalOssUploadEnabled } = await import('../../utils/mediaHostingOss');

            const displaySize = calcInputImageNodeDisplaySize(origW, origH);
            const baseSettings = {
                ...buildDoodleInputImageBaseSettings(blob, origW, origH),
                ratio: `${origW}:${origH}`,
                imageSize: `${origW}×${origH}`,
            };
            const newId = generateId();
            const offset = 60;

            setNodes((prev) => {
                const newNode = createNode(
                    newId,
                    'input-image',
                    node.x + node.width + offset,
                    node.y,
                    undefined,
                    undefined,
                    prev,
                );
                newNode.width = displaySize.width;
                newNode.height = displaySize.height;
                newNode.settings = isGlobalOssUploadEnabled()
                    ? { ...baseSettings, [OSS_UPLOADING_SETTING_KEY]: true }
                    : baseSettings;
                return [...prev, newNode];
            });

            await persistDoodleBlobToInputImageNode({
                blob,
                nodeId: newId,
                wPx: origW,
                hPx: origH,
                setNodes,
                baseSettings,
                assetId: `canvas_orig_${newId}`,
                ossFileName: `canvas_orig_${newId}.png`,
                sourceLabel: 'file://canvas-original-export',
            });
        } catch (error) {
            console.error('[CanvasNode] 原尺寸导出失败:', error);
        }
    }, [
        resolveOriginalExportSize,
        getEditorSize,
        canvasData,
        selectedImageIdFromEditor,
        generateId,
        node.x,
        node.y,
        node.width,
        setNodes,
    ]);
    
    // 下载画板内容（使用编辑区尺寸，不含顶/底栏）并在画布上生成图片输入节点
    const handleDownload = useCallback(async () => {
        try {
            const { width: exportW, height: exportH } = getEditorSize();
            const canvasImage = await drawCanvasToImage(
                canvasData,
                exportW,
                exportH,
                false,
                true // 【优化】使用实际编辑区尺寸
            );
            if (!canvasImage) return;

            // 保留原有的下载行为
            const a = document.createElement('a');
            a.href = canvasImage;
            a.download = `canvas-${node.id}.png`;
            a.click();

            const response = await fetch(canvasImage);
            const blob = await response.blob();
            if (!blob?.size) return;

            const {
                buildDoodleInputImageBaseSettings,
                persistDoodleBlobToInputImageNode,
            } = await import('../../utils/doodleInputImageExport');
            const { OSS_UPLOADING_SETTING_KEY } = await import('../../utils/globalOssMaterial');
            const { isGlobalOssUploadEnabled } = await import('../../utils/mediaHostingOss');

            const wPx = exportW;
            const hPx = exportH;
            const displaySize = calcInputImageNodeDisplaySize(wPx, hPx);
            const baseSettings = {
                ...buildDoodleInputImageBaseSettings(blob, wPx, hPx),
                ratio: canvasData.aspectRatio || '1:1',
            };
            const newId = generateId();
            const offset = 60;

            setNodes((prev) => {
                const newNode = createNode(
                    newId,
                    'input-image',
                    node.x + node.width + offset,
                    node.y,
                    undefined,
                    undefined,
                    prev,
                );
                newNode.width = displaySize.width;
                newNode.height = displaySize.height;
                newNode.settings = isGlobalOssUploadEnabled()
                    ? { ...baseSettings, [OSS_UPLOADING_SETTING_KEY]: true }
                    : baseSettings;
                return [...prev, newNode];
            });

            await persistDoodleBlobToInputImageNode({
                blob,
                nodeId: newId,
                wPx,
                hPx,
                setNodes,
                baseSettings,
                assetId: `canvas_export_${newId}`,
                ossFileName: `canvas_export_${newId}.png`,
                sourceLabel: 'file://canvas-export',
            });
        } catch (error) {
            console.error('[CanvasNode] 下载画板失败:', error);
        }
    }, [
        canvasData,
        getEditorSize,
        node.width,
        node.id,
        node.x,
        node.y,
        generateId,
        setNodes,
    ]);
    
    return (
        <div
            className={`relative w-full h-full flex flex-col rounded-2xl overflow-hidden ${
                isDark ? 'bg-[#1f1f1f]' : 'bg-zinc-100'
            }`}
        >
            {/* 顶部标题栏 */}
            <div className={`h-6 flex-shrink-0 border-b ${
                isDark
                    ? 'bg-[#1f1f1f]/90 border-zinc-800'
                    : 'bg-zinc-50 border-zinc-200'
            }`} title={tUi("画板节点")} />
            
            {/* 主画布区域 */}
            <div
                className="flex-1 relative overflow-hidden"
                style={{
                    backgroundColor: canvasData.backgroundColor === 'transparent'
                        ? 'transparent'
                        : canvasData.backgroundColor || (isDark ? '#171717' : '#f4f4f5'),
                }}
            >
                {/* 网格背景 */}
                <div
                    className="absolute inset-0 opacity-10 pointer-events-none"
                    style={{
                        backgroundImage: 'radial-gradient(#fff 1px, transparent 1px)',
                        backgroundSize: '20px 20px',
                    }}
                />
                
                {/* 源图片背景层（显示第一个连接的图片作为背景参考，如果有图片元素则不显示） */}
                {connectedSourcePreviewUrl && canvasData.images.length === 0 && (
                    <img
                        src={connectedSourcePreviewUrl}
                        className="absolute inset-0 w-full h-full object-contain opacity-20 pointer-events-none"
                        alt={tUi("源图片背景")}
                    />
                )}
                
                {/* 画板编辑器 */}
                <CanvasEditor
                    width={node.width}
                    height={Math.max(1, node.height - CANVAS_NODE_CHROME_H)} // 减去顶栏+底栏，与导出一致
                    canvasData={canvasData}
                    onUpdate={handleCanvasUpdate}
                    isDark={isDark}
                    activeTool={activeTool}
                    brushSettings={brushSettings}
                    textSettings={textSettings}
                    eraserSettings={eraserSettings}
                    shapeSettings={shapeSettings}
                    stickFigureSettings={stickFigureSettings}
                    viewZoom={viewZoom}
                    activeLayerId={activeLayer?.id} // 【新增】传递当前活动图层ID
                    onSelectLayer={handleSelectLayer} // 【新增】传递选中图层的回调
                    onSelectImage={setSelectedImageIdFromEditor}
                    keyboardActive={isCanvasNodeSelected}
                />
            </div>
            
            {/* 底部工具栏 - 居中显示 */}
            <div 
                ref={toolbarRef}
                className={`h-10 flex items-center justify-center gap-2 px-3 border-t ${
                    isDark
                        ? 'bg-[#1f1f1f]/90 border-zinc-800'
                        : 'bg-zinc-50 border-zinc-200'
                }`}
            >
                {/* 工具按钮组 */}
                <div className="flex items-center gap-1">
                    <ToolButton
                        tool={ToolType.SELECT}
                        activeTool={activeTool}
                        onClick={() => setActiveTool(ToolType.SELECT)}
                        icon={<MousePointer2 size={16} />}
                        isDark={isDark}
                    />
                    <ToolButton
                        tool={ToolType.PEN}
                        activeTool={activeTool}
                        onClick={() => setActiveTool(ToolType.PEN)}
                        icon={<PenTool size={16} />}
                        isDark={isDark}
                    />
                    <ToolButton
                        tool={ToolType.SHAPE}
                        activeTool={activeTool}
                        onClick={() => setActiveTool(ToolType.SHAPE)}
                        icon={<Square size={16} />}
                        isDark={isDark}
                    />
                    <ToolButton
                        tool={ToolType.STICK_FIGURE}
                        activeTool={activeTool}
                        onClick={() => setActiveTool(ToolType.STICK_FIGURE)}
                        icon={<User size={16} />}
                        isDark={isDark}
                    />
                    <ToolButton
                        tool={ToolType.TEXT}
                        activeTool={activeTool}
                        onClick={() => setActiveTool(ToolType.TEXT)}
                        icon={<Type size={16} />}
                        isDark={isDark}
                        title={tUi("文字注释 (T)")}
                    />
                    <ToolButton
                        tool={ToolType.ERASER}
                        activeTool={activeTool}
                        onClick={() => setActiveTool(ToolType.ERASER)}
                        icon={<Eraser size={16} />}
                        isDark={isDark}
                    />
                </div>
                
                {/* 【新增】选中图片时的旋转（滑竿）与翻转 */}
                {selectedImageIdFromEditor && activeTool === ToolType.SELECT && (() => {
                    const selectedImg = canvasData.images.find(i => i.id === selectedImageIdFromEditor);
                    const rotationDeg = selectedImg ? ((selectedImg.rotation ?? 0) + 360) % 360 : 0;
                    return (
                        <div className={`flex items-center gap-2 ml-2 pl-2 border-l ${isDark ? 'border-zinc-700' : 'border-zinc-300'}`}>
                            <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tUi("旋转")}</span>
                            <input
                                type="range"
                                min={0}
                                max={360}
                                value={rotationDeg}
                                onChange={(e) => {
                                    e.stopPropagation();
                                    handleSetImageRotation(Number(e.target.value));
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className={`w-20 h-1.5 rounded-full appearance-none cursor-pointer accent-blue-500 ${
                                    isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                                }`}
                                title={`${Math.round(rotationDeg)}°`}
                            />
                            <span className={`text-[10px] w-8 shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{Math.round(rotationDeg)}°</span>
                            <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleFlipImageHorizontal(); }}
                                className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200' : 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-800'}`}
                                title={tUi("水平翻转")}
                            >
                                <FlipHorizontal size={16} />
                            </button>
                            <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleFlipImageVertical(); }}
                                className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200' : 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-800'}`}
                                title={tUi("垂直翻转")}
                            >
                                <FlipVertical size={16} />
                            </button>
                        </div>
                    );
                })()}
                
                {/* 画笔设置（仅在画笔工具时显示） */}
                {activeTool === ToolType.PEN && (
                    <div className={`flex items-center gap-2 ml-2 pl-2 border-l ${
                        isDark ? 'border-zinc-700' : 'border-zinc-300'
                    }`}>
                        <ColorPicker
                            color={brushSettings.color}
                            onChange={(color) => setBrushSettings(prev => ({ ...prev, color }))}
                            isDark={isDark}
                        />
                        <BrushSizeSelector
                            size={brushSettings.width}
                            onChange={(width) => setBrushSettings(prev => ({ ...prev, width }))}
                            isDark={isDark}
                        />
                    </div>
                )}
                
                {/* 文本设置（仅在文本工具时显示） */}
                {activeTool === ToolType.TEXT && (
                    <div className={`flex items-center gap-2 ml-2 pl-2 border-l ${
                        isDark ? 'border-zinc-700' : 'border-zinc-300'
                    }`}>
                        <ColorPicker
                            color={textSettings.color}
                            onChange={(color) => setTextSettings(prev => ({ ...prev, color }))}
                            isDark={isDark}
                        />
                        {/* 字体大小选择器 */}
                        <div className="flex items-center gap-1">
                            {(['S', 'M', 'L', 'XL'] as const).map(size => (
                                <button
                                    key={size}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setTextSettings(prev => ({ ...prev, fontSize: size }));
                                    }}
                                    className={`px-2 py-0.5 rounded text-[10px] transition-colors ${
                                        textSettings.fontSize === size
                                            ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                                            : isDark
                                                ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                                : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'
                                    }`}
                                >
                                    {size}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                
                {/* 橡皮擦设置（仅在橡皮擦工具时显示） */}
                {activeTool === ToolType.ERASER && (
                    <div className={`flex items-center gap-2 ml-2 pl-2 border-l ${
                        isDark ? 'border-zinc-700' : 'border-zinc-300'
                    }`}>
                        <span className={`text-xs ${
                            isDark ? 'text-zinc-400' : 'text-zinc-600'
                        }`}>
                            {tUi("擦除范围:")}</span>
                        <BrushSizeSelector
                            size={eraserSettings.size}
                            onChange={(size) => setEraserSettings(prev => ({ ...prev, size }))}
                            isDark={isDark}
                        />
                    </div>
                )}
                
                {/* 【新增】几何图形设置（仅在几何图形工具时显示） */}
                {activeTool === ToolType.SHAPE && (
                    <div className={`flex items-center gap-2 ml-2 pl-2 border-l ${
                        isDark ? 'border-zinc-700' : 'border-zinc-300'
                    }`}>
                        {/* 图形类型选择 */}
                        <div className="flex items-center gap-1">
                            {[
                                { type: 'rectangle' as const, label: '□' },
                                { type: 'circle' as const, label: '○' },
                                { type: 'triangle' as const, label: '△' },
                                { type: 'line' as const, label: '/' },
                            ].map(({ type, label }) => (
                                <button
                                    key={type}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setShapeSettings(prev => ({ ...prev, type }));
                                    }}
                                    className={`w-6 h-6 flex items-center justify-center rounded text-sm transition-colors ${
                                        shapeSettings.type === type
                                            ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                                            : isDark
                                                ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                                : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'
                                    }`}
                                    title={type}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {/* 填充模式切换 */}
                        <div className="flex items-center gap-1">
                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShapeSettings(prev => ({ ...prev, fillMode: 'stroke' }));
                                }}
                                className={`px-2 py-0.5 rounded text-[10px] transition-colors ${
                                    shapeSettings.fillMode === 'stroke'
                                        ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                                        : isDark
                                            ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                            : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'
                                }`}
                            >
                                {tUi("描边")}</button>
                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShapeSettings(prev => ({ ...prev, fillMode: 'fill' }));
                                }}
                                className={`px-2 py-0.5 rounded text-[10px] transition-colors ${
                                    shapeSettings.fillMode === 'fill'
                                        ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                                        : isDark
                                            ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                            : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'
                                }`}
                            >
                                {tUi("填充")}</button>
                        </div>
                        {/* 颜色选择 */}
                        <ColorPicker
                            color={shapeSettings.color}
                            onChange={(color) => setShapeSettings(prev => ({ ...prev, color }))}
                            isDark={isDark}
                        />
                    </div>
                )}
                
                {/* 【新增】火柴人设置（仅在火柴人工具时显示） */}
                {activeTool === ToolType.STICK_FIGURE && (
                    <div className={`flex items-center gap-2 ml-2 pl-2 border-l ${
                        isDark ? 'border-zinc-700' : 'border-zinc-300'
                    }`}>
                        <span className={`text-xs ${
                            isDark ? 'text-zinc-400' : 'text-zinc-600'
                        }`}>
                            {tUi("空白处双击添加火柴人")}</span>
                        <ColorPicker
                            color={stickFigureSettings.color}
                            onChange={(color) => setStickFigureSettings(prev => ({ ...prev, color }))}
                            isDark={isDark}
                        />
                    </div>
                )}
                
                {/* 操作按钮 */}
                <div className="flex items-center gap-2">
                    {/* 【新增】图层管理按钮 */}
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setShowLayerPanel(!showLayerPanel);
                        }}
                        className={`p-1 rounded transition-colors ${
                            showLayerPanel
                                ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white')
                                : isDark
                                    ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                                    : 'text-zinc-500 hover:text-zinc-700 hover:bg-zinc-200'
                        }`}
                        title={tUi("图层管理")}
                    >
                        <Layers size={14} />
                    </button>
                    {/* 【新增】原尺寸导出：按输入图已显示原像素导出到画布图片输入节点 */}
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            void handleExportAtOriginalSize();
                        }}
                        className={`p-1 rounded transition-colors ${
                            isDark
                                ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                                : 'text-zinc-500 hover:text-zinc-700 hover:bg-zinc-200'
                        }`}
                        title={tUi("原尺寸导出（按输入图原尺寸创建图片输入节点）")}
                    >
                        <Maximize2 size={14} />
                    </button>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            handleDownload();
                        }}
                        className={`px-2 py-1 rounded-lg text-xs transition-colors ${
                            isDark
                                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                        }`}
                    >
                        <Download size={14} />
                    </button>
                </div>
            </div>
            
            {/* 【新增】图层管理面板（底部展开） */}
            {showLayerPanel && (
                <LayerPanel
                    layers={canvasData.layers || []}
                    selectedLayerId={selectedLayerId || undefined} // 【新增】传递选中的图层ID
                    onSelectLayer={handleSelectLayer} // 【新增】传递选中图层的回调
                    onUpdateLayer={handleUpdateLayer}
                    onUpdateLayers={handleUpdateLayers} // 【新增】批量更新
                    onDeleteLayer={handleDeleteLayer}
                    onMoveLayer={handleMoveLayer}
                    onCreateLayer={handleCreateLayer}
                    isDark={isDark}
                />
            )}
        </div>
    );
};

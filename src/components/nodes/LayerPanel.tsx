// 图层管理面板组件（底部横向布局）
import React, { useState } from 'react';
import { Eye, EyeOff, Trash2, Edit2, Check, X, Plus } from 'lucide-react';
import type { LayerInfo } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface LayerPanelProps {
    layers: LayerInfo[];
    selectedLayerId?: string; // 【新增】当前选中的图层ID
    onSelectLayer?: (layerId: string) => void; // 【新增】选中图层的回调
    onUpdateLayer: (layerId: string, updates: Partial<LayerInfo>) => void;
    onUpdateLayers?: (updates: { layerId: string; updates: Partial<LayerInfo> }[]) => void; // 【新增】批量更新
    onDeleteLayer: (layerId: string) => void;
    onMoveLayer: (layerId: string, direction: 'up' | 'down') => void;
    onCreateLayer: () => void;
    isDark: boolean;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({
    layers,
    selectedLayerId, // 【新增】当前选中的图层ID
    onSelectLayer, // 【新增】选中图层的回调
    onUpdateLayer,
    onUpdateLayers, // 【新增】批量更新
    onDeleteLayer,
    onMoveLayer,
    onCreateLayer,
    isDark,
}) => {
    useUiLanguage();
    const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null);
    const [dragOverLayerId, setDragOverLayerId] = useState<string | null>(null);

    // 按 zIndex 排序（从大到小，顶层在左）
    const sortedLayers = [...layers].sort((a, b) => b.zIndex - a.zIndex);

    const handleStartEdit = (layer: LayerInfo) => {
        setEditingLayerId(layer.id);
        setEditingName(layer.name);
    };

    const handleSaveEdit = () => {
        if (editingLayerId && editingName.trim()) {
            onUpdateLayer(editingLayerId, { name: editingName.trim() });
        }
        setEditingLayerId(null);
        setEditingName('');
    };

    const handleCancelEdit = () => {
        setEditingLayerId(null);
        setEditingName('');
    };

    // 拖拽开始
    const handleDragStart = (e: React.DragEvent, layerId: string) => {
        e.stopPropagation(); // 阻止事件冒泡到父组件
        setDraggedLayerId(layerId);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', layerId); // 设置数据，某些浏览器需要这个
    };

    // 拖拽经过
    const handleDragOver = (e: React.DragEvent, layerId: string) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (draggedLayerId && draggedLayerId !== layerId) {
            setDragOverLayerId(layerId);
        }
    };

    // 拖拽离开
    const handleDragLeave = () => {
        setDragOverLayerId(null);
    };

    // 放置
    const handleDrop = (e: React.DragEvent, targetLayerId: string) => {
        e.preventDefault();
        e.stopPropagation();
        
        if (!draggedLayerId || draggedLayerId === targetLayerId) {
            setDraggedLayerId(null);
            setDragOverLayerId(null);
            return;
        }

        // 交换两个图层的 zIndex
        const draggedLayer = layers.find(l => l.id === draggedLayerId);
        const targetLayer = layers.find(l => l.id === targetLayerId);
        
        if (draggedLayer && targetLayer) {
            const tempZIndex = draggedLayer.zIndex;
            
            // 使用批量更新（如果可用）
            if (onUpdateLayers) {
                onUpdateLayers([
                    { layerId: draggedLayerId, updates: { zIndex: targetLayer.zIndex } },
                    { layerId: targetLayerId, updates: { zIndex: tempZIndex } },
                ]);
            } else {
                // 降级方案：逐个更新
                onUpdateLayer(draggedLayerId, { zIndex: targetLayer.zIndex });
                setTimeout(() => {
                    onUpdateLayer(targetLayerId, { zIndex: tempZIndex });
                }, 0);
            }
        }

        setDraggedLayerId(null);
        setDragOverLayerId(null);
    };

    // 拖拽结束
    const handleDragEnd = () => {
        setDraggedLayerId(null);
        setDragOverLayerId(null);
    };

    return (
        <div className={`h-32 flex flex-col border-t ${
            isDark ? 'bg-[#1f1f1f] border-zinc-800' : 'bg-zinc-50 border-zinc-200'
        }`}
        onMouseDown={(e) => e.stopPropagation()} // 【新增】阻止事件冒泡到画板节点
        >
            {/* 标题栏 */}
            <div className={`h-8 flex items-center justify-between px-3 border-b ${
                isDark ? 'border-zinc-800' : 'border-zinc-200'
            }`}>
                <span className={`text-xs font-medium ${
                    isDark ? 'text-zinc-300' : 'text-zinc-700'
                }`}>
                    {tUi("图层管理")}</span>
                <button
                    onClick={onCreateLayer}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] transition-colors ${
                        isDark
                            ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                            : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                    }`}
                >
                    <Plus size={12} />
                    {tUi("新建图层")}</button>
            </div>

            {/* 图层列表（横向滚动） */}
            <div className="flex-1 overflow-x-auto overflow-y-hidden">
                {sortedLayers.length === 0 ? (
                    <div className={`h-full flex items-center justify-center text-xs ${
                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                    }`}>
                        {tUi("暂无图层，点击\"新建图层\"开始")}</div>
                ) : (
                    <div className="h-full flex items-center gap-2 px-3 py-2">
                        {sortedLayers.map((layer) => (
                            <div
                                key={layer.id}
                                className={`flex-shrink-0 w-32 h-full flex flex-col rounded border-2 transition-all ${
                                    selectedLayerId === layer.id
                                        ? 'border-blue-500 bg-blue-500/20' // 【新增】选中状态高亮
                                        : dragOverLayerId === layer.id
                                            ? 'border-blue-500 bg-blue-500/10'
                                            : draggedLayerId === layer.id
                                                ? 'border-zinc-500 opacity-50'
                                                : isDark
                                                    ? 'border-zinc-700 bg-zinc-800 hover:border-zinc-600'
                                                    : 'border-zinc-300 bg-white hover:border-zinc-400'
                                }`}
                                onClick={() => onSelectLayer?.(layer.id)} // 【新增】点击选中图层
                                onDragOver={(e) => handleDragOver(e, layer.id)}
                                onDragLeave={handleDragLeave}
                                onDrop={(e) => handleDrop(e, layer.id)}
                            >
                                {/* 图层名称（可拖拽区域） */}
                                <div 
                                    className="flex-1 flex items-center justify-center px-2 py-1 cursor-move select-none"
                                    draggable={true}
                                    onDragStart={(e) => {
                                        e.stopPropagation();
                                        handleDragStart(e, layer.id);
                                    }}
                                    onDragEnd={handleDragEnd}
                                    onMouseDown={(e) => {
                                        // 允许拖拽，不阻止默认行为
                                        e.stopPropagation();
                                    }}
                                >
                                    {editingLayerId === layer.id ? (
                                        <input
                                            type="text"
                                            value={editingName}
                                            onChange={(e) => setEditingName(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') handleSaveEdit();
                                                if (e.key === 'Escape') handleCancelEdit();
                                                e.stopPropagation();
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                            className={`w-full px-1 py-0.5 text-xs text-center rounded border ${
                                                isDark
                                                    ? 'bg-zinc-700 border-zinc-600 text-zinc-200'
                                                    : 'bg-white border-zinc-300 text-zinc-800'
                                            }`}
                                            autoFocus
                                        />
                                    ) : (
                                        <span className={`text-xs truncate ${
                                            isDark ? 'text-zinc-300' : 'text-zinc-700'
                                        }`}>
                                            {layer.name}
                                        </span>
                                    )}
                                </div>

                                {/* 图层控制按钮 */}
                                <div 
                                    className={`flex items-center justify-center gap-1 px-1 py-1 border-t ${
                                        isDark ? 'border-zinc-700' : 'border-zinc-200'
                                    }`}
                                    draggable={false}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {editingLayerId === layer.id ? (
                                        <>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleSaveEdit();
                                                }}
                                                className="p-0.5 text-green-500 hover:text-green-400"
                                            >
                                                <Check size={12} />
                                            </button>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleCancelEdit();
                                                }}
                                                className="p-0.5 text-red-500 hover:text-red-400"
                                            >
                                                <X size={12} />
                                            </button>
                                        </>
                                    ) : (
                                        <>
                                            {/* 可见性 */}
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onUpdateLayer(layer.id, { visible: !layer.visible });
                                                }}
                                                className={`p-0.5 rounded transition-colors ${
                                                    layer.visible
                                                        ? isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-600 hover:text-zinc-800'
                                                        : 'text-red-500 hover:text-red-400'
                                                }`}
                                                title={layer.visible ? tUi("隐藏") : tUi("显示")}
                                            >
                                                {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                                            </button>

                                            {/* 编辑 */}
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleStartEdit(layer);
                                                }}
                                                className={`p-0.5 ${
                                                    isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'
                                                }`}
                                                title={tUi("重命名")}
                                            >
                                                <Edit2 size={12} />
                                            </button>

                                            {/* 删除 */}
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (confirm(tUi("确定要删除图层\"{0}\"吗？该图层上的所有元素也会被删除。", layer.name))) {
                                                        onDeleteLayer(layer.id);
                                                    }
                                                }}
                                                className="p-0.5 rounded text-red-500 hover:text-red-400 transition-colors"
                                                title={tUi("删除")}
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

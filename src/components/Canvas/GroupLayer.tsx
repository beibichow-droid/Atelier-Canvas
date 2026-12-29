/**
 * 分组可视化层组件
 * 渲染所有分组的边框、工具栏和标签
 */

import React, { useMemo, useState, useCallback } from 'react';
import type { NodeGroup, CanvasNode } from '../../types';
import { GROUP_COLORS } from '../../types';
import { calculateGroupBounds } from '../../utils/groupHelpers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface GroupLayerProps {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    selectedGroupId: string | null;
    onGroupSelect: (groupId: string | null) => void;
    onGroupNameChange: (groupId: string, name: string) => void;
    onGroupColorChange: (groupId: string, color: string) => void;
    onGroupDelete: (groupId: string) => void;
    onGroupExecute: (groupId: string) => void;
    onGroupDragStart: (groupId: string, e: React.MouseEvent) => void;
}

export const GroupLayer: React.FC<GroupLayerProps> = ({
    groups,
    nodes,
    view,
    selectedGroupId,
    onGroupSelect,
    onGroupNameChange,
    onGroupColorChange,
    onGroupDelete,
    onGroupExecute,
    onGroupDragStart,
}) => {
    useUiLanguage();
    const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [colorPickerGroupId, setColorPickerGroupId] = useState<string | null>(null);
    
    /**
     * 计算所有分组的渲染数据
     */
    const groupsRenderData = useMemo(() => {
        return groups.map(group => {
            const bounds = calculateGroupBounds(group.nodeIds, nodes);
            return {
                ...group,
                bounds,
                // 计算屏幕坐标（用于工具栏定位）
                screenX: bounds.x * view.zoom + view.x,
                screenY: bounds.y * view.zoom + view.y,
                screenWidth: bounds.width * view.zoom,
                screenHeight: bounds.height * view.zoom,
            };
        });
    }, [groups, nodes, view]);
    
    /**
     * 开始编辑组名
     */
    const handleStartEdit = useCallback((groupId: string, currentName: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setEditingGroupId(groupId);
        setEditingName(currentName);
    }, []);
    
    /**
     * 保存组名
     */
    const handleSaveEdit = useCallback((groupId: string) => {
        if (editingName.trim()) {
            onGroupNameChange(groupId, editingName.trim());
        }
        setEditingGroupId(null);
        setEditingName('');
    }, [editingName, onGroupNameChange]);
    
    /**
     * 取消编辑
     */
    const handleCancelEdit = useCallback(() => {
        setEditingGroupId(null);
        setEditingName('');
    }, []);
    
    /**
     * 切换颜色选择器
     */
    const handleToggleColorPicker = useCallback((groupId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setColorPickerGroupId(prev => prev === groupId ? null : groupId);
    }, []);
    
    /**
     * 选择颜色
     */
    const handleSelectColor = useCallback((groupId: string, color: string, e: React.MouseEvent) => {
        e.stopPropagation();
        onGroupColorChange(groupId, color);
        setColorPickerGroupId(null);
    }, [onGroupColorChange]);
    
    /**
     * 删除分组
     */
    const handleDelete = useCallback((groupId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        onGroupDelete(groupId);
    }, [onGroupDelete]);
    
    /**
     * 执行分组
     */
    const handleExecute = useCallback((groupId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        onGroupExecute(groupId);
    }, [onGroupExecute]);
    
    /**
     * 选中分组
     */
    const handleSelect = useCallback((groupId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        onGroupSelect(groupId === selectedGroupId ? null : groupId);
    }, [selectedGroupId, onGroupSelect]);
    
    return (
        <>
            {/* 分组边框层 - 在 canvasContentRef 内部，随画布缩放 */}
            <div 
                className="absolute pointer-events-none"
                style={{ 
                    zIndex: 5,
                    left: 0,
                    top: 0,
                    width: '100%',
                    height: '100%',
                }}
            >
                {groupsRenderData.map(group => {
                    const isSelected = group.id === selectedGroupId;
                    
                    return (
                        <div
                            key={group.id}
                            className="absolute pointer-events-none"
                            style={{
                                left: group.bounds.x,
                                top: group.bounds.y,
                                width: group.bounds.width,
                                height: group.bounds.height,
                            }}
                        >
                            {/* 分组边框 - 只在边框上启用点击 */}
                            <div
                                className="absolute inset-0 rounded-lg pointer-events-auto"
                                style={{
                                    border: `2px ${isSelected ? 'solid' : 'dashed'} ${group.color}`,
                                    backgroundColor: `${group.color}10`,
                                    opacity: isSelected ? 1 : 0.6,
                                    pointerEvents: 'none', // 背景不拦截点击
                                }}
                                onClick={(e) => handleSelect(group.id, e)}
                            />
                            
                            {/* 可点击的边框区域 - 只在边框上启用交互 */}
                            <div
                                className="absolute inset-0 rounded-lg pointer-events-auto"
                                style={{
                                    border: `10px solid transparent`, // 增加点击区域
                                    pointerEvents: 'stroke', // 只在边框上响应
                                }}
                                onClick={(e) => handleSelect(group.id, e)}
                            />
                            
                            {/* 节点数量标签（右下角） - 固定大小 */}
                            <div
                                className="absolute px-2 py-1 text-xs font-medium text-white rounded shadow-lg pointer-events-none"
                                style={{ 
                                    backgroundColor: group.color,
                                    bottom: `${-2 / view.zoom}px`,
                                    right: `${-2 / view.zoom}px`,
                                    transform: `scale(${1 / view.zoom})`,
                                    transformOrigin: 'bottom right',
                                }}
                            >
                                {group.nodeIds.length}{tUi(" 个节点")}</div>
                        </div>
                    );
                })}
            </div>
            
            {/* 工具栏层 - 在 canvasContentRef 外部，固定大小不缩放 */}
            <div 
                className="absolute pointer-events-none"
                style={{ 
                    zIndex: 100,
                    left: 0,
                    top: 0,
                    width: '100%',
                    height: '100%',
                }}
            >
                {groupsRenderData.map(group => {
                    const isEditing = group.id === editingGroupId;
                    const showColorPicker = group.id === colorPickerGroupId;
                    
                    return (
                        <div
                            key={`toolbar-${group.id}`}
                            className="absolute pointer-events-auto"
                            style={{
                                left: group.screenX,
                                top: group.screenY - 50, // 工具栏在边框上方
                                minWidth: '400px',
                            }}
                        >
                            {/* 工具栏 */}
                            <div
                                className="flex items-center gap-2 px-3 py-2 rounded-lg shadow-lg"
                                style={{
                                    backgroundColor: group.color,
                                    cursor: 'move',
                                }}
                                onMouseDown={(e) => onGroupDragStart(group.id, e)}
                            >
                                {/* 打组图标 */}
                                <div className="flex items-center justify-center w-6 h-6 bg-white/20 rounded">
                                    <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                                    </svg>
                                </div>
                                
                                {/* 组名 */}
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={editingName}
                                        onChange={(e) => setEditingName(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                handleSaveEdit(group.id);
                                            } else if (e.key === 'Escape') {
                                                handleCancelEdit();
                                            }
                                        }}
                                        onBlur={() => handleSaveEdit(group.id)}
                                        className="flex-1 px-2 py-1 text-sm text-white bg-white/20 border border-white/30 rounded outline-none"
                                        autoFocus
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                ) : (
                                    <span 
                                        className="flex-1 text-sm font-medium text-white cursor-text"
                                        onClick={(e) => handleStartEdit(group.id, group.name, e)}
                                    >
                                        {group.name}
                                    </span>
                                )}
                                
                                {/* 整组执行按钮 */}
                                <button
                                    className="flex items-center gap-1 px-2 py-1 text-xs text-white bg-white/20 hover:bg-white/30 rounded transition-colors"
                                    onClick={(e) => handleExecute(group.id, e)}
                                    title={tUi("整组执行")}
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                    {tUi("整组执行")}</button>
                                
                                {/* 创建工作流按钮 */}
                                <button
                                    className="flex items-center gap-1 px-2 py-1 text-xs text-white bg-white/20 hover:bg-white/30 rounded transition-colors"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        // TODO: 实现创建工作流功能
                                        console.log('[GroupLayer] 创建工作流:', group.id);
                                    }}
                                    title={tUi("创建工作流")}
                                >
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                    </svg>
                                    {tUi("创建工作流")}</button>
                                
                                {/* 背景颜色按钮 */}
                                <div className="relative">
                                    <button
                                        className="flex items-center justify-center w-6 h-6 bg-white/20 hover:bg-white/30 rounded transition-colors"
                                        onClick={(e) => handleToggleColorPicker(group.id, e)}
                                        title={tUi("背景颜色")}
                                    >
                                        <div 
                                            className="w-4 h-4 rounded border border-white/50"
                                            style={{ backgroundColor: group.color }}
                                        />
                                    </button>
                                    
                                    {/* 颜色选择器 */}
                                    {showColorPicker && (
                                        <div 
                                            className="absolute top-full left-0 mt-1 p-2 bg-gray-800 rounded-lg shadow-lg flex gap-1 z-50"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {GROUP_COLORS.map(color => (
                                                <button
                                                    key={color}
                                                    className="w-6 h-6 rounded border-2 border-transparent hover:border-white transition-colors"
                                                    style={{ backgroundColor: color }}
                                                    onClick={(e) => handleSelectColor(group.id, color, e)}
                                                    title={color}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                                
                                {/* 解组按钮 */}
                                <button
                                    className="flex items-center justify-center w-6 h-6 bg-white/20 hover:bg-red-500/50 rounded transition-colors"
                                    onClick={(e) => handleDelete(group.id, e)}
                                    title={tUi("解组")}
                                >
                                    <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
        </>
    );
};

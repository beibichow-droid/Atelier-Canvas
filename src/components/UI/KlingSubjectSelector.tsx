/**
 * KlingSubjectSelector - 可灵主体选择器（浮动模态框）
 * 用于在节点上方显示主体选择界面
 */

import React, { useState } from 'react';
import { X, Image, Camera, Check } from 'lucide-react';
import type { KlingSubject } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface KlingSubjectSelectorProps {
    isOpen: boolean;
    isDark: boolean;
    klingSubjectLibrary: KlingSubject[];
    selectedSubjects: string[]; // 已选中的主体ID列表
    onClose: () => void;
    onConfirm: (selectedIds: string[]) => void;
    onChange?: (selectedIds: string[]) => void; // 【新增】实时更新回调
    onCreateSubject: () => void;
    /** 分镜节点专用：inline 时面板在节点右侧栏内嵌显示，不盖全屏 */
    attachMode?: 'floating' | 'inline';
}

export const KlingSubjectSelector: React.FC<KlingSubjectSelectorProps> = ({
    isOpen,
    isDark,
    klingSubjectLibrary,
    selectedSubjects,
    onClose,
    onConfirm,
    onChange, // 【新增】实时更新回调
    onCreateSubject,
    attachMode = 'floating'
}) => {
    useUiLanguage();
    const [tempSelected, setTempSelected] = useState<string[]>(selectedSubjects);
    const [hoveredSubject, setHoveredSubject] = useState<KlingSubject | null>(null);

    if (!isOpen) return null;

    const toggleSubject = (id: string) => {
        let newSelected: string[];
        if (tempSelected.includes(id)) {
            newSelected = tempSelected.filter(sid => sid !== id);
        } else {
            if (tempSelected.length < 16) {
                newSelected = [...tempSelected, id];
            } else {
                return; // 达到上限，不更新
            }
        }
        
        setTempSelected(newSelected);
        
        // 【新增】实时更新回调
        if (onChange) {
            onChange(newSelected);
        }
    };

    const handleConfirm = () => {
        onConfirm(tempSelected);
        onClose();
    };

    const isInline = attachMode === 'inline';

    return (
        <>
            {!isInline && (
                /* 半透明背景遮罩 - 仅浮动模式 */
                <div 
                    className="fixed inset-0 z-[100]"
                    data-kling-overlay-backdrop
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.3)' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={onClose}
                />
            )}
            
            {/* 主体选择器面板 - 浮动时紧贴节点右侧，inline 时内嵌在右侧栏 */}
            <div
                data-gen-model-overlay-panel
                className={`rounded-lg shadow-2xl border ${
                    isInline ? 'w-full' : 'absolute top-0 left-full ml-4'
                } ${
                    isDark 
                        ? 'bg-zinc-900 border-white/30' 
                        : 'bg-white border-zinc-200'
                }`}
                style={{ width: '480px', maxHeight: '90vh', zIndex: 1000, pointerEvents: 'auto' }}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
            {/* 头部 - 已移除 */}

            {/* 内容区域 */}
            <div className="p-3 pt-4 overflow-y-auto minimal-scrollbar" style={{ maxHeight: 'calc(90vh - 100px)' }}>
                {klingSubjectLibrary.length === 0 ? (
                    <div className={`text-center py-8 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        <p className="text-sm mb-3">{tUi("暂无主体")}</p>
                        <button
                            onClick={onCreateSubject}
                            className={`px-4 py-2 rounded text-sm transition-colors border ${
                                isDark
                                    ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                    : 'bg-blue-500 hover:bg-blue-600 text-white border-transparent'
                            }`}
                        >
                            {tUi("创建第一个主体")}</button>
                    </div>
                ) : (
                    <div className="grid grid-cols-4 gap-3">
                        {klingSubjectLibrary.map((subject) => {
                            const isSelected = tempSelected.includes(subject.id);
                            return (
                                <div
                                    key={subject.id}
                                    onClick={() => toggleSubject(subject.id)}
                                    onMouseEnter={() => setHoveredSubject(subject)}
                                    onMouseLeave={() => setHoveredSubject(null)}
                                    className={`relative rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${
                                        isSelected
                                            ? 'border-blue-500 ring-2 ring-blue-500/30'
                                            : isDark 
                                                ? 'border-zinc-700 hover:border-blue-500/50' 
                                                : 'border-zinc-200 hover:border-blue-500/50'
                                    }`}
                                >
                                    {/* 主体图片 */}
                                    <div className="aspect-square bg-zinc-800 relative">
                                        {subject.mainImage ? (
                                            <img
                                                src={subject.mainImage}
                                                alt={subject.name}
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-zinc-500">
                                                <Image size={24} />
                                            </div>
                                        )}
                                        
                                        {/* 选中标记 */}
                                        {isSelected && (
                                            <div className="absolute top-1 right-1 w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center">
                                                <Check size={14} className="text-white" />
                                            </div>
                                        )}
                                        
                                        {/* 类型标签 */}
                                        {subject.type && (
                                            <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] bg-black/60 text-white">
                                                {subject.type}
                                            </div>
                                        )}
                                    </div>
                                    
                                    {/* 主体名称 */}
                                    <div className={`p-1.5 text-center ${
                                        isDark ? 'bg-zinc-900' : 'bg-zinc-50'
                                    }`}>
                                        <p className={`text-[10px] truncate font-medium ${
                                            isDark ? 'text-zinc-300' : 'text-zinc-700'
                                        }`}>
                                            {subject.name}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* 底部按钮 - 简化版 */}
            <div className={`flex justify-between items-center gap-2 p-3 border-t ${
                isDark ? 'border-white/30' : 'border-zinc-200'
            }`}>
                <button
                    onClick={onCreateSubject}
                    className={`px-3 py-1.5 rounded text-xs transition-colors border ${
                        isDark
                            ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                            : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-transparent'
                    }`}
                >
                    {tUi("新建")}</button>
                <div className="flex gap-2">
                    <button
                        onClick={onClose}
                        className={`px-3 py-1.5 rounded text-xs transition-colors border ${
                            isDark 
                                ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' 
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border-transparent'
                        }`}
                    >
                        {tUi("取消")}</button>
                    <button
                        onClick={handleConfirm}
                        className={`px-4 py-1.5 rounded text-xs transition-colors border ${
                            isDark
                                ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                : 'bg-blue-600 hover:bg-blue-500 text-white border-transparent'
                        }`}
                    >
                        {tUi("确认")}{tempSelected.length > 0 ? ` (${tempSelected.length})` : ''}
                    </button>
                </div>
            </div>

            {/* 悬停详情提示 */}
            {hoveredSubject && (
                <div 
                    className={`absolute left-full ml-2 top-0 w-64 p-3 rounded-lg shadow-xl border ${
                        isDark 
                            ? 'bg-zinc-900 border-zinc-700' 
                            : 'bg-white border-zinc-200'
                    }`}
                    style={{ zIndex: 2001 }}
                >
                    <div className="flex items-center gap-2 mb-2">
                        <Camera size={14} className={isDark ? 'text-blue-400' : 'text-blue-600'} />
                        <h4 className={`text-sm font-semibold ${
                            isDark ? 'text-zinc-200' : 'text-zinc-800'
                        }`}>
                            {hoveredSubject.name}
                        </h4>
                    </div>
                    <p className={`text-xs mb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {tUi("类型: ")}{hoveredSubject.type}
                    </p>
                    {hoveredSubject.description && (
                        <p className={`text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                            {hoveredSubject.description}
                        </p>
                    )}
                    {hoveredSubject.auxiliaryImages && hoveredSubject.auxiliaryImages.length > 0 && (
                        <div className="mt-2">
                            <p className={`text-[10px] mb-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("辅助图 (")}{hoveredSubject.auxiliaryImages.length})
                            </p>
                            <div className="grid grid-cols-3 gap-1">
                                {hoveredSubject.auxiliaryImages.slice(0, 3).map((img, idx) => (
                                    <img 
                                        key={idx}
                                        src={img} 
                                        alt={tUi("辅助图 {0}", idx + 1)}
                                        className="w-full h-12 object-cover rounded border"
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
        </>
    );
};

/**
 * KlingSubjectsSidebar - 可灵主体库侧边栏组件
 * 参考 CharactersSidebar 实现，支持点击发送到节点
 */

import React, { memo, useState } from 'react';
import { X, Image, Trash2, Info, Send } from 'lucide-react';
import type { KlingSubject } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface KlingSubjectsSidebarProps {
    isOpen: boolean;
    isDark: boolean;
    klingSubjectLibrary: KlingSubject[];
    onClose: () => void;
    onCreateSubject: () => void;
    onDeleteSubject: (id: string) => void;
    onSendToNode?: (subjectId: string) => void; // 新增：发送到节点的回调
}

const KlingSubjectsSidebarComponent: React.FC<KlingSubjectsSidebarProps> = ({
    isOpen,
    isDark,
    klingSubjectLibrary,
    onClose,
    onCreateSubject,
    onDeleteSubject,
    onSendToNode,
}) => {
    useUiLanguage();
    const [selectedSubject, setSelectedSubject] = useState<KlingSubject | null>(null);
    
    if (!isOpen) return null;

    return (
        <div
            className={`side-panel-shell absolute left-0 top-2 bottom-2 w-[240px] z-40 flex flex-col transition-all duration-300 ease-in-out rounded-2xl ${
                isOpen ? 'translate-x-0' : '-translate-x-full'
            } ${
                isDark ? 'bg-[#121214] border border-zinc-800 shadow-none' : 'bg-zinc-50 border border-[rgba(0,0,0,0.18)] shadow-none'
            }`}
            style={{ pointerEvents: isOpen ? 'auto' : 'none' }}
        >
            <div className={`p-3 border-b flex justify-between items-center ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <h3 className={`font-bold text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {tUi("可灵主体库")}</h3>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onCreateSubject}
                        className={`px-3 py-1.5 text-[10px] font-medium rounded-lg border transition-colors ${
                            isDark
                                ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
                        }`}
                    >
                        {tUi("新建主体")}</button>
                    <button type="button" aria-label={tUi("关闭可灵主体库")} onClick={onClose}>
                        <X size={12} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                    </button>
                </div>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar p-3">
                {klingSubjectLibrary.length === 0 ? (
                    <div className={`text-center py-8 text-sm ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("暂无主体，点击\"新建主体\"开始创建")}</div>
                ) : (
                    <div className="grid grid-cols-2 gap-3">
                        {klingSubjectLibrary.map((subject) => (
                            <div
                                key={subject.id}
                                onClick={() => setSelectedSubject(subject)}
                                className={`group rounded-lg overflow-hidden border cursor-pointer transition-all ${
                                    selectedSubject?.id === subject.id
                                        ? isDark
                                            ? 'border-zinc-400 ring-2 ring-zinc-500/25'
                                            : 'border-zinc-900 ring-2 ring-zinc-900/20'
                                        : isDark
                                            ? 'bg-zinc-900 border-zinc-800 hover:border-zinc-500'
                                            : 'bg-white border-zinc-200 hover:border-zinc-400'
                                }`}
                                title={tUi("点击查看详情")}
                            >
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
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (confirm(tUi("确定要删除主体 \"{0}\" 吗？", subject.name))) {
                                                onDeleteSubject(subject.id);
                                            }
                                        }}
                                        className="absolute top-1 right-1 p-1.5 rounded-full bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 z-10"
                                        title={tUi("删除主体")}
                                    >
                                        <Trash2 size={12} />
                                    </button>
                                    {/* 显示类型标签 */}
                                    {subject.type && (
                                        <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[10px] bg-black/60 text-white">
                                            {subject.type}
                                        </div>
                                    )}
                                </div>
                                <div className="p-2">
                                    <p className={`text-xs truncate font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                        {subject.name}
                                    </p>
                                    {subject.description && (
                                        <p className={`text-[10px] truncate mt-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                            {subject.description}
                                        </p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            
            {/* 主体详情面板 */}
            {selectedSubject && (
                <div className={`border-t p-3 ${isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-zinc-200 bg-white'}`}>
                    <div className="flex items-start justify-between mb-2">
                        <div className="flex items-center gap-2">
                            <Info size={14} className={isDark ? 'text-zinc-400' : 'text-zinc-600'} />
                            <h4 className={`text-xs font-bold ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {tUi("主体详情")}</h4>
                        </div>
                        <button
                            onClick={() => setSelectedSubject(null)}
                            className={`p-0.5 rounded transition-colors ${
                                isDark ? 'hover:bg-zinc-800 text-zinc-500' : 'hover:bg-zinc-100 text-zinc-400'
                            }`}
                        >
                            <X size={12} />
                        </button>
                    </div>
                    
                    <div className="space-y-2">
                        {/* 主图 */}
                        <div>
                            <p className={`text-[10px] mb-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("主图")}</p>
                            <img 
                                src={selectedSubject.mainImage} 
                                alt={selectedSubject.name}
                                className="w-full h-24 object-cover rounded border"
                            />
                        </div>
                        
                        {/* 辅助图 */}
                        {selectedSubject.auxiliaryImages && selectedSubject.auxiliaryImages.length > 0 && (
                            <div>
                                <p className={`text-[10px] mb-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                    {tUi("辅助图 (")}{selectedSubject.auxiliaryImages.length})
                                </p>
                                <div className="grid grid-cols-3 gap-1">
                                    {selectedSubject.auxiliaryImages.map((img, idx) => (
                                        <img 
                                            key={idx}
                                            src={img} 
                                            alt={tUi("辅助图 {0}", idx + 1)}
                                            className="w-full h-16 object-cover rounded border"
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                        
                        {/* 名称 */}
                        <div>
                            <p className={`text-[10px] mb-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("名称")}</p>
                            <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {selectedSubject.name}
                            </p>
                        </div>
                        
                        {/* 类型 */}
                        <div>
                            <p className={`text-[10px] mb-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("类型")}</p>
                            <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {selectedSubject.type}
                            </p>
                        </div>
                        
                        {/* 描述 */}
                        {selectedSubject.description && (
                            <div>
                                <p className={`text-[10px] mb-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("描述")}</p>
                                <p className={`text-xs ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                    {selectedSubject.description}
                                </p>
                            </div>
                        )}
                        
                        {/* 发送到节点按钮 */}
                        {onSendToNode && (
                            <button
                                onClick={() => {
                                    onSendToNode(selectedSubject.id);
                                    setSelectedSubject(null);
                                }}
                                className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                                    isDark
                                        ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                        : 'cursor-pointer bg-zinc-100 text-zinc-900 border-zinc-300 hover:bg-zinc-200'
                                }`}
                            >
                                <Send size={14} />
                                <span>{tUi("发送到 Kling O1 节点")}</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export const KlingSubjectsSidebar = memo(KlingSubjectsSidebarComponent);

export default KlingSubjectsSidebar;

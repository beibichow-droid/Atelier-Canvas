/**
 * CharactersSidebar - 角色库侧边栏组件
 * 从 App.tsx 抽取的角色库面板 JSX
 */

import React, { memo } from 'react';
import { X, User, Trash2 } from 'lucide-react';
import type { Character } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CharactersSidebarProps {
    isOpen: boolean;
    isDark: boolean;
    characterLibrary: Character[];
    onClose: () => void;
    onCreateCharacter: () => void;
    onDeleteCharacter: (id: string) => void;
}

const CharactersSidebarComponent: React.FC<CharactersSidebarProps> = ({
    isOpen,
    isDark,
    characterLibrary,
    onClose,
    onCreateCharacter,
    onDeleteCharacter,
}) => {
    useUiLanguage();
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
                    {tUi("Sora 角色库")}</h3>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onCreateCharacter}
                        className={`px-3 py-1.5 text-[10px] font-medium rounded-lg border transition-colors ${
                            isDark
                                ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
                        }`}
                    >
                        {tUi("新建角色")}</button>
                    <button type="button" aria-label={tUi("关闭角色库")} onClick={onClose}>
                        <X size={12} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                    </button>
                </div>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar p-3">
                {characterLibrary.length === 0 ? (
                    <div className={`text-center py-8 text-sm ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("暂无角色，点击\"新建角色\"开始创建")}</div>
                ) : (
                    <div className="grid grid-cols-2 gap-3">
                        {characterLibrary.map((character) => (
                            <div
                                key={character.id}
                                className={`group rounded-lg overflow-hidden border cursor-pointer transition-colors ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-800 hover:border-zinc-500'
                                        : 'bg-white border-zinc-200 hover:border-zinc-400'
                                }`}
                            >
                                <div className="aspect-square bg-zinc-800 relative">
                                    {character.imageUrl ? (
                                        <img
                                            src={character.imageUrl}
                                            alt={character.name}
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center text-zinc-500">
                                            <User size={24} />
                                        </div>
                                    )}
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (confirm(tUi("确定要删除角色 \"{0}\" 吗？", character.name))) {
                                                onDeleteCharacter(character.id);
                                            }
                                        }}
                                        className="absolute top-1 right-1 p-1.5 rounded-full bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 z-10"
                                        title={tUi("删除角色")}
                                    >
                                        <Trash2 size={12} />
                                    </button>
                                </div>
                                <div className="p-2">
                                    <p className={`text-xs truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                        {character.name}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export const CharactersSidebar = memo(CharactersSidebarComponent);

export default CharactersSidebar;

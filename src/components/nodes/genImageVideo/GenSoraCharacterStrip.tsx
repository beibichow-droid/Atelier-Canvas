import React from 'react';
import { Link } from 'lucide-react';
import { isSoraVideoUiModel } from '../../../config/api.constants';
import type { CanvasNode } from '../../../types';
import { LazyImage } from './LazyGenImage';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type SoraCharacterItem = { id: string; name: string; imageUrl?: string };

export type GenSoraCharacterStripProps = {
    node: CanvasNode;
    isDark: boolean;
    currentModel: string;
    characterLibrary: SoraCharacterItem[];
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
};

export function GenSoraCharacterStrip({
    node,
    isDark,
    currentModel,
    characterLibrary,
    updateNode,
}: GenSoraCharacterStripProps) {
    useUiLanguage();
    if (node.type !== 'gen-video') return null;
    if (!isSoraVideoUiModel(currentModel) || characterLibrary.length === 0) return null;

    const currentPrompt = node.prompt || '';
    const maxVisible = 5;
    const startIndex = (node.settings?.characterStartIndex as number) || 0;
    const visibleCharacters = characterLibrary.slice(startIndex, startIndex + maxVisible);
    const hasMore = characterLibrary.length > startIndex + maxVisible;
    const remainingCount = characterLibrary.length - (startIndex + maxVisible);

    return (
        <div
            className="mb-2 border-t border-dashed pt-2"
            style={{ borderColor: isDark ? 'rgba(63, 63, 70, 0.5)' : 'rgba(161, 161, 170, 0.5)' }}
        >
            <div className="flex items-center justify-between">
                <div className="flex gap-2 overflow-x-auto py-1 flex-1 rh-scroll-minimal">
                    {visibleCharacters.map((char) => {
                        const tag = `@${char.name}`;
                        const isActive = currentPrompt.includes(tag);

                        return (
                            <button
                                key={char.id}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const textarea = document.querySelector(
                                        `textarea[data-node-id="${node.id}"]`,
                                    ) as HTMLTextAreaElement;
                                    const currentPromptValue = textarea ? textarea.value : currentPrompt || '';
                                    const savedCursorPos = textarea?.dataset.cursorPos;
                                    const cursorPos = savedCursorPos
                                        ? parseInt(savedCursorPos, 10)
                                        : textarea && textarea.selectionStart !== undefined
                                          ? textarea.selectionStart
                                          : currentPromptValue.length;
                                    const newPrompt =
                                        currentPromptValue.slice(0, cursorPos) +
                                        ` ${tag} ` +
                                        currentPromptValue.slice(cursorPos);
                                    updateNode(node.id, { prompt: newPrompt });
                                    if (textarea) {
                                        const newCursorPos = cursorPos + tag.length + 2;
                                        textarea.dataset.cursorPos = String(newCursorPos);
                                        setTimeout(() => {
                                            if (document.activeElement === textarea) {
                                                textarea.setSelectionRange(newCursorPos, newCursorPos);
                                            }
                                        }, 0);
                                    }
                                }}
                                className={`relative shrink-0 transition-all ${isActive ? 'scale-110' : 'opacity-70 hover:opacity-100'}`}
                                title={char.name}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <LazyImage
                                    src={char.imageUrl || ''}
                                    alt={char.name}
                                    className={`w-8 h-8 rounded-full object-cover border-2 ${
                                        isActive
                                            ? 'border-blue-500 ring-2 ring-blue-500'
                                            : 'border-transparent'
                                    }`}
                                    isDark={isDark}
                                />
                                <div className="absolute -bottom-0.5 -right-0.5 bg-black/50 rounded-full p-0.5">
                                    <Link size={8} className="text-green-400" />
                                </div>
                            </button>
                        );
                    })}
                </div>
                {hasMore ? (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            const nextIndex = startIndex + maxVisible;
                            updateNode(node.id, {
                                settings: {
                                    ...node.settings,
                                    characterStartIndex:
                                        nextIndex >= characterLibrary.length ? 0 : nextIndex,
                                },
                            });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onMouseUp={(e) => e.stopPropagation()}
                        className={`shrink-0 px-2 py-1 text-[10px] rounded transition-colors ml-2 cursor-pointer ${
                            isDark
                                ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                        }`}
                        title={tUi("查看更多角色")}
                        type="button"
                    >
                        +{remainingCount}
                    </button>
                ) : null}
                {startIndex > 0 ? (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            updateNode(node.id, {
                                settings: { ...node.settings, characterStartIndex: 0 },
                            });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onMouseUp={(e) => e.stopPropagation()}
                        className={`shrink-0 px-2 py-1 text-[10px] rounded transition-colors ml-2 cursor-pointer ${
                            isDark
                                ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                        }`}
                        title={tUi("返回第一页")}
                        type="button"
                    >
                        ←
                    </button>
                ) : null}
            </div>

            {(() => {
                const usedCharacters = characterLibrary.filter((char) =>
                    currentPrompt.includes(`@${char.name}`),
                );
                if (usedCharacters.length === 0) return null;

                return (
                    <div className="mt-2 flex flex-wrap gap-2">
                        {usedCharacters.map((char) => (
                            <div
                                key={char.id}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] ${
                                    isDark
                                        ? 'bg-purple-900/30 border border-purple-700/40 text-purple-300'
                                        : 'bg-purple-100 border border-purple-300 text-purple-700'
                                }`}
                            >
                                {char.imageUrl ? (
                                    <img
                                        src={char.imageUrl}
                                        alt={char.name}
                                        className="w-4 h-4 rounded-full object-cover"
                                    />
                                ) : null}
                                <span>@{char.name}</span>
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const newPrompt = currentPrompt
                                            .replace(new RegExp(`\\s*@${char.name}\\s*`, 'g'), ' ')
                                            .trim();
                                        updateNode(node.id, { prompt: newPrompt });
                                    }}
                                    className={`ml-0.5 hover:text-red-500 transition-colors ${
                                        isDark ? 'text-purple-400' : 'text-purple-600'
                                    }`}
                                    title={tUi("移除角色")}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                );
            })()}
        </div>
    );
}

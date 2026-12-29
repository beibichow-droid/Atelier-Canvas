import React, { useEffect, useState } from 'react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type PromptLibraryEditorProps = {
    isDark: boolean;
    promptLibraryForm: { name: string; prompt: string };
    setPromptLibraryForm: React.Dispatch<React.SetStateAction<{ name: string; prompt: string }>>;
    setPromptLibrary: React.Dispatch<React.SetStateAction<Array<{ id: string; name: string; prompt: string }>>>;
    editingId?: string;
    onCancelEdit?: () => void;
};

export const PromptLibraryEditor: React.FC<PromptLibraryEditorProps> = ({
    isDark,
    promptLibraryForm,
    setPromptLibraryForm,
    setPromptLibrary,
    editingId,
    onCancelEdit,
}) => {
    useUiLanguage();
    const [localName, setLocalName] = useState(promptLibraryForm.name);
    const [localPrompt, setLocalPrompt] = useState(promptLibraryForm.prompt);

    useEffect(() => {
        setLocalName(promptLibraryForm.name);
        setLocalPrompt(promptLibraryForm.prompt);
    }, [promptLibraryForm.name, promptLibraryForm.prompt]);

    return (
        <div className="grid grid-cols-1 gap-1.5" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <input
                type="text"
                value={localName}
                onChange={(e) => {
                    setLocalName(e.target.value);
                    setPromptLibraryForm((prev) => ({ ...prev, name: e.target.value }));
                }}
                placeholder={tUi("自定义名称（例如：柔光人像）")}
                className={`w-full px-2 py-1 text-base rounded border-0 outline-none leading-relaxed ${isDark ? 'bg-transparent text-white placeholder:text-zinc-500' : 'bg-transparent text-zinc-800 placeholder:text-zinc-400'}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onFocus={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
            />
            <textarea
                data-scrollable="true"
                value={localPrompt}
                onChange={(e) => {
                    setLocalPrompt(e.target.value);
                    setPromptLibraryForm((prev) => ({ ...prev, prompt: e.target.value }));
                }}
                placeholder={tUi("输入提示词内容...")}
                rows={editingId ? 4 : 2}
                className={`w-full px-3 py-2 text-base rounded resize-y border-0 outline-none leading-relaxed ${isDark ? 'bg-transparent text-white placeholder:text-zinc-500' : 'bg-transparent text-zinc-800 placeholder:text-zinc-400'}`}
                style={{ minHeight: '40px', maxHeight: '200px' }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onFocus={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
            />
            <button
                onClick={() => {
                    const name = localName.trim();
                    const prompt = localPrompt.trim();
                    if (!name || !prompt) {
                        alert(tUi("请输入名称和提示词内容"));
                        return;
                    }

                    if (editingId) {
                        setPromptLibrary((prev) =>
                            prev.map((item) => (item.id === editingId ? { ...item, name, prompt } : item)),
                        );
                    } else {
                        setPromptLibrary((prev) => [{ id: `custom-${Date.now()}`, name, prompt }, ...prev]);
                    }

                    setLocalName('');
                    setLocalPrompt('');
                    setPromptLibraryForm({ name: '', prompt: '' });

                    if (editingId && onCancelEdit) {
                        onCancelEdit();
                    }
                }}
                className={`w-full py-1.5 rounded text-[11px] border ${isDark ? 'bg-transparent border-white/30 text-white hover:bg-white/5' : 'bg-zinc-900 text-white hover:bg-zinc-800 border-zinc-900'}`}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {editingId ? tUi("更新提示词") : tUi("添加到常用提示词库")}
            </button>
            {editingId && (
                <button
                    onClick={() => {
                        setLocalName('');
                        setLocalPrompt('');
                        setPromptLibraryForm({ name: '', prompt: '' });
                        if (onCancelEdit) {
                            onCancelEdit();
                        }
                    }}
                    className={`w-full py-1.5 rounded text-[11px] border ${isDark ? 'bg-transparent border-white/30 text-white hover:bg-white/5' : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300 border-transparent'}`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {tUi("取消编辑")}</button>
            )}
        </div>
    );
};

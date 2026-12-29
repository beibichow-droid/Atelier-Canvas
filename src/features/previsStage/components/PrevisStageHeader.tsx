import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Boxes, Keyboard, MessageSquare, Redo2, Sun, Undo2 } from 'lucide-react';
import { tUi } from '../../../i18n/uiLanguage';

export type PrevisPopover = 'outliner' | 'light' | 'shortcuts' | null;

interface Props {
    title: string;
    saving: boolean;
    popover: PrevisPopover;
    chatOpen: boolean;
    canUndo: boolean;
    canRedo: boolean;
    onRename: (title: string) => void;
    onBack: () => void;
    onTogglePopover: (popover: Exclude<PrevisPopover, null>) => void;
    onToggleChat: () => void;
    onUndo: () => void;
    onRedo: () => void;
}

/** 左上胶囊工具条：返回画布 / 场次名 / 大纲 / 灯光 / 快捷键 / 撤销重做 / 对话 */
export function PrevisStageHeader({ title, saving, popover, chatOpen, canUndo, canRedo, onRename, onBack, onTogglePopover, onToggleChat, onUndo, onRedo }: Props) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(title);
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => { if (editing) inputRef.current?.select(); }, [editing]);
    const commit = () => {
        setEditing(false);
        const next = draft.trim();
        if (next && next !== title) onRename(next.slice(0, 40));
    };
    return (
        <div className="previs-stage-header" data-previs-header>
            <button type="button" className="previs-icon-btn" onClick={onBack} title={tUi('返回画布')} aria-label={tUi('返回画布')}><ArrowLeft size={16} strokeWidth={1.25} /></button>
            <span className="previs-stage-header-divider" aria-hidden />
            {editing ? (
                <div className="previs-stage-scene-name">
                    <input ref={inputRef} value={draft} aria-label={tUi('场次名称')} maxLength={40}
                        onChange={e => setDraft(e.target.value)} onBlur={commit}
                        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(title); setEditing(false); } }} />
                </div>
            ) : (
                <button type="button" className="previs-stage-scene-name" title={tUi('双击重命名')} onDoubleClick={() => { setDraft(title); setEditing(true); }}>
                    <span>{title}</span>
                    <i className="previs-stage-save-dot" data-state={saving ? 'saving' : 'saved'} title={saving ? tUi('保存中') : tUi('已保存')} />
                </button>
            )}
            <button type="button" className="previs-icon-btn" aria-pressed={popover === 'outliner'} onClick={() => onTogglePopover('outliner')} title={tUi('场景大纲')} aria-label={tUi('场景大纲')}><Boxes size={16} strokeWidth={1.25} /></button>
            <button type="button" className="previs-icon-btn" aria-pressed={popover === 'light'} onClick={() => onTogglePopover('light')} title={tUi('灯光与环境')} aria-label={tUi('灯光与环境')}><Sun size={16} strokeWidth={1.25} /></button>
            <button type="button" className="previs-icon-btn" aria-pressed={popover === 'shortcuts'} onClick={() => onTogglePopover('shortcuts')} title={tUi('快捷键')} aria-label={tUi('快捷键')}><Keyboard size={16} strokeWidth={1.25} /></button>
            <span className="previs-stage-header-divider" aria-hidden />
            <button type="button" className="previs-icon-btn" disabled={!canUndo} onClick={onUndo} title={tUi('撤销 (Ctrl+Z)')} aria-label={tUi('撤销')}><Undo2 size={16} strokeWidth={1.25} /></button>
            <button type="button" className="previs-icon-btn" disabled={!canRedo} onClick={onRedo} title={tUi('重做 (Ctrl+Shift+Z)')} aria-label={tUi('重做')}><Redo2 size={16} strokeWidth={1.25} /></button>
            <button type="button" className="previs-icon-btn" aria-pressed={chatOpen} onClick={onToggleChat} title={tUi('导演助手')} aria-label={tUi('导演助手')}><MessageSquare size={16} strokeWidth={1.25} /></button>
        </div>
    );
}

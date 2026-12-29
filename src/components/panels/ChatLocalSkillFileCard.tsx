import React from 'react';
import { FilePlus2 } from 'lucide-react';
import type { ChatLocalSkillFileEdit } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ChatLocalSkillFileCards({
    edits,
    isDark,
    onReview,
}: {
    edits?: ChatLocalSkillFileEdit[] | null;
    isDark: boolean;
    disabled?: boolean;
    onUndo?: (edit: ChatLocalSkillFileEdit) => void;
    onReview?: (edit: ChatLocalSkillFileEdit) => void;
}) {
    useUiLanguage();
    const visible = (edits || []).filter((edit) => isVisibleLocalSkillFileEdit(edit));
    if (visible.length === 0) return null;
    return (
        <div className="sketch-chat-local-skill-edits">
            {visible.map((edit) => (
                <ChatLocalSkillFileCard
                    key={edit.undoId}
                    edit={edit}
                    isDark={isDark}
                    onReview={onReview}
                />
            ))}
        </div>
    );
}

function isVisibleLocalSkillFileEdit(edit: ChatLocalSkillFileEdit): boolean {
    const rel = String(edit.relPath || '').replace(/\\/g, '/').trim();
    if (!rel || rel === '.' || rel.endsWith('/.')) return false;
    const name = (edit.relPath || edit.path).split(/[/\\]/).filter(Boolean).pop() || '';
    return Boolean(name && name !== '.');
}

function ChatLocalSkillFileCard({
    edit,
    isDark,
    onReview,
}: {
    edit: ChatLocalSkillFileEdit;
    isDark: boolean;
    onReview?: (edit: ChatLocalSkillFileEdit) => void;
}) {
    useUiLanguage();
    const name = (edit.relPath || edit.path).split(/[/\\]/).filter(Boolean).pop() || 'file';
    const undone = Boolean(edit.undone);

    return (
        <div
            className={`sketch-chat-local-skill-file-card ${isDark ? 'sketch-chat-local-skill-file-card-dark' : ''} ${
                undone ? 'sketch-chat-local-skill-file-card--undone' : ''
            }`}
        >
            <div className="sketch-chat-local-skill-file-card-main">
                <FilePlus2 size={16} className="sketch-chat-local-skill-file-card-icon" />
                <div className="min-w-0 flex-1">
                    <button
                        type="button"
                        className="sketch-chat-local-skill-file-card-title"
                        title={edit.path}
                        disabled={!onReview}
                        onClick={() => onReview?.(edit)}
                    >
                        {undone ? tUi("已撤销") : edit.created ? tUi("已新建") : tUi("已编辑")} {name}
                    </button>
                    <div className="sketch-chat-local-skill-file-card-meta">
                        <span className="text-emerald-500">+{edit.added}</span>
                        <span className={isDark ? 'text-white/45' : 'text-zinc-400'}> −{edit.removed}</span>
                    </div>
                </div>
            </div>
        </div>
    );
}

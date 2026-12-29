import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { SAVED_SKILLS_CHANGED_EVENT } from '../../config/savedSkills';
import { LOCAL_FILE_SKILLS_CHANGED_EVENT, resolveSkillLibraryItem } from '../../config/localFileSkills';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { mergeChatAgentGenPrefs, summarizeChatAgentGenPrefs, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { ChatAgentSkillPicker } from './ChatAgentSkillPicker';
import { ChatGenerationPrefsContent } from './ChatGenerationPrefsContent';
import { isChatPrefsPopoverMode, type ChatSessionMode } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type ChatPanelMode = ChatSessionMode;

type ChatAgentGenPrefsPopoverProps = {
    prefs: ChatAgentGenPrefs;
    onChange: (next: ChatAgentGenPrefs) => void;
    imageConfigs: ApiConfig[];
    videoConfigs: ApiConfig[];
    isDark: boolean;
    className?: string;
    chatPanelMode?: ChatPanelMode;
    onSetChatPanelMode?: (mode: ChatPanelMode) => void;
    onOpenChange?: (open: boolean) => void;
    localSkillRootPath?: string;
    onPickLocalSkillRoot?: () => void;
    onCreateSkillFromChat?: () => void;
    createSkillDisabledReason?: string;
    iconOnly?: boolean;
    showRunMode?: boolean;
};

const MODE_OPTIONS: { value: ChatPanelMode; label: string }[] = [
    { value: 'normal', label: '普通' },
    { value: 'skill', label: 'Skill' },
    { value: 'agent', label: 'Agent' },
];

export function ChatAgentGenPrefsPopover({
    prefs, onChange, imageConfigs, videoConfigs, isDark,
    className = 'w-[72px] shrink-0', chatPanelMode = 'agent', onSetChatPanelMode, onOpenChange,
    localSkillRootPath, onPickLocalSkillRoot, onCreateSkillFromChat, createSkillDisabledReason,
    iconOnly = false, showRunMode = chatPanelMode === 'agent',
}: ChatAgentGenPrefsPopoverProps) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const anchorRef = React.useRef<HTMLButtonElement>(null);
    const [skillRevision, setSkillRevision] = useState(0);

    useEffect(() => {
        const onSkillsChanged = () => setSkillRevision((v) => v + 1);
        window.addEventListener(SAVED_SKILLS_CHANGED_EVENT, onSkillsChanged);
        window.addEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, onSkillsChanged);
        return () => {
            window.removeEventListener(SAVED_SKILLS_CHANGED_EVENT, onSkillsChanged);
            window.removeEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, onSkillsChanged);
        };
    }, []);

    const activeSkillName = useMemo(() => {
        void skillRevision;
        return prefs.activeSkillId ? resolveSkillLibraryItem(prefs.activeSkillId)?.name : undefined;
    }, [prefs.activeSkillId, skillRevision]);

    useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);

    useEffect(() => {
        if (!open) return;
        const onDoc = (event: MouseEvent) => {
            const target = event.target as Element | null;
            if (!target || anchorRef.current?.contains(target)) return;
            if (target.closest('[data-chat-agent-gen-prefs-panel], .node-dropdown-menu, [data-platform-group-picker-menu], [data-chat-platform-group-picker], [data-chat-agent-skill-menu], [data-local-file-skill-lib-menu]')) return;
            setOpen(false);
        };
        const onEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            // The nested Skill picker handles its own Escape before the parent closes.
            if (document.querySelector('[data-chat-agent-skill-menu]')) return;
            setOpen(false);
            anchorRef.current?.focus();
        };
        document.addEventListener('mousedown', onDoc, true);
        document.addEventListener('keydown', onEscape);
        return () => {
            document.removeEventListener('mousedown', onDoc, true);
            document.removeEventListener('keydown', onEscape);
        };
    }, [open]);

    const setPartial = (patch: Partial<ChatAgentGenPrefs>) => onChange(mergeChatAgentGenPrefs(prefs, patch));
    const triggerLabel = chatPanelMode === 'local-skill' ? '绘画' : prefs.askMode !== 'auto' ? '问询' : prefs.auto ? '自动' : '偏好';

    return <div className={`relative overflow-visible shrink-0 ${className}`} data-chat-agent-gen-prefs>
        <button ref={anchorRef} type="button" title={tUi("生成偏好：{0}", summarizeChatAgentGenPrefs(prefs, activeSkillName))}
            aria-label={tUi("生成偏好")} aria-expanded={open} aria-haspopup="dialog"
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen(!open); }}
            onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
            className={iconOnly
                ? `sketch-chat-toolbar-icon-btn ${open ? 'is-open' : ''} ${prefs.auto ? 'is-active' : ''}`
                : `node-dropdown-button w-full min-w-0 flex items-center justify-between gap-1 px-2 py-1 text-xs rounded border outline-none transition-colors text-node-chat-select ${isDark ? 'bg-transparent hover:bg-white/5 text-white border-white/30 cursor-pointer' : 'bg-white border-zinc-300 text-zinc-800 cursor-pointer'} ${open ? 'node-dropdown-button--open' : ''}`}>
            {iconOnly ? <Sparkles size={14} /> : <><span className="truncate min-w-0 flex-1 text-left">{tUi(triggerLabel)}</span><ChevronDown size={14} className={`shrink-0 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} /></>}
        </button>
        <FloatingPortalMenu open={open} anchorRef={anchorRef} isDark={isDark} placement="auto" gap={6} unstyled zIndex={10200}
            dataPortalAttr="data-chat-agent-gen-prefs-panel" className={`harness-picker harness-image-picker ${isDark ? 'is-dark' : ''}`}>
            <ChatGenerationPrefsContent prefs={prefs} onChange={onChange} imageConfigs={imageConfigs} videoConfigs={videoConfigs}
                isDark={isDark} onClose={() => setOpen(false)} showRunMode={showRunMode} persistModelSettings>
                {onSetChatPanelMode && <div className="harness-image-setting"><span>{tUi("模式")}</span><div className="harness-picker-segments">
                    {MODE_OPTIONS.map((option) => <button key={option.value} type="button" aria-pressed={chatPanelMode === option.value} onClick={() => {
                        onSetChatPanelMode(option.value);
                        if (!isChatPrefsPopoverMode(option.value)) setOpen(false);
                    }}>{tUi(option.label)}</button>)}
                </div></div>}
                {chatPanelMode === 'local-skill' && onPickLocalSkillRoot && <button type="button" className="harness-image-setting" title={localSkillRootPath || tUi("选择本地 Skill 目录")} onClick={onPickLocalSkillRoot}>
                    <span>{tUi("工作区")}</span><strong>{localSkillRootPath?.replace(/\\/g, '/').split('/').filter(Boolean).pop() || tUi("选择目录")}</strong>
                </button>}
                {chatPanelMode === 'agent' && <div className="harness-image-setting"><span>Skill</span>
                    <ChatAgentSkillPicker variant="harness" isDark={isDark} value={prefs.activeSkillId}
                        onChange={(activeSkillId) => setPartial({ activeSkillId })}
                        onCreateFromChat={onCreateSkillFromChat} createDisabledReason={createSkillDisabledReason} />
                </div>}
            </ChatGenerationPrefsContent>
        </FloatingPortalMenu>
    </div>;
}

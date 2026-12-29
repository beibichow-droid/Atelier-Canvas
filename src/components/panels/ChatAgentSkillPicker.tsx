import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, Plus, Search, Upload, X } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import {
    addSavedSkill,
    getSavedSkills,
    SAVED_SKILLS_CHANGED_EVENT,
    type SavedSkillItem,
} from '../../config/savedSkills';
import {
    LOCAL_FILE_SKILLS_CHANGED_EVENT,
    resolveSkillLibraryItem,
    toBrowsableLocalFileSkill,
    type BrowsableSkillItem,
} from '../../config/localFileSkills';
import { LocalFileSkillBrowser } from './LocalFileSkillBrowser';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type ChatAgentSkillPickerProps = {
    value: string | null | undefined;
    onChange: (skillId: string | null, skill?: SavedSkillItem | null) => void;
    isDark: boolean;
    /** compact = icon button for message actions; inline = chip in prefs row */
    variant?: 'compact' | 'inline' | 'harness';
    /** 菜单水平对齐；inline 默认向右展开（避免贴右边缘被裁切） */
    menuAlign?: 'left' | 'center' | 'right';
    className?: string;
    title?: string;
    disabled?: boolean;
    additionalSkills?: SavedSkillItem[];
    menuPlacement?: 'above' | 'below' | 'auto';
    onCreateFromChat?: () => void;
    createDisabledReason?: string;
};

export function ChatAgentSkillPicker({
    value,
    onChange,
    isDark,
    variant = 'inline',
    menuAlign,
    className = '',
    title,
    disabled = false,
    additionalSkills = [],
    menuPlacement = 'above',
    onCreateFromChat,
    createDisabledReason,
}: ChatAgentSkillPickerProps) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const isHarness = variant === 'harness';
    const [openPlacement, setOpenPlacement] = useState<'above' | 'below'>('above');
    const [source, setSource] = useState<'cache' | 'browse' | 'preset'>('cache');
    const [skills, setSkills] = useState<SavedSkillItem[]>(() => getSavedSkills());
    const [addingSkill, setAddingSkill] = useState(false);
    const [addForm, setAddForm] = useState({ name: '', content: '' });
    const anchorRef = useRef<HTMLButtonElement>(null);
    const addNameInputRef = useRef<HTMLInputElement>(null);
    const importFileInputRef = useRef<HTMLInputElement>(null);

    const refreshSkills = useCallback(() => {
        setSkills(getSavedSkills());
    }, []);

    useEffect(() => {
        refreshSkills();
        const onChanged = () => refreshSkills();
        window.addEventListener(SAVED_SKILLS_CHANGED_EVENT, onChanged);
        window.addEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, onChanged);
        return () => {
            window.removeEventListener(SAVED_SKILLS_CHANGED_EVENT, onChanged);
            window.removeEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, onChanged);
        };
    }, [refreshSkills]);

    useEffect(() => {
        if (!open) {
            setQuery('');
            setAddingSkill(false);
            setAddForm({ name: '', content: '' });
            return;
        }
        refreshSkills();
        const onDoc = (e: MouseEvent) => {
            const el = e.target as Element | null;
            if (!el) return;
            if (anchorRef.current?.contains(e.target as Node)) return;
            if (el.closest('[data-chat-agent-skill-menu]')) return;
            if (el.closest('[data-local-file-skill-lib-menu]')) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', onDoc, true);
        const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); anchorRef.current?.focus(); } };
        document.addEventListener('keydown', onEscape);
        return () => { document.removeEventListener('mousedown', onDoc, true); document.removeEventListener('keydown', onEscape); };
    }, [open, refreshSkills]);

    const availableSkills = [...skills, ...additionalSkills];
    const visibleSkills = (source === 'preset' ? additionalSkills : skills).filter((skill) => !isHarness || `${skill.name} ${skill.content}`.toLowerCase().includes(query.trim().toLowerCase()));
    const activeSkill = availableSkills.find((s) => s.id === value)
        ?? resolveSkillLibraryItem(value)
        ?? null;
    const defaultTitle = activeSkill
        ? `已选 Skill：${activeSkill.name}（点击更换）`
        : '从 Skill 库选择工作流（本地缓存 / 本地浏览）';

    const handleSelect = (skill: SavedSkillItem | BrowsableSkillItem | null) => {
        onChange(skill?.id ?? null, skill);
        setOpen(false);
    };

    useEffect(() => {
        if (!addingSkill) return;
        const timer = window.setTimeout(() => addNameInputRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
    }, [addingSkill]);

    const handleStartAddSkill = () => {
        setAddingSkill(true);
        setAddForm({ name: '', content: '' });
    };

    const handleCancelAddSkill = () => {
        setAddingSkill(false);
        setAddForm({ name: '', content: '' });
    };

    const handleImportSkillFileClick = () => {
        importFileInputRef.current?.click();
    };

    const handleImportSkillFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        const lowerName = file.name.toLowerCase();
        if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.md')) {
            if (typeof window !== 'undefined' && (window as any).__toastError) {
                (window as any).__toastError('仅支持 .txt 与 .md 文件');
            } else {
                alert(tUi("仅支持 .txt 与 .md 文件"));
            }
            return;
        }

        try {
            const text = await file.text();
            if (!text.trim()) {
                if (typeof window !== 'undefined' && (window as any).__toastError) {
                    (window as any).__toastError('文件内容为空');
                } else {
                    alert(tUi("文件内容为空"));
                }
                return;
            }

            const baseName = file.name.replace(/\.(txt|md)$/i, '').trim() || file.name;
            setAddForm((f) => ({
                name: f.name.trim() || baseName,
                content: text,
            }));

            if (typeof window !== 'undefined' && (window as any).__toastSuccess) {
                const kb = (new TextEncoder().encode(text).length / 1024).toFixed(1);
                (window as any).__toastSuccess(`已导入 ${file.name}（约 ${kb} KB，无字数截断）`);
            }
        } catch {
            if (typeof window !== 'undefined' && (window as any).__toastError) {
                (window as any).__toastError('读取文件失败，请重试');
            } else {
                alert(tUi("读取文件失败，请重试"));
            }
        }
    };

    const handleSaveNewSkill = () => {
        const name = addForm.name.trim();
        const content = addForm.content.trim();
        if (!name || !content) {
            if (typeof window !== 'undefined' && (window as any).__toastError) {
                (window as any).__toastError('请填写 Skill 名称和内容');
            } else {
                alert(tUi("请填写 Skill 名称和内容"));
            }
            return;
        }
        const saved = addSavedSkill({ name, content });
        refreshSkills();
        setAddingSkill(false);
        setAddForm({ name: '', content: '' });
        if (typeof window !== 'undefined' && (window as any).__toastSuccess) {
            (window as any).__toastSuccess('已保存到 Skill 库，可在 Agent 节点中选用');
        }
        handleSelect(saved);
    };

    const resolvedMenuAlign = menuAlign ?? (variant === 'inline' ? 'right' : 'left');

    const triggerClass =
        isHarness ? `harness-composer-action ${activeSkill ? 'is-selected' : ''}` : variant === 'compact'
            ? `sketch-chat-assistant-action-btn ${activeSkill ? 'sketch-chat-assistant-action-btn--skill-active' : ''}`
            : `sketch-chat-agent-skill-btn ${activeSkill ? 'sketch-chat-agent-skill-btn--active' : ''} ${
                  isDark ? 'sketch-chat-agent-skill-btn-dark' : ''
              }`;

    return (
        <div className={`relative ${className}`} data-chat-agent-skill-picker>
            <button
                ref={anchorRef}
                type="button"
                className={triggerClass}
                disabled={disabled}
                title={title || defaultTitle}
                aria-label={activeSkill ? `Skill：${activeSkill.name}` : tUi("调用 Skill")}
                aria-expanded={open}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (disabled) return;
                    const rect = anchorRef.current?.getBoundingClientRect();
                    setOpenPlacement(menuPlacement !== 'auto' ? menuPlacement : rect && window.innerHeight - rect.bottom >= 340 ? 'below' : 'above');
                    setOpen((v) => !v);
                }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <BookOpen size={variant === 'inline' ? 12 : 14} />
                {variant !== 'compact' ? (
                    <span className="sketch-chat-agent-skill-btn-label truncate max-w-[72px]">
                        {activeSkill ? activeSkill.name : 'Skill'}
                    </span>
                ) : null}
                {isHarness && <ChevronDown size={12} />}
            </button>

            <FloatingPortalMenu
                open={open}
                anchorRef={anchorRef}
                isDark={isDark}
                placement={isHarness ? 'auto' : openPlacement}
                align={resolvedMenuAlign}
                gap={6}
                unstyled
                zIndex={10350}
                dataPortalAttr="data-chat-agent-skill-menu"
                className={isHarness ? `harness-picker harness-skill-picker ${isDark ? 'is-dark' : ''}` : `sketch-chat-agent-skill-menu ${source === 'browse' ? 'sketch-chat-agent-skill-menu--browse' : ''} ${isDark ? 'sketch-chat-agent-skill-menu-dark' : ''}`}
            >
                <div className="sketch-chat-agent-skill-menu-head">
                    <span>{isHarness ? tUi("选择 Skill") : tUi("Skill 库")}</span>
                    <div className="sketch-chat-agent-skill-menu-head-actions">
                        {!addingSkill && source === 'cache' ? (
                            <button
                                type="button"
                                className="sketch-chat-agent-skill-menu-add"
                                onClick={handleStartAddSkill}
                                title={tUi("手动添加 Skill 到库中")}
                            >
                                <Plus size={12} />
                                <span>{tUi("添加")}</span>
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className="sketch-chat-agent-skill-menu-close"
                            onClick={() => setOpen(false)}
                            aria-label={tUi("关闭")}
                        >
                            <X size={14} />
                        </button>
                    </div>
                </div>
                {!addingSkill ? (
                    <div className="sketch-chat-agent-skill-menu-tabs">
                        <button
                            type="button"
                            className={source === 'cache' ? 'is-active' : ''}
                            onClick={() => setSource('cache')}
                        >
                            {isHarness ? tUi("已保存") : tUi("本地缓存")}
                        </button>
                        <button
                            type="button"
                            className={source === 'browse' ? 'is-active' : ''}
                            onClick={() => setSource('browse')}
                        >
                            {isHarness ? tUi("本地目录") : tUi("本地浏览")}
                        </button>
                        {additionalSkills.length > 0 && <button type="button" className={source === 'preset' ? 'is-active' : ''} onClick={() => setSource('preset')}>{tUi("已有预设")}</button>}
                    </div>
                ) : null}
                {isHarness && !addingSkill && source !== 'browse' && <label className="harness-picker-search"><Search size={14} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tUi("搜索 Skill")} /></label>}
                {onCreateFromChat && !addingSkill && source === 'cache' ? (
                    <button
                        type="button"
                        className={`sketch-chat-agent-skill-menu-create ${createDisabledReason ? 'is-disabled' : ''}`}
                        disabled={Boolean(createDisabledReason)}
                        title={createDisabledReason || tUi("把当前对话蒸馏成可复用 Skill")}
                        onClick={() => {
                            if (createDisabledReason) return;
                            setOpen(false);
                            onCreateFromChat();
                        }}
                    >
                        <Plus size={12} />
                        <span>
                            <strong>{tUi("基于此对话创建 Skill")}</strong>
                            <em>{tUi("Skill 模式会先问方向，再写成画布可执行 Skill")}</em>
                        </span>
                    </button>
                ) : null}
                {addingSkill ? (
                    <div className="sketch-chat-agent-skill-menu-form">
                        <div className="sketch-chat-agent-skill-menu-form-head">
                            <div className="sketch-chat-agent-skill-menu-form-title">{tUi("新建 Skill")}</div>
                            <button
                                type="button"
                                className="sketch-chat-agent-skill-menu-form-import"
                                onClick={handleImportSkillFileClick}
                                title={tUi("从 .txt / .md 日志导入全文到内容区（不限字数）")}
                            >
                                <Upload size={12} />
                                <span>{tUi("导入")}</span>
                            </button>
                            <input
                                ref={importFileInputRef}
                                type="file"
                                accept=".txt,.md,text/plain,text/markdown"
                                className="hidden"
                                aria-hidden
                                onChange={(e) => void handleImportSkillFileChange(e)}
                            />
                        </div>
                        <input
                            ref={addNameInputRef}
                            type="text"
                            className="sketch-chat-agent-skill-menu-form-input"
                            placeholder={tUi("Skill 名称")}
                            value={addForm.name}
                            onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') handleCancelAddSkill();
                            }}
                        />
                        <textarea
                            className="sketch-chat-agent-skill-menu-form-textarea rh-scroll-minimal"
                            placeholder={tUi("Skill 内容（工作流说明、提示词等）")}
                            value={addForm.content}
                            onChange={(e) => setAddForm((f) => ({ ...f, content: e.target.value }))}
                            rows={4}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') handleCancelAddSkill();
                            }}
                        />
                        <div className="sketch-chat-agent-skill-menu-form-actions">
                            <button
                                type="button"
                                className="sketch-chat-agent-skill-menu-form-save"
                                onClick={handleSaveNewSkill}
                            >
                                {tUi("保存到 Skill 库")}</button>
                            <button
                                type="button"
                                className="sketch-chat-agent-skill-menu-form-cancel"
                                onClick={handleCancelAddSkill}
                            >
                                {tUi("取消")}</button>
                        </div>
                    </div>
                ) : null}
                {source === 'browse' && !addingSkill ? (
                    <LocalFileSkillBrowser
                        isDark={isDark}
                        variant="menu"
                        selectedId={value}
                        applyLabel="选用"
                        onApply={(entry) => handleSelect(toBrowsableLocalFileSkill(entry))}
                    />
                ) : null}
                {activeSkill && !addingSkill ? (
                    <button
                        type="button"
                        className="sketch-chat-agent-skill-menu-clear"
                        onClick={() => handleSelect(null)}
                    >
                        {tUi("清除当前 Skill")}</button>
                ) : null}
                {source === 'cache' && !addingSkill && visibleSkills.length === 0 ? (
                    <p className="sketch-chat-agent-skill-menu-empty">
                        {isHarness ? (query ? tUi("没有匹配的 Skill") : tUi("添加一个 Skill，或从本地目录选用。")) : tUi("暂无缓存 Skill。点右上角「添加」，或切到「本地浏览」读取电脑文件夹里的 .md。")}
                    </p>
                ) : source !== 'browse' && !addingSkill ? (
                    <ul className="sketch-chat-agent-skill-menu-list">
                        {visibleSkills.map((skill) => {
                            const selected = skill.id === value;
                            const preview = skill.content.replace(/\s+/g, ' ').trim().slice(0, 120);
                            return (
                                <li key={skill.id}>
                                    <button
                                        type="button"
                                        className={
                                            selected
                                                ? 'sketch-chat-agent-skill-menu-item sketch-chat-agent-skill-menu-item--active'
                                                : 'sketch-chat-agent-skill-menu-item'
                                        }
                                        onClick={() => handleSelect(skill)}
                                    >
                                        <span className="sketch-chat-agent-skill-menu-item-name">
                                            {selected ? <Check size={12} className="shrink-0" /> : null}
                                            <span className="truncate">{skill.name}</span>
                                        </span>
                                        {preview ? (
                                            <span className="sketch-chat-agent-skill-menu-item-preview">{preview}</span>
                                        ) : null}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                ) : null}
            </FloatingPortalMenu>
        </div>
    );
}

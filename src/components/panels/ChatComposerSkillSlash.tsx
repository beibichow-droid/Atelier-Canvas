import React from 'react';
import { BookOpen, FolderOpen } from 'lucide-react';
import type { BrowsableSkillItem } from '../../config/localFileSkills';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ChatComposerSkillSlashMenu({
    skills,
    query,
    activeIndex,
    isDark,
    position,
    menuRef,
    onHover,
    onSelect,
}: {
    skills: BrowsableSkillItem[];
    query: string;
    activeIndex: number;
    isDark: boolean;
    position: { left: number; top: number };
    menuRef: React.RefObject<HTMLDivElement>;
    onHover: (index: number) => void;
    onSelect: (skill: BrowsableSkillItem) => void;
}) {
    useUiLanguage();
    return (
        <div
            ref={menuRef}
            data-chat-skill-slash-menu
            className={`sketch-chat-agent-skill-menu ${isDark ? 'sketch-chat-agent-skill-menu-dark' : ''}`}
            style={{ position: 'fixed', left: position.left, top: position.top, zIndex: 10400 }}
        >
            <div className="sketch-chat-agent-skill-menu-head">
                <span>Skill</span>
            </div>
            {skills.length === 0 ? (
                <p className="sketch-chat-agent-skill-menu-empty">
                    {query.trim() ? tUi("没有匹配的 Skill") : tUi("还没有缓存或本地浏览 Skill")}
                </p>
            ) : (
                <ul className="sketch-chat-agent-skill-menu-list">
                    {skills.map((skill, index) => (
                        <li key={skill.id}>
                            <button
                                type="button"
                                className={
                                    index === activeIndex
                                        ? 'sketch-chat-agent-skill-menu-item sketch-chat-agent-skill-menu-item--active'
                                        : 'sketch-chat-agent-skill-menu-item'
                                }
                                onMouseEnter={() => onHover(index)}
                                onMouseDown={(event) => {
                                    event.preventDefault();
                                    onSelect(skill);
                                }}
                            >
                                <span className="sketch-chat-agent-skill-menu-item-name">
                                    {skill.source === 'local-file' ? (
                                        <FolderOpen size={12} className="shrink-0" />
                                    ) : (
                                        <BookOpen size={12} className="shrink-0" />
                                    )}
                                    <span className="local-file-skill-name">{skill.name}</span>
                                </span>
                                <span className="sketch-chat-agent-skill-menu-item-preview">
                                    {skill.source === 'local-file'
                                        ? tUi("{0} · 本地浏览", skill.category || skill.rootLabel || '本地浏览')
                                        : tUi("本地缓存")}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="sketch-chat-skill-slash-footer">{tUi("输入关键词匹配缓存或本地文件夹 Skill")}</div>
        </div>
    );
}

export function ChatComposerSkillChip({
    name,
    isDark,
    onClear,
}: {
    name: string;
    isDark: boolean;
    onClear: () => void;
}) {
    useUiLanguage();
    return (
        <span className={`sketch-chat-skill-chip ${isDark ? 'sketch-chat-skill-chip-dark' : ''}`}>
            <BookOpen size={13} className="shrink-0" />
            <span className="truncate max-w-[148px]">{name}</span>
            <button type="button" aria-label={tUi("取消当前 Skill")} onClick={onClear}>
                ×
            </button>
        </span>
    );
}

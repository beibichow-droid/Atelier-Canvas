import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, FileText, Folder, FolderPlus, RefreshCw, Search, X } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { useLocalFileSkills } from '../../hooks/useLocalFileSkills';
import type { LocalFileSkillEntry } from '../../config/localFileSkills';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function LocalFileSkillBrowser({
    isDark,
    variant = 'node',
    selectedId,
    applyLabel = '应用',
    onApply,
}: {
    isDark: boolean;
    variant?: 'node' | 'menu';
    selectedId?: string | null;
    applyLabel?: string;
    onApply: (entry: LocalFileSkillEntry) => void;
}) {
    useUiLanguage();
    const skills = useLocalFileSkills();
    const isMenu = variant === 'menu';
    const [libOpen, setLibOpen] = useState(false);
    const libAnchorRef = useRef<HTMLButtonElement>(null);
    const stopDrag = (event: React.SyntheticEvent) => event.stopPropagation();
    const activeLib = skills.libraries.find((lib) => lib.active) || skills.libraries[0] || null;

    useEffect(() => {
        if (!libOpen) return;
        const onDoc = (event: MouseEvent) => {
            const el = event.target as Element | null;
            if (!el) return;
            if (libAnchorRef.current?.contains(el)) return;
            if (el.closest('[data-local-file-skill-lib-menu]')) return;
            setLibOpen(false);
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [libOpen]);

    const cardClass = isDark
        ? 'border-transparent bg-white/[0.03] hover:bg-white/[0.06]'
        : 'border-transparent bg-black/[0.03] hover:bg-black/[0.05]';
    const textClass = isDark ? 'text-zinc-100' : 'text-zinc-800';
    const mutedClass = isDark ? 'text-zinc-300' : 'text-zinc-500';
    const btnClass = isDark
        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900';

    const empty = skills.folders.length === 0
        ? '点「添加目录」选择一个或多个 Skill 文件夹。按子文件夹浏览 .md，不会写入本地缓存。'
        : skills.error
            ? skills.error
            : skills.loading
                ? '正在读取本地文件夹…'
                : '这个文件夹里没有可浏览的 .md Skill。';

    const renderFileRow = (entry: LocalFileSkillEntry, category?: string) => {
        const selected = selectedId === entry.id;
        const label = category || entry.category;
        if (isMenu) {
            return (
                <button
                    key={entry.id}
                    type="button"
                    className={
                        selected
                            ? 'sketch-chat-agent-skill-menu-item sketch-chat-agent-skill-menu-item--active'
                            : 'sketch-chat-agent-skill-menu-item'
                    }
                    onClick={() => onApply(entry)}
                    onMouseDown={stopDrag}
                    title={entry.relPath}
                >
                    <span className="sketch-chat-agent-skill-menu-item-name">
                        <FileText size={13} className="shrink-0" />
                        <span className="truncate">{entry.name}</span>
                    </span>
                    <span className="sketch-chat-agent-skill-menu-item-preview">
                        {entry.rootLabel ? `${entry.rootLabel} / ${label}` : label}
                    </span>
                </button>
            );
        }
        return (
            <div
                key={entry.id}
                className={`flex items-center justify-between pl-3 pr-1 py-1 rounded-lg border transition-colors ${cardClass}`}
                title={entry.relPath}
            >
                <span className={`text-[11px] truncate flex-1 mr-2 ${textClass}`}>{entry.name}</span>
                <button
                    data-gen-prompt-apply
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onApply(entry);
                    }}
                    onPointerDown={stopDrag}
                    onMouseDown={stopDrag}
                    className={`relative z-10 px-2 py-1 text-[10px] rounded-md border transition-colors shrink-0 ${btnClass}`}
                >
                    {tUi(applyLabel)}
                </button>
            </div>
        );
    };

    const gridClass = isMenu
        ? 'sketch-chat-agent-skill-menu-list'
        : 'grid grid-cols-3 gap-1 max-h-48 overflow-y-auto rh-scroll-minimal';

    return (
        <div
            className={`local-file-skill-browser ${isMenu ? 'local-file-skill-browser--menu' : ''}`}
            onMouseDown={stopDrag}
            onPointerDown={stopDrag}
        >
            <div className="local-file-skill-browser-toolbar">
                {activeLib ? (
                    <>
                        <button
                            ref={libAnchorRef}
                            type="button"
                            className={`local-file-skill-lib-trigger ${isDark ? 'is-dark' : ''}`}
                            onClick={() => setLibOpen((open) => !open)}
                            title={activeLib.path}
                        >
                            <span className="truncate">{activeLib.name}</span>
                            <ChevronDown size={11} className={libOpen ? 'rotate-180' : ''} />
                        </button>
                        <FloatingPortalMenu
                            open={libOpen}
                            anchorRef={libAnchorRef}
                            isDark={isDark}
                            placement="below"
                            align="left"
                            gap={6}
                            unstyled
                            zIndex={10400}
                            minWidth={220}
                            dataPortalAttr="data-local-file-skill-lib-menu"
                            className={`sketch-chat-agent-skill-menu ${isDark ? 'sketch-chat-agent-skill-menu-dark' : ''}`}
                        >
                            {skills.libraries.map((lib) => (
                                <div key={lib.path} className="local-file-skill-lib-row">
                                    <button
                                        type="button"
                                        className={
                                            lib.active
                                                ? 'sketch-chat-agent-skill-menu-item sketch-chat-agent-skill-menu-item--active'
                                                : 'sketch-chat-agent-skill-menu-item'
                                        }
                                        title={lib.path}
                                        onClick={() => {
                                            skills.switchFolder(lib.path);
                                            setLibOpen(false);
                                        }}
                                    >
                                        <span className="sketch-chat-agent-skill-menu-item-name">
                                            {lib.active ? <Check size={12} className="shrink-0" /> : <Folder size={12} className="shrink-0" />}
                                            <span className="truncate">{lib.name}</span>
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        className="local-file-skill-lib-remove"
                                        title={tUi("移除这个文件夹")}
                                        onClick={() => {
                                            void skills.removeFolder(lib.path);
                                            if (skills.libraries.length <= 1) setLibOpen(false);
                                        }}
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                            ))}
                        </FloatingPortalMenu>
                    </>
                ) : null}
                <div className="local-file-skill-browser-search">
                    <Search size={10} />
                    <input
                        type="text"
                        value={skills.query}
                        onChange={(e) => skills.setQuery(e.target.value)}
                        placeholder={tUi("搜索本地 .md")}
                        className={isDark ? 'local-file-skill-browser-search-input is-dark' : 'local-file-skill-browser-search-input'}
                        onMouseDown={stopDrag}
                    />
                </div>
                <button
                    type="button"
                    className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 shrink-0 ${btnClass}`}
                    onClick={() => void skills.addFolders()}
                    title={tUi("可一次多选，继续添加更多本地 Skill 文件夹")}
                >
                    <FolderPlus size={12} />
                    {tUi("添加目录")}</button>
                {skills.folders.length > 0 ? (
                    <button
                        type="button"
                        className={`p-1 rounded-md border transition-colors ${btnClass}`}
                        onClick={() => void skills.refresh()}
                        title={tUi("重新扫描全部已添加文件夹")}
                    >
                        <RefreshCw size={11} />
                    </button>
                ) : null}
            </div>
            {skills.rootPath && skills.crumbs.length > 1 ? (
                <div className={`local-file-skill-browser-crumbs ${mutedClass}`}>
                    {skills.crumbs.map((crumb, index) => (
                        <React.Fragment key={crumb.relPath}>
                            {index > 0 ? <span className="local-file-skill-crumb-sep">/</span> : null}
                            <button
                                type="button"
                                className="local-file-skill-browser-crumb"
                                title={crumb.name}
                                onClick={() => skills.navigate(crumb.relPath)}
                            >
                                {crumb.name}
                            </button>
                        </React.Fragment>
                    ))}
                </div>
            ) : null}
            {skills.searching ? (
                <div className={gridClass} data-scrollable="true">
                    {skills.searchMatches.length === 0 ? (
                        <div className={`py-4 text-center text-[10px] ${isMenu ? '' : 'col-span-3'} ${mutedClass}`}>
                            {tUi("没有匹配的本地 Skill")}</div>
                    ) : (
                        skills.searchMatches.map((entry) => renderFileRow(entry, entry.category))
                    )}
                </div>
            ) : skills.folders.length === 0 || (skills.listing.folders.length === 0 && skills.listing.files.length === 0) ? (
                <div className={`py-4 text-center text-[12px] leading-5 ${mutedClass}`}>{empty}</div>
            ) : isMenu ? (
                <div className="sketch-chat-agent-skill-menu-list">
                    {skills.listing.folders.map((folder) => (
                        <button
                            key={folder.relPath}
                            type="button"
                            className="sketch-chat-agent-skill-menu-item"
                            onClick={() => skills.navigate(folder.relPath)}
                            onMouseDown={stopDrag}
                            title={folder.name}
                        >
                            <span className="sketch-chat-agent-skill-menu-item-name">
                                <Folder size={13} className="shrink-0" />
                                <span className="truncate">{folder.name}</span>
                            </span>
                            <span className="sketch-chat-agent-skill-menu-item-preview">{tUi("文件夹")}</span>
                        </button>
                    ))}
                    {skills.listing.files.map((entry) => renderFileRow(entry))}
                </div>
            ) : (
                <div className={gridClass} data-scrollable="true">
                    {skills.listing.folders.map((folder) => (
                        <button
                            key={folder.relPath}
                            type="button"
                            onClick={() => skills.navigate(folder.relPath)}
                            onMouseDown={stopDrag}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors text-left ${cardClass}`}
                            title={folder.name}
                        >
                            <Folder size={12} className={`shrink-0 ${textClass}`} />
                            <span className={`text-[11px] truncate ${textClass}`}>{folder.name}</span>
                        </button>
                    ))}
                    {skills.listing.files.map((entry) => renderFileRow(entry))}
                </div>
            )}
        </div>
    );
}

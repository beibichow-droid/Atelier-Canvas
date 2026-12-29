import { ChevronDown, FolderTree, ListCollapse, Pin, PinOff, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { FileKindIcon, WorkspaceTypeTag } from './WorkspaceFileTile';
import { filterWorkspaceFiles, groupFilesByFolder, type WorkspaceFile } from './workspaceFiles';

/**
 * 导航栏：从左栏边缘滑出的树形目录。未固定时点外部或 Esc 收起；固定后常驻在文件栏左侧。
 * 只负责定位，选中后由中栏预览。
 */
export function WorkspaceNavigator({ files, selectedId, pinned, onPin, onSelect, onClose }: {
    files: readonly WorkspaceFile[];
    selectedId: string | null;
    pinned: boolean;
    onPin: (pinned: boolean) => void;
    onSelect: (id: string) => void;
    onClose: () => void;
}) {
    useUiLanguage();
    const panel = useRef<HTMLElement>(null);
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
    const groups = useMemo(() => groupFilesByFolder(filterWorkspaceFiles(files, query)), [files, query]);
    useEffect(() => {
        if (pinned) return;
        const down = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (panel.current?.contains(target) || target?.closest('[data-pw-navigator-toggle]')) return;
            onClose();
        };
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        document.addEventListener('pointerdown', down, true);
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key); };
    }, [pinned, onClose]);
    useEffect(() => {
        panel.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    }, [selectedId]);
    const toggle = (key: string) => setCollapsed(current => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    const allCollapsed = groups.length > 0 && groups.every(group => collapsed.has(group.key));

    return (
        <nav ref={panel} className={`pw-navigator${pinned ? ' is-pinned' : ''}`} aria-label={tUi('导航栏')}>
            <header className="pw-pane-head">
                <FolderTree size={15} aria-hidden />
                <strong>{tUi('导航栏')}</strong>
                <span className="pw-pane-head__spacer" />
                <button type="button" className="pw-icon-btn" aria-label={tUi(allCollapsed ? '全部展开' : '全部折叠')}
                    onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map(group => group.key)))}><ListCollapse size={14} /></button>
                <button type="button" className={`pw-icon-btn${pinned ? ' is-active' : ''}`} aria-pressed={pinned} aria-label={tUi(pinned ? '取消固定' : '固定导航栏')}
                    onClick={() => onPin(!pinned)}>{pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
            </header>
            <label className="pw-search">
                <Search size={14} aria-hidden />
                <input type="search" value={query} placeholder={tUi('搜索项目文件')} aria-label={tUi('搜索项目文件')} autoFocus={!pinned} onChange={event => setQuery(event.target.value)} />
            </label>
            <div className="pw-navigator__tree" role="tree">
                {groups.map(group => {
                    const closed = collapsed.has(group.key);
                    return (
                        <div key={group.key} role="treeitem" aria-expanded={!closed} aria-selected={false}>
                            <button type="button" className="pw-tree__group" onClick={() => toggle(group.key)}>
                                <ChevronDown size={13} className={closed ? 'is-closed' : undefined} aria-hidden />
                                <span>{tUi(group.title)}</span>
                            </button>
                            {closed ? null : (
                                <div role="group">
                                    {group.files.map(file => (
                                        <button key={file.id} type="button" role="treeitem" aria-selected={file.id === selectedId} aria-current={file.id === selectedId}
                                            className={`pw-tree__item${file.id === selectedId ? ' is-active' : ''}`} title={file.relPath || file.name}
                                            onClick={() => { onSelect(file.id); if (!pinned) onClose(); }}>
                                            {file.tag ? <WorkspaceTypeTag tag={file.tag} /> : <FileKindIcon kind={file.kind} />}
                                            <span>{file.name}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
                {!groups.length ? <p className="pw-empty">{tUi(query ? '没有匹配的文件' : '还没有项目文件')}</p> : null}
            </div>
        </nav>
    );
}

import { Check, Ellipsis, FolderKanban, List, SlidersHorizontal } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import {
    updateConversationView,
    useConversationView,
    type ConversationArchiveFilter,
    type ConversationGroupBy,
    type ConversationOrderBy,
} from './studioConversationListState';
import { requestOpenStudioSidebarNavCustomizer } from './studioSidebarNavStore';
import { studioSidebarCssVars, useStudioSidebarTheme } from './studioSidebarTheme';


export type StudioOrganizeMode = 'project' | 'list';

export function StudioOrganizeMenu({
    mode,
    onChange,
}: {
    mode: StudioOrganizeMode;
    onChange: (mode: StudioOrganizeMode) => void;
}) {
    useUiLanguage();
    const trigger = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    const convView = useConversationView();
    const sidebarTheme = useStudioSidebarTheme();

    useLayoutEffect(() => {
        if (!position || !panel.current || !trigger.current) return;
        const rect = trigger.current.getBoundingClientRect();
        const bounds = panel.current.getBoundingClientRect();
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - bounds.width - 8));
        const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - bounds.height - 8));
        if (Math.abs(position.left - left) > 1 || Math.abs(position.top - top) > 1) {
            setPosition({ left, top });
        }
    }, [position]);

    useEffect(() => {
        if (!position) return;
        const outside = (event: PointerEvent) => {
            const target = event.target as Node;
            if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setPosition(null);
        };
        const close = () => setPosition(null);
        window.addEventListener('pointerdown', outside);
        window.addEventListener('resize', close);
        return () => {
            window.removeEventListener('pointerdown', outside);
            window.removeEventListener('resize', close);
        };
    }, [position]);

    const close = () => {
        setPosition(null);
        trigger.current?.focus({ preventScroll: true });
    };

    const chooseMode = (next: StudioOrganizeMode) => {
        onChange(next);
        close();
    };

    const setGroupBy = (groupBy: ConversationGroupBy) => {
        updateConversationView({ groupBy });
    };

    const setOrderBy = (orderBy: ConversationOrderBy) => {
        updateConversationView({ orderBy });
    };

    const setArchivedFilter = (archivedFilter: ConversationArchiveFilter) => {
        updateConversationView({ archivedFilter });
    };

    return (
        <>
            <button
                ref={trigger}
                type="button"
                className="studio-tree-action"
                title={tUi("整理侧边栏")}
                aria-label={tUi("整理侧边栏")}
                aria-haspopup="menu"
                aria-expanded={!!position}
                data-organize-open={position ? '' : undefined}
                onClick={() => {
                    if (position) {
                        setPosition(null);
                        return;
                    }
                    const rect = trigger.current!.getBoundingClientRect();
                    setPosition({
                        left: Math.max(8, Math.min(rect.left, window.innerWidth - 236)),
                        top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 340)),
                    });
                }}
            >
                <Ellipsis size={15} strokeWidth={1.75} />
            </button>
            {position && createPortal(
                <div
                    ref={panel}
                    role="menu"
                    aria-label={tUi("整理侧边栏")}
                    className="studio-project-menu studio-organize-menu"
                    style={{ ...studioSidebarCssVars(sidebarTheme), ...position } as CSSProperties}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            event.preventDefault();
                            close();
                        }
                    }}
                >
                    <div className="studio-organize-heading">{tUi('画布排列')}</div>
                    <div className="studio-organize-segmented" role="group" aria-label={tUi('画布排列')}>
                        <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={mode === 'project'}
                            className={mode === 'project' ? 'is-active' : undefined}
                            onClick={() => chooseMode('project')}
                        >
                            <FolderKanban size={13} strokeWidth={1.7} />
                            <span>{tUi('按项目')}</span>
                        </button>
                        <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={mode === 'list'}
                            className={mode === 'list' ? 'is-active' : undefined}
                            onClick={() => chooseMode('list')}
                        >
                            <List size={13} strokeWidth={1.7} />
                            <span>{tUi('按列表')}</span>
                        </button>
                    </div>

                    <div role="separator" />
                    <div className="studio-organize-heading">{tUi('对话分组')}</div>
                    {([
                        ['workspace', '按工作区'],
                        ['workspace-tree', '目录树'],
                        ['flat', '平铺列表'],
                    ] as Array<[ConversationGroupBy, string]>).map(([value, label]) => (
                        <button
                            key={value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={convView.groupBy === value}
                            className="studio-organize-option"
                            onClick={() => setGroupBy(value)}
                        >
                            <span>{tUi(label)}</span>
                            {convView.groupBy === value && <Check size={13} strokeWidth={2} />}
                        </button>
                    ))}

                    <div role="separator" />
                    <div className="studio-organize-heading">{tUi('对话排序')}</div>
                    <div className="studio-organize-segmented" role="group" aria-label={tUi('对话排序')}>
                        <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={convView.orderBy === 'updated'}
                            className={convView.orderBy === 'updated' ? 'is-active' : undefined}
                            onClick={() => setOrderBy('updated')}
                        >
                            <span>{tUi('最近更新')}</span>
                        </button>
                        <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={convView.orderBy === 'manual'}
                            className={convView.orderBy === 'manual' ? 'is-active' : undefined}
                            onClick={() => setOrderBy('manual')}
                        >
                            <span>{tUi('手动排序')}</span>
                        </button>
                    </div>

                    <div role="separator" />
                    <div className="studio-organize-heading">{tUi('归档对话')}</div>
                    <div className="studio-organize-segmented is-three" role="group" aria-label={tUi('归档对话')}>
                        {([
                            ['hide', '隐藏'],
                            ['all', '全部'],
                            ['only', '仅归档'],
                        ] as Array<[ConversationArchiveFilter, string]>).map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                role="menuitemradio"
                                aria-checked={convView.archivedFilter === value}
                                className={convView.archivedFilter === value ? 'is-active' : undefined}
                                onClick={() => setArchivedFilter(value)}
                            >
                                <span>{tUi(label)}</span>
                            </button>
                        ))}
                    </div>

                    <div role="separator" />
                    <button
                        type="button"
                        role="menuitem"
                        className="studio-organize-customize"
                        onClick={() => {
                            setPosition(null);
                            requestOpenStudioSidebarNavCustomizer();
                        }}
                    >
                        <SlidersHorizontal size={13.5} strokeWidth={1.7} />
                        <span>{tUi('自定义导航…')}</span>
                    </button>
                </div>,
                document.body,
            )}
        </>
    );
}

import { Clipboard, Copy, Download, FolderOpen, LayoutGrid, LocateFixed, MessageSquarePlus, Quote, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { WorkspaceFile } from './workspaceFiles';

export type WorkspaceFileAction = 'quote' | 'new-thread' | 'reference' | 'delete' | 'duplicate' | 'download' | 'clipboard' | 'send' | 'locate' | 'reveal';

type Item = WorkspaceMenuItem<WorkspaceFileAction>;

/** 按文件能做的事列出菜单项（Flova 右键菜单的顺序，分三段）。 */
export function fileMenuItems(file: WorkspaceFile): Item[][] {
    const disk = file.source === 'disk';
    const media = file.kind !== 'document';
    const onCanvas = file.source === 'canvas' || !!file.canvasNodeId;
    const sections: Item[][] = [
        [
            { id: 'quote' as const, label: '添加到对话', icon: Quote },
            { id: 'new-thread' as const, label: '由此开启新会话', icon: MessageSquarePlus },
            ...(file.kind === 'image' ? [{ id: 'reference' as const, label: '作为参考生成', icon: Sparkles }] : []),
        ],
        [
            ...(disk ? [{ id: 'delete' as const, label: '删除', icon: Trash2, danger: true }, { id: 'duplicate' as const, label: '创建副本', icon: Copy }] : []),
            ...(media ? [{ id: 'download' as const, label: '下载', icon: Download }] : []),
            { id: 'clipboard' as const, label: '复制到剪贴板', icon: Clipboard },
        ],
        [
            ...(disk && (file.kind === 'image' || file.kind === 'document') ? [{ id: 'send' as const, label: '发送到画布', icon: LayoutGrid }] : []),
            ...(onCanvas ? [{ id: 'locate' as const, label: '在画布中定位', icon: LocateFixed }] : []),
            ...(disk ? [{ id: 'reveal' as const, label: '在文件夹中显示', icon: FolderOpen }] : []),
        ],
    ];
    return sections.filter(section => section.length);
}

export type WorkspaceMenuItem<T extends string = string> = { id: T; label: string; icon: typeof Quote; danger?: boolean; disabled?: boolean };

/** 文件右键菜单。 */
export function WorkspaceFileMenu({ file, x, y, onAction, onClose }: {
    file: WorkspaceFile; x: number; y: number;
    onAction: (action: WorkspaceFileAction, file: WorkspaceFile) => void;
    onClose: () => void;
}) {
    return <WorkspaceMenu label={file.name} sections={fileMenuItems(file)} x={x} y={y} onClose={onClose} onSelect={id => onAction(id, file)} />;
}

/** 通用右键菜单（文件、资产组、画板空白处共用）：贴着指针弹出，超出视口时翻到另一侧；点外部、Esc、滚动关闭。 */
export function WorkspaceMenu<T extends string>({ label, sections, x, y, onSelect, onClose }: {
    label: string; sections: WorkspaceMenuItem<T>[][]; x: number; y: number;
    onSelect: (id: T) => void;
    onClose: () => void;
}) {
    useUiLanguage();
    const menu = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({ left: x, top: y });
    useLayoutEffect(() => {
        const rect = menu.current?.getBoundingClientRect();
        if (!rect) return;
        setPosition({
            left: x + rect.width > window.innerWidth - 8 ? Math.max(8, x - rect.width) : x,
            top: y + rect.height > window.innerHeight - 8 ? Math.max(8, y - rect.height) : y,
        });
    }, [x, y]);
    useEffect(() => {
        const down = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) onClose(); };
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        document.addEventListener('pointerdown', down, true);
        document.addEventListener('keydown', key);
        window.addEventListener('scroll', onClose, true);
        window.addEventListener('blur', onClose);
        menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
        return () => {
            document.removeEventListener('pointerdown', down, true);
            document.removeEventListener('keydown', key);
            window.removeEventListener('scroll', onClose, true);
            window.removeEventListener('blur', onClose);
        };
    }, [onClose]);

    return createPortal(
        <div ref={menu} className="pw-file-menu" role="menu" aria-label={label} style={position}
            onContextMenu={event => event.preventDefault()}
            onKeyDown={event => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                event.preventDefault();
                const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
                const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
            }}>
            {sections.filter(section => section.length).map((section, index) => (
                <div key={index} className="pw-file-menu__section" role="group">
                    {section.map(item => (
                        <button key={item.id} type="button" role="menuitem" disabled={item.disabled} className={item.danger ? 'is-danger' : undefined}
                            onClick={() => { onClose(); onSelect(item.id); }}>
                            <item.icon size={15} aria-hidden />{tUi(item.label)}
                        </button>
                    ))}
                </div>
            ))}
        </div>,
        document.body,
    );
}

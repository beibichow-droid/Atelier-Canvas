import { Ellipsis, Pencil, Pin, PinOff, Trash2, Upload } from 'lucide-react';
import { forwardRef, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudioProject } from './studioProjectTreeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { StudioProjectPanelContext } from './StudioProjectPanelContext';


export type StudioCanvasMenuAction = 'pin' | 'rename' | 'move' | 'copy-path' | 'reveal' | 'close' | 'delete' | 'move-to';
export type StudioCanvasMenuHandle = { openAt: (x: number, y: number) => void };

function clampMenu(x: number, y: number, width: number, height: number) {
    return {
        left: Math.max(8, Math.min(x, window.innerWidth - width)),
        top: Math.max(8, Math.min(y, window.innerHeight - height)),
    };
}

export const StudioCanvasMenu = forwardRef<StudioCanvasMenuHandle, {
    canvasId: string;
    name: string;
    pinned: boolean;
    assignedProjectId: string;
    projects: StudioProject[];
    canClose: boolean;
    disabled: boolean;
    showMove?: boolean;
    showPath?: boolean;
    label?: string;
    onAction: (action: StudioCanvasMenuAction, projectId?: string) => void;
}>(function StudioCanvasMenu({ canvasId, name, pinned, disabled, label = '画布操作', onAction }, ref) {
    useUiLanguage();
    const slot = useContext(StudioProjectPanelContext);
    const upload = slot?.upload;
    const cloud = slot?.cloud;
    const ossBusy = Boolean(upload?.busy || cloud?.ossBusy);
    const progress = cloud?.ossBusy && cloud.ossProgress.projectId === canvasId && cloud.ossProgress.kind === 'upload' ? cloud.ossProgress : null;
    const trigger = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const placeAbove = useRef(false);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

    useEffect(() => {
        if (!position) return;
        panel.current?.querySelector('button')?.focus();
        const outside = (event: PointerEvent) => {
            const target = event.target as Node;
            if (!panel.current?.contains(target) && !trigger.current?.contains(target)) {
                setPosition(null);
            }
        };
        const close = () => setPosition(null);
        window.addEventListener('pointerdown', outside);
        window.addEventListener('resize', close);
        return () => {
            window.removeEventListener('pointerdown', outside);
            window.removeEventListener('resize', close);
        };
    }, [position]);

    const openAt = (x: number, y: number) => {
        placeAbove.current = false;
        setPosition(clampMenu(x, y, 228, 220));
    };

    const openFromTrigger = () => {
        const rect = trigger.current!.getBoundingClientRect();
        placeAbove.current = true;
        setPosition({ left: Math.max(8, rect.right - 228), top: Math.max(8, rect.top - 8) });
    };

    useLayoutEffect(() => {
        if (!position || !panel.current || !trigger.current) return;
        const rect = trigger.current.getBoundingClientRect();
        const width = panel.current.offsetWidth || 228;
        const height = panel.current.offsetHeight;
        const { left, top } = placeAbove.current
            ? { left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)), top: Math.max(8, rect.top - height - 6) }
            : clampMenu(position.left, position.top, width + 8, height + 8);
        if (Math.abs(position.left - left) < 1 && Math.abs(position.top - top) < 1) return;
        setPosition({ left, top });
    }, [position]);

    useImperativeHandle(ref, () => ({ openAt }), []);

    const act = (action: StudioCanvasMenuAction, projectId?: string) => {
        setPosition(null);
        trigger.current?.focus({ preventScroll: true });
        onAction(action, projectId);
    };

    return <>
        <button
            ref={trigger}
            type="button"
            className="studio-tree-action"
            title={label}
            aria-label={`${label} ${name}`}
            aria-haspopup="menu"
            aria-expanded={!!position}
            data-canvas-menu-open={position ? '' : undefined}
            disabled={disabled}
            onClick={(event) => {
                event.stopPropagation();
                if (position) { setPosition(null); return; }
                openFromTrigger();
            }}
            onContextMenu={event => {
                event.preventDefault();
                event.stopPropagation();
                openAt(event.clientX, event.clientY);
            }}
        ><Ellipsis size={16} /></button>
        {position && createPortal(<div
            ref={panel}
            role="menu"
            aria-label={label}
            className="studio-project-menu studio-folder-menu studio-canvas-menu"
            style={position}
            onClick={event => event.stopPropagation()}
            onKeyDown={event => {
                if (event.key === 'Escape' || event.key === 'Tab') {
                    setPosition(null);
                    if (event.key === 'Escape') { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }
                } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                    event.preventDefault();
                    const items = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)'));
                    const index = items.indexOf(document.activeElement as HTMLButtonElement);
                    items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
                }
            }}
        >
            <button type="button" role="menuitem" onClick={() => act('rename')}><Pencil size={16} />{tUi("重命名")}</button>
            <button type="button" role="menuitem" disabled={disabled || !upload?.available || ossBusy}
                title={!upload ? tUi("正在准备上传功能") : !upload.available ? tUi("请先在全局设置中配置 OSS") : tUi("上传此项目到 OSS")}
                onClick={(event) => {
                    event.stopPropagation();
                    if (disabled || !upload?.available || ossBusy) return;
                    setPosition(null);
                    trigger.current?.focus({ preventScroll: true });
                    void upload.upload(canvasId);
                }}><Upload size={16} />{progress ? tUi("上传中 {0}%", Math.round(progress.percent)) : tUi("上传到 OSS")}</button>
            <div role="separator" />
            <button type="button" role="menuitem" onClick={() => act('pin')}>{pinned ? <PinOff size={16} /> : <Pin size={16} />}{pinned ? tUi("取消置顶") : tUi("置顶")}</button>
            <button type="button" role="menuitem" className="is-danger" onClick={() => act('delete')}><Trash2 size={16} />{tUi("删除")}</button>
        </div>, document.body)}
    </>;
});
StudioCanvasMenu.displayName = 'StudioCanvasMenu';

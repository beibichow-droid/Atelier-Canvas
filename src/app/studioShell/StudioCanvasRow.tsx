import { FolderOpen, Pin, PinOff } from 'lucide-react';
import { StudioBusyDots } from './StudioBusyDots';
import { memo, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { privateProjectName } from '../../utils/projectPrivacy';
import type { ProjectMeta } from '../../utils/projectStore';
import { StudioFileThumbnail } from './StudioFileThumbnail';
import { StudioCanvasMenu, type StudioCanvasMenuAction, type StudioCanvasMenuHandle } from './StudioCanvasMenu';
import { loadStudioProjectCover } from './studioProjectCover';
import { formatStudioProjectTime, openStudioProject } from './studioShellStore';
import type { StudioProject } from './studioProjectTreeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type StudioCanvasRowPress = (id: string, kind: 'canvas' | 'pinned', event: ReactPointerEvent<HTMLElement>) => void;

// memo：项目树任意状态变化时，未改动的行不再重渲染；回调需由父组件保持稳定引用
export const StudioCanvasRow = memo(function StudioCanvasRow({
    canvas,
    privacy,
    cover,
    pinned,
    assignedProjectId,
    projects,
    active,
    disabled,
    inPinnedSection = false,
    busy = false,
    onAction,
    dragGroup,
    pressKind = 'canvas',
    onPress,
}: {
    canvas: ProjectMeta;
    privacy: boolean;
    cover?: { url: string | null; isVideo?: boolean } | null;
    pinned: boolean;
    assignedProjectId: string;
    projects: StudioProject[];
    active: boolean;
    disabled: boolean;
    inPinnedSection?: boolean;
    busy?: boolean;
    onAction: (canvas: ProjectMeta, action: StudioCanvasMenuAction, projectId?: string) => void;
    dragGroup?: string;
    pressKind?: 'canvas' | 'pinned';
    onPress?: StudioCanvasRowPress;
}) {
    useUiLanguage();
    const menuRef = useRef<StudioCanvasMenuHandle>(null);
    const detailId = useId();
    const [detail, setDetail] = useState<{ left: number; top: number } | null>(null);
    const name = privateProjectName(canvas.name, privacy, '未命名画布');
    const project = projects.find((item) => item.id === assignedProjectId);
    const projectName = project ? privateProjectName(project.name, privacy, '未命名项目') : '未归档画布';
    const showDetail = (element: HTMLElement) => {
        if (document.body.dataset.studioTreeDragging) return;
        const row = element.closest('.studio-tree-canvas')!;
        const rect = row.getBoundingClientRect();
        const sidebarRight = row.closest('.studio-sidebar')?.getBoundingClientRect().right ?? rect.right;
        const frameLeft = document.querySelector('.studio-main')?.getBoundingClientRect().left ?? sidebarRight;
        // 贴在侧栏与主区域之间的竖线外侧，避免卡片落回侧栏里。
        const edge = Math.max(sidebarRight, frameLeft);
        setDetail({
            left: Math.max(8, edge + 10),
            top: Math.max(8, Math.min(rect.top, window.innerHeight - 80)),
        });
    };
    useEffect(() => {
        if (!detail) return;
        const close = () => setDetail(null);
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
        window.addEventListener('scroll', close, true);
        window.addEventListener('resize', close);
        window.addEventListener('keydown', key);
        return () => {
            window.removeEventListener('scroll', close, true);
            window.removeEventListener('resize', close);
            window.removeEventListener('keydown', key);
        };
    }, [detail]);
    const openMenu = (event: { preventDefault(): void; clientX: number; clientY: number }) => {
        event.preventDefault();
        menuRef.current?.openAt(event.clientX, event.clientY);
    };
    return (
        <div
            className={`studio-tree-canvas${pinned ? ' is-pinned' : ''}${active ? ' is-active' : ''}${busy ? ' is-busy' : ''}`}
            data-tree-drag-id={dragGroup ? canvas.id : undefined}
            data-tree-drag-group={dragGroup}
            onPointerDown={onPress ? event => onPress(canvas.id, pressKind, event) : undefined}
            onContextMenu={openMenu}
            onPointerDownCapture={() => setDetail(null)}
            onClick={() => openStudioProject(canvas.id, canvas.name)}
        >
            <button
                type="button"
                className={`studio-project-item${active ? ' is-active' : ''}`}
                aria-describedby={detail ? detailId : undefined}
                onMouseEnter={(event) => showDetail(event.currentTarget)}
                onMouseLeave={() => setDetail(null)}
                onFocus={(event) => showDetail(event.currentTarget)}
                onBlur={() => setDetail(null)}
            >
                <StudioFileThumbnail
                    url={privacy ? null : cover?.url}
                    name={name}
                    showTitle={false}
                    isVideo={cover?.isVideo}
                    fallback={privacy ? '◇' : canvas.name.slice(0, 1) || '画'}
                    onForceRetry={privacy ? undefined : () => loadStudioProjectCover(canvas.id, canvas.updatedAt, { force: true })}
                />
                <span className="studio-project-name">{name}</span>
                {pinned && !inPinnedSection && <Pin size={11} className="studio-tree-pin-mark" aria-label={tUi("已置顶")} />}
                {busy ? <StudioBusyDots /> : <span className="studio-project-date">{formatStudioProjectTime(canvas.updatedAt)}</span>}
            </button>
            <button
                type="button"
                className={`studio-tree-pin${pinned ? ' is-on' : ''}`}
                title={pinned ? tUi("取消置顶") : tUi("置顶")}
                aria-label={pinned ? tUi("取消置顶 {0}", name) : tUi("置顶 {0}", name)}
                disabled={disabled}
                onClick={(event) => { event.stopPropagation(); onAction(canvas, 'pin'); }}
            >
                {pinned ? <PinOff size={13} /> : <Pin size={13} />}
            </button>
            <StudioCanvasMenu
                ref={menuRef}
                canvasId={canvas.id}
                name={name}
                pinned={pinned}
                assignedProjectId={assignedProjectId}
                projects={projects}
                canClose={active}
                disabled={disabled}
                onAction={(action, projectId) => onAction(canvas, action, projectId)}
            />
            {detail && createPortal(
                <div id={detailId} role="tooltip" className="studio-canvas-detail" style={detail}>
                    <div className="studio-canvas-detail-heading">
                        <strong>{name}</strong>
                        <span>{formatStudioProjectTime(canvas.updatedAt)}</span>
                    </div>
                    <div className="studio-canvas-detail-project">
                        <FolderOpen size={14} />
                        <span>{projectName}</span>
                        <span>{canvas.nodeCount ?? 0}{tUi(" 节点")}</span>
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
});

import { AppWindow, Globe } from 'lucide-react';
import type { MouseEventHandler, Ref } from 'react';
import { goWorkspaceBrowser, goWorkspaceCanvas, useWorkspaceSurface } from './workspaceSurfaceStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function WorkspaceSwitcher({
    isDark,
    switcherRef,
    onCanvasClick,
    onCanvasContextMenu,
    onBrowserClick,
    surface: surfaceOverride,
    canvasTitle,
}: {
    isDark: boolean;
    switcherRef?: Ref<HTMLDivElement>;
    onCanvasClick?: MouseEventHandler<HTMLButtonElement>;
    onCanvasContextMenu?: MouseEventHandler<HTMLButtonElement>;
    onBrowserClick?: MouseEventHandler<HTMLButtonElement>;
    surface?: 'canvas' | 'browser' | 'none';
    canvasTitle?: string;
}) {
    useUiLanguage();
    const liveSurface = useWorkspaceSurface();
    const surface = surfaceOverride ?? liveSurface;
    const canvasOn = surface === 'canvas';
    const browserOn = surface === 'browser';
    const shell = isDark ? 'bg-[#141416] border-white/[0.08]' : 'bg-white/90 border-black/8';
    const idle = isDark ? 'text-white/50 hover:text-white/80' : 'text-zinc-500 hover:text-zinc-800';
    const active = isDark ? 'bg-transparent text-white' : 'bg-transparent text-zinc-900';

    return (
        <div
            ref={switcherRef}
            className={`workspace-switcher flex items-center rounded-full border p-[2px] pointer-events-auto ${shell}`}
            role="tablist"
            aria-label={tUi("工作区")}
        >
            <button
                type="button"
                role="tab"
                aria-selected={canvasOn}
                title={canvasTitle ?? (canvasOn ? tUi("工具栏布局") : tUi("画布"))}
                onClick={(event) => {
                    event.currentTarget.blur();
                    (onCanvasClick ?? goWorkspaceCanvas)(event);
                }}
                onContextMenu={onCanvasContextMenu}
                className={`grid h-7 w-7 place-items-center rounded-[9px] border-0 cursor-pointer transition-colors ${canvasOn ? active : `bg-transparent ${idle}`}`}
            >
                <AppWindow size={14} strokeWidth={1.75} />
            </button>
            <button
                type="button"
                role="tab"
                aria-selected={browserOn}
                onClick={(event) => {
                    event.currentTarget.blur();
                    (onBrowserClick ?? goWorkspaceBrowser)(event);
                }}
                className={`flex h-7 items-center gap-1 rounded-[9px] border-0 bg-transparent pl-1.5 pr-2.5 cursor-pointer transition-colors ${browserOn ? '' : idle}`}
            >
                <Globe size={14} strokeWidth={1.75} className={browserOn ? (isDark ? 'text-white/50' : 'text-zinc-500') : undefined} />
                <span className={`text-[13px] leading-none ${browserOn ? (isDark ? 'text-white' : 'text-zinc-900') : ''}`}>{tUi("浏览器")}</span>
            </button>
        </div>
    );
}

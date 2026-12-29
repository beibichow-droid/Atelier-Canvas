import React, { memo, useEffect, useRef, useState } from 'react';
import { ChevronLeft, CircleHelp, Columns2, Eye, Sparkles } from 'lucide-react';
import type { DirectorSceneSettings, DirectorViewMode, WorkspaceChrome } from '../types';
import { ViewSettingsPopover } from './ViewSettingsPopover';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface DirectorWorkspaceHeaderProps {
    chrome: WorkspaceChrome;
    viewMode: DirectorViewMode;
    splitPreview: boolean;
    saveState: 'saving' | 'saved';
    settings: DirectorSceneSettings;
    onChromeChange: (chrome: WorkspaceChrome) => void;
    onViewModeChange: (viewMode: DirectorViewMode) => void;
    onToggleSplit: () => void;
    onSettingsChange: (patch: Partial<DirectorSceneSettings>) => void;
    onHelp: () => void;
    onClose: () => void;
    onSmartBuild?: () => void;
    planViewControls?: React.ReactNode;
}

const VIEW_MODES: Array<{ id: DirectorViewMode; label: string }> = [
    { id: 'director', label: '导演视角' },
    { id: 'camera', label: '机位视角' },
    { id: 'top', label: '俯视视角' },
];

const headerBtn = (active = false) =>
    `h-7 rounded-md px-2.5 text-[11px] transition ${active ? 'bg-white/[0.1] text-white' : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'}`;

export const DirectorWorkspaceHeader = memo<DirectorWorkspaceHeaderProps>(({
    chrome, viewMode, splitPreview, saveState, settings, onChromeChange, onViewModeChange, onToggleSplit, onSettingsChange, onHelp, onClose, onSmartBuild, planViewControls,
}) => {
    useUiLanguage();
    const [viewOpen, setViewOpen] = useState(false);
    const viewRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!viewOpen) return;
        const close = (event: PointerEvent) => {
            if (!viewRef.current?.contains(event.target as Node)) setViewOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                setViewOpen(false);
                viewRef.current?.querySelector('button')?.focus();
            }
        };
        document.addEventListener('pointerdown', close, true);
        window.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('pointerdown', close, true);
            window.removeEventListener('keydown', onKey, true);
        };
    }, [viewOpen]);

    return (
        <header className="relative z-50 flex h-12 shrink-0 items-center justify-between border-b border-white/[0.055] bg-[#191919] px-3">
            <div className="relative z-10 flex items-center gap-2">
                <button type="button" onClick={onClose} className={`${headerBtn()} flex items-center gap-1`} title={tUi("返回画布")}>
                    <ChevronLeft size={14} />{tUi("返回")}</button>
                <div className="ml-1 flex items-center rounded-lg bg-white/[0.04] p-0.5">
                    <button type="button" title={tUi("展开时间轴，改关键帧和图层")} onClick={() => onChromeChange('compose')} className={headerBtn(chrome === 'compose')}>{tUi("编辑")}</button>
                    <button type="button" title={tUi("收起时间轴，全屏看画面")} onClick={() => onChromeChange('preview')} className={headerBtn(chrome === 'preview')}>{tUi("预览")}</button>
                </div>
                <span className="ml-2 text-[10px] text-zinc-500">{saveState === 'saving' ? tUi("保存中") : tUi("已保存")}</span>
            </div>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="pointer-events-auto flex items-center rounded-lg bg-white/[0.04] p-0.5">
                    {VIEW_MODES.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => onViewModeChange(item.id)}
                            className={headerBtn(viewMode === item.id)}
                        >
                            {tUi(item.label)}
                        </button>
                    ))}
                </div>
            </div>
            <div className="relative z-10 flex items-center gap-1.5">
                {onSmartBuild && <button type="button" onClick={onSmartBuild} className={`${headerBtn()} flex items-center gap-1.5`}><Sparkles size={13} />{tUi("智能搭建")}</button>}
                <button type="button" onClick={onToggleSplit} className={`${headerBtn(splitPreview)} flex items-center gap-1.5`}>
                    <Columns2 size={13} />{tUi("分屏预览")}</button>
                <div ref={viewRef} className="relative">
                    <button type="button" aria-expanded={viewOpen} onClick={() => setViewOpen((value) => !value)} className={`${headerBtn(viewOpen)} flex items-center gap-1.5`}>
                        <Eye size={13} />{tUi("视图")}</button>
                    {viewOpen && (
                        <div className="absolute right-0 top-9 z-50">
                            <ViewSettingsPopover settings={settings} onChange={onSettingsChange}>{planViewControls}</ViewSettingsPopover>
                        </div>
                    )}
                </div>
                <button type="button" onClick={onHelp} className={`${headerBtn()} flex items-center gap-1.5`} title={tUi("帮助")}>
                    <CircleHelp size={13} />{tUi("帮助")}</button>
            </div>
        </header>
    );
});

DirectorWorkspaceHeader.displayName = 'DirectorWorkspaceHeader';

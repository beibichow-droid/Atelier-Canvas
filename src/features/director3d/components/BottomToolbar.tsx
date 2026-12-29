import React, { memo, useEffect, useRef, useState } from 'react';
import { Camera, Check, ChevronDown, Clapperboard, Gamepad2, Hand, MousePointer2, Play, Repeat2, Square } from 'lucide-react';
import type { CharacterAnimationPlaybackMode } from '../types';
import type { DirectorCharacterAnimation } from '../characterAnimationLibrary';
import type { DirectorTool } from '../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface BottomToolbarProps {
    activeTool: DirectorTool;
    onSetTool: (tool: DirectorTool) => void;
    onScreenshot: () => void;
    bottom?: number;
    hideChrome?: boolean;
    characterControlOn?: boolean;
    canControlCharacter?: boolean;
    onToggleCharacterControl?: () => void;
    animations?: DirectorCharacterAnimation[];
    activeAnimationId?: string | null;
    onSelectAnimation?: (animationId: string | null, mode?: CharacterAnimationPlaybackMode) => void;
}

const iconButton = (active = false, hideChrome = false) => `grid h-7 w-7 place-items-center rounded-md transition focus-visible:outline focus-visible:outline-1 focus-visible:outline-cyan-300/60 ${
    active
        ? hideChrome
            ? 'text-cyan-300'
            : 'bg-white/[0.09] text-white'
        : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
}`;

export const BottomToolbar = memo<BottomToolbarProps>(({
    activeTool, onSetTool, onScreenshot, bottom, hideChrome = false,
    characterControlOn = false, canControlCharacter = false, onToggleCharacterControl,
    animations = [], activeAnimationId = null, onSelectAnimation,
}) => {
    useUiLanguage();
    const [animationMenuOpen, setAnimationMenuOpen] = useState(false);
    const menuRootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!canControlCharacter) setAnimationMenuOpen(false);
    }, [canControlCharacter]);
    useEffect(() => {
        if (!animationMenuOpen) return;
        const close = (event: PointerEvent) => {
            if (!menuRootRef.current?.contains(event.target as Node)) setAnimationMenuOpen(false);
        };
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setAnimationMenuOpen(false); };
        document.addEventListener('pointerdown', close, true);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', close, true);
            document.removeEventListener('keydown', onKey);
        };
    }, [animationMenuOpen]);

    return (
    <div className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4" style={{ bottom: bottom ?? 56 }}>
        <div ref={menuRootRef} className="relative pointer-events-auto">
        {canControlCharacter && animationMenuOpen && (
            <div className="absolute bottom-12 left-1/2 w-64 -translate-x-1/2 overflow-hidden rounded-xl border border-white/[0.055] bg-[#191919] p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.58)]">
                <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
                    <span className="text-[11px] font-semibold text-zinc-100">{tUi("动画库")}</span>
                    <span className="text-[9px] text-zinc-600">{tUi("插入到当前时间帧")}</span>
                </div>
                <button
                    type="button"
                    onClick={() => onSelectAnimation?.(null)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors ${activeAnimationId == null ? 'bg-white/[0.09] text-white' : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'}`}
                >
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-black/25"><Square size={11} /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[10px] font-medium">{tUi("移除当前动画")}</span><span className="block text-[9px] text-zinc-600">{tUi("删除当前帧生效的动画片段")}</span></span>
                    {activeAnimationId == null && <Check size={12} className="text-cyan-300" />}
                </button>
                <div className="my-1 h-px bg-white/[0.06]" />
                {animations.length === 0 ? (
                    <div className="px-2 py-5 text-center text-[10px] text-zinc-600">{tUi("动画库为空")}</div>
                ) : (
                    <div className="custom-scrollbar max-h-[min(420px,52vh)] overflow-y-auto">
                        {animations.map((animation) => {
                    const active = animation.id === activeAnimationId;
                    return (
                        <div key={animation.id} className={`rounded-lg px-2 py-2 transition-colors ${active ? 'bg-cyan-400/[0.12]' : 'hover:bg-white/[0.05]'}`}>
                            <div className="flex items-center gap-2">
                            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${active ? 'bg-cyan-400/15 text-cyan-200' : 'bg-black/25 text-zinc-500'}`}><Clapperboard size={13} /></span>
                            <span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-medium">{animation.name}</span><span className="block truncate text-[9px] text-zinc-600">{animation.description}</span></span>
                            {active && <Check size={12} className="text-cyan-300" />}
                            </div>
                            <div className="mt-1.5 flex gap-1 pl-9">
                                <button type="button" onClick={() => onSelectAnimation?.(animation.id, 'loop')} className="flex h-6 flex-1 items-center justify-center gap-1 rounded-md bg-white/[0.06] text-[9px] text-zinc-300 hover:bg-cyan-400/15 hover:text-cyan-100"><Repeat2 size={10} />{tUi("循环")}</button>
                                <button type="button" onClick={() => onSelectAnimation?.(animation.id, 'once')} className="flex h-6 flex-1 items-center justify-center gap-1 rounded-md bg-white/[0.06] text-[9px] text-zinc-300 hover:bg-white/[0.12] hover:text-white"><Play size={10} />{tUi("单次")}</button>
                            </div>
                        </div>
                    );
                        })}
                    </div>
                )}
            </div>
        )}
        <nav className={`flex h-9 items-center gap-1 rounded-lg bg-[#1c1c1e]/95 px-1 shadow-sm backdrop-blur-md ${hideChrome ? 'border border-transparent' : 'border border-white/[0.07]'}`}>
            <button className={iconButton(activeTool !== 'pose' && !characterControlOn, hideChrome)} onClick={(event) => { onSetTool('select'); event.currentTarget.blur(); }} title={tUi("选择 (V)")}><MousePointer2 size={15} /></button>
            <button className={iconButton(activeTool === 'pose' && !characterControlOn, hideChrome)} onClick={(event) => { onSetTool('pose'); event.currentTarget.blur(); }} title={tUi("摆姿 (B)")}><Hand size={15} /></button>
            {onToggleCharacterControl && (
                <button
                    type="button"
                    className={iconButton(characterControlOn, hideChrome)}
                    disabled={!canControlCharacter && !characterControlOn}
                    onClick={(event) => {
                        onToggleCharacterControl();
                        event.currentTarget.blur();
                    }}
                    title={characterControlOn ? tUi("结束操控 (C) · WASD 走 · Shift 跑 · Ctrl 蹲 · 空格跳") : tUi("操控角色 (C) · WASD 走 · Shift 跑 · Ctrl 蹲 · 空格跳")}
                >
                    <Gamepad2 size={15} />
                </button>
            )}
            {canControlCharacter && onSelectAnimation && (
                <>
                <span className="mx-0.5 h-4 w-px bg-white/[0.08]" />
                <button
                    type="button"
                    onClick={() => setAnimationMenuOpen((open) => !open)}
                    className={`ml-0.5 flex h-7 items-center gap-1 rounded-full px-2.5 text-[10px] font-medium transition ${animationMenuOpen || activeAnimationId ? 'bg-cyan-400/[0.12] text-cyan-100 ring-1 ring-cyan-300/20' : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'}`}
                    title={tUi("动画库（独立于角色操控）")}
                >
                    {tUi("动画")}<ChevronDown size={10} className={`transition-transform ${animationMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                </>
            )}
            <span className="mx-0.5 h-4 w-px bg-white/[0.08]" />
            <button className={iconButton(false)} onClick={onScreenshot} title={tUi("截图")}><Camera size={15} /></button>
        </nav>
        </div>
    </div>
    );
});

BottomToolbar.displayName = 'BottomToolbar';

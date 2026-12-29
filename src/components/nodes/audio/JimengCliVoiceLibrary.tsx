import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Star } from 'lucide-react';
import type { JimengCliVoice } from '../../../services/jimengCliGeneration';
import { DROPDOWN_OPTION_SELECTED_ATTR, scrollDropdownMenuToSelected } from '../../../utils/dropdownScrollToSelected';
import { tUi } from '../../../i18n/uiLanguage';

const FAVORITES_KEY = 'jimeng-cli-voice-favorites';
const FILTERS = [
    { key: 'gender', label: '性别' },
    { key: 'age', label: '年龄' },
    { key: 'language', label: '语言' },
    { key: 'accent', label: '声音特点' },
] as const;
type FilterKey = (typeof FILTERS)[number]['key'];

function readFavorites(): Set<string> {
    try { return new Set(JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]') as string[]); }
    catch { return new Set(); }
}

/** 即梦 CLI 音色库：全部 / 收藏两个分页，按官方标签筛选，四列网格。CLI 不提供试听音频。 */
export const JimengCliVoiceLibrary: React.FC<{
    open: boolean;
    anchorRef: React.RefObject<HTMLElement | null>;
    isDark: boolean;
    model: string;
    voices: JimengCliVoice[] | null;
    error?: string;
    selected: string;
    allowNone: boolean;
    selectedId?: string;
    onSelect: (voiceName: string, voiceId: string) => void;
}> = ({ open, anchorRef, isDark, model, voices, error, selected, selectedId, allowNone, onSelect }) => {
    const panelRef = useRef<HTMLDivElement>(null);
    const [tab, setTab] = useState<'all' | 'favorites'>('all');
    const [filters, setFilters] = useState<Partial<Record<FilterKey, string>>>({});
    const [openFilter, setOpenFilter] = useState<FilterKey | null>(null);
    const [favorites, setFavorites] = useState(readFavorites);

    const syncPosition = useCallback(() => {
        const anchor = anchorRef.current;
        const panel = panelRef.current;
        if (!anchor || !panel) return;
        // 对齐所在输入卡片左缘（找不到时退回按钮），并限制在视口内。
        const card = anchor.closest('[data-gen-prompt-panel="true"]') || anchor;
        const rect = card.getBoundingClientRect();
        const pad = 8;
        const width = Math.min(Math.max(rect.width, 560), window.innerWidth - pad * 2);
        panel.style.width = `${width}px`;
        panel.style.left = `${Math.min(Math.max(rect.left, pad), window.innerWidth - width - pad)}px`;
        panel.style.bottom = `${window.innerHeight - anchor.getBoundingClientRect().top + 8}px`;
        panel.style.maxHeight = `${Math.min(Math.max(anchor.getBoundingClientRect().top - 16, 200), 420)}px`;
    }, [anchorRef]);

    useLayoutEffect(() => {
        if (!open) return;
        let raf = 0;
        const tick = () => { syncPosition(); raf = requestAnimationFrame(tick); };
        tick();
        return () => cancelAnimationFrame(raf);
    }, [open, syncPosition]);

    useLayoutEffect(() => {
        if (open && voices) scrollDropdownMenuToSelected(panelRef.current);
    }, [open, voices]);

    const options = useMemo(() => {
        const out = {} as Record<FilterKey, string[]>;
        for (const { key } of FILTERS) {
            out[key] = [...new Set((voices || []).map((v) => v.tags?.[key]).filter((v): v is string => Boolean(v)))];
        }
        return out;
    }, [voices]);

    const favoriteKey = (name: string) => `${model}:${name}`;
    const visible = useMemo(() => (voices || []).filter((voice) => {
        if (tab === 'favorites' && !favorites.has(`${model}:${voice.voiceName}`)) return false;
        return FILTERS.every(({ key }) => !filters[key] || voice.tags?.[key] === filters[key]);
    }), [voices, tab, favorites, filters, model]);

    const toggleFavorite = (name: string) => {
        const next = new Set(favorites);
        if (next.has(favoriteKey(name))) next.delete(favoriteKey(name)); else next.add(favoriteKey(name));
        setFavorites(next);
        try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next])); } catch { /* 收藏仅本机 */ }
    };

    if (!open || typeof document === 'undefined') return null;
    const muted = isDark ? 'text-white/50' : 'text-zinc-500';
    const cell = (active: boolean) => `group flex h-10 min-w-0 items-center gap-2 rounded-xl px-3 text-left text-[13px] font-medium transition-colors ${
        active ? (isDark ? 'bg-white/10 text-white' : 'bg-zinc-200 text-zinc-900')
            : (isDark ? 'text-zinc-200 hover:bg-white/5' : 'text-zinc-800 hover:bg-zinc-100')}`;

    return createPortal(
        <div
            ref={panelRef}
            data-gen-node-portal-dropdown="true"
            className={`node-dropdown-menu fixed z-[10050] flex flex-col overflow-hidden rounded-2xl border shadow-2xl ${
                isDark ? 'border-white/10 bg-[#1f1f1f]' : 'border-zinc-200 bg-white'}`}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            <div className="flex shrink-0 items-center gap-6 px-5 pt-4 text-[13px]">
                {(['all', 'favorites'] as const).map((id) => (
                    <button key={id} type="button" onClick={() => setTab(id)}
                        className={tab === id ? `font-semibold ${isDark ? 'text-white' : 'text-zinc-900'}` : muted}>
                        {tUi(id === 'all' ? '全部音色' : '收藏')}
                    </button>
                ))}
            </div>
            <div className="grid shrink-0 grid-cols-4 gap-1.5 px-4 pt-3">
                {FILTERS.map(({ key, label }) => (
                    <div key={key} className="relative">
                        <button type="button" disabled={!options[key].length}
                            onClick={() => setOpenFilter(openFilter === key ? null : key)}
                            className={`flex h-9 w-full items-center justify-between rounded-lg border px-3 text-[12px] disabled:opacity-40 ${
                                isDark ? 'border-white/10 bg-white/[0.03] text-white/70' : 'border-zinc-200 bg-zinc-50 text-zinc-600'}`}>
                            <span className="truncate">{filters[key] || tUi(label)}</span>
                            <ChevronDown size={12} className="shrink-0" />
                        </button>
                        {openFilter === key ? (
                            <div className={`custom-scrollbar absolute left-0 right-0 top-10 z-10 max-h-56 overflow-y-auto rounded-lg border p-1 shadow-xl ${
                                isDark ? 'border-white/10 bg-[#262626]' : 'border-zinc-200 bg-white'}`}>
                                {[undefined, ...options[key]].map((value) => (
                                    <button key={value || 'all'} type="button"
                                        onClick={() => { setFilters({ ...filters, [key]: value }); setOpenFilter(null); }}
                                        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[12px] ${
                                            isDark ? 'text-zinc-200 hover:bg-white/5' : 'text-zinc-800 hover:bg-zinc-100'}`}>
                                        <span className="truncate">{value || tUi('全部')}</span>
                                        {filters[key] === value ? <Check size={12} className="text-green-500" /> : null}
                                    </button>
                                ))}
                            </div>
                        ) : null}
                    </div>
                ))}
            </div>
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3">
                {!voices ? (
                    <div className={`flex items-center gap-2 px-1 py-6 text-[12px] ${muted}`}><Loader2 size={14} className="animate-spin" />{tUi('正在读取即梦音色…')}</div>
                ) : error ? (
                    <div className="px-1 py-6 text-[12px] text-red-400">{error}</div>
                ) : (
                    <div className="grid grid-cols-4 gap-1.5">
                        {allowNone && tab === 'all' ? (
                            <button type="button" onClick={() => onSelect('', '')} className={cell(!selected)}
                                {...(!selected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}>
                                <span className="truncate">{tUi('不指定音色')}</span>
                                {!selected ? <Check size={13} className="ml-auto shrink-0 text-green-500" /> : null}
                            </button>
                        ) : null}
                        {visible.map((voice) => {
                            const active = selectedId ? voice.voiceId === selectedId : voice.voiceName === selected;
                            const favorite = favorites.has(favoriteKey(voice.voiceName));
                            return (
                                <div key={voice.voiceId || voice.voiceName} role="button" tabIndex={0}
                                    title={[voice.tags?.gender, voice.tags?.age, voice.tags?.language, voice.tags?.accent].filter(Boolean).join(' · ')}
                                    onClick={() => onSelect(voice.voiceName, voice.voiceId)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') onSelect(voice.voiceName, voice.voiceId); }}
                                    className={`${cell(active)} cursor-pointer`}
                                    {...(active ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}>
                                    <span className="truncate">{voice.voiceName}</span>
                                    <button type="button" title={tUi(favorite ? '取消收藏' : '收藏')}
                                        onClick={(e) => { e.stopPropagation(); toggleFavorite(voice.voiceName); }}
                                        className={`shrink-0 transition-opacity ${favorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-70'}`}>
                                        <Star size={13} className={favorite ? 'fill-amber-400 text-amber-400' : ''} />
                                    </button>
                                    {active ? <Check size={13} className="ml-auto shrink-0 text-green-500" /> : null}
                                </div>
                            );
                        })}
                        {visible.length === 0 ? (
                            <div className={`col-span-4 px-1 py-6 text-center text-[12px] ${muted}`}>
                                {tUi(tab === 'favorites' ? '还没有收藏的音色，鼠标移到音色上点星标收藏' : '没有符合筛选条件的音色')}
                            </div>
                        ) : null}
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
};

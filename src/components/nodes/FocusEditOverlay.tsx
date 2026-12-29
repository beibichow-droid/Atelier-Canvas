import React, { useState } from 'react';
import { ChevronDown, Loader2, X } from 'lucide-react';
import type { FocusEditAnalysis, FocusEditLevel } from '../../types/focusEdit';
import { FOCUS_EDIT_LEVEL_LABELS, getActiveLevelData } from '../../types/focusEdit';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type FocusEditOverlayProps = {
    analyses: FocusEditAnalysis[];
    isAnalyzing: boolean;
    isActiveSource: boolean;
    isDark: boolean;
    onLevelChange: (markId: string, level: FocusEditLevel) => void;
    onDismissAnalysis?: (markId: string) => void;
};

export function FocusEditOverlay({
    analyses,
    isAnalyzing,
    isActiveSource,
    isDark,
    onLevelChange,
    onDismissAnalysis,
}: FocusEditOverlayProps) {
    useUiLanguage();
    const [openMarkId, setOpenMarkId] = useState<string | null>(null);

    if (!isActiveSource && !isAnalyzing && analyses.length === 0) return null;

    const showPickLayer = isActiveSource && !isAnalyzing;

    const dropdownPanelClass = isDark
        ? 'border-zinc-700/90 bg-[#1f1f1f] text-zinc-100 shadow-2xl ring-1 ring-black/40'
        : 'border-zinc-200 bg-white text-zinc-900 shadow-xl';

    return (
        <div
            className={`absolute inset-0 z-[120] rounded-[inherit] ${analyses.length > 0 || openMarkId || showPickLayer ? 'overflow-visible' : 'overflow-hidden'}`}
            data-focus-edit-overlay=""
        >
            {showPickLayer && (
                <div
                    className="pointer-events-none absolute inset-0 z-[125] cursor-crosshair"
                    data-focus-edit-pick-layer=""
                >
                    <div className="pointer-events-none absolute inset-0 bg-cyan-400/5" />
                </div>
            )}

            {isAnalyzing && (
                <>
                    <div className="pointer-events-none absolute right-2 top-2 z-[130] flex items-center gap-1.5 rounded-full border border-white/10 bg-black/70 px-2.5 py-1 text-[10px] font-medium text-white shadow-lg backdrop-blur-sm">
                        <Loader2 size={12} className="animate-spin opacity-90" />
                        {tUi("细节分析中…")}</div>
                    <div className="pointer-events-none absolute inset-0 z-[128] bg-black/20" />
                </>
            )}

            {!isAnalyzing &&
                analyses.map((analysis) => {
                    const activeData = getActiveLevelData(analysis);
                    const [x1, y1, x2, y2] = activeData.box_2d;
                    const openDropdown = openMarkId === analysis._markId;

                    return (
                        <React.Fragment key={analysis._markId}>
                            <div
                                className="pointer-events-none absolute z-[129] rounded-sm border-2 border-red-400/90 bg-red-400/10"
                                style={{
                                    left: `${x1 * 100}%`,
                                    top: `${y1 * 100}%`,
                                    width: `${(x2 - x1) * 100}%`,
                                    height: `${(y2 - y1) * 100}%`,
                                }}
                            />
                            <div
                                className="pointer-events-none absolute z-[130]"
                                style={{
                                    left: `${((x1 + x2) / 2) * 100}%`,
                                    top: `${Math.max(1, y1 * 100 - 1)}%`,
                                    transform: 'translate(-50%, -100%)',
                                }}
                            >
                                <div className="pointer-events-auto relative flex items-center gap-1">
                                    <button
                                        type="button"
                                        className={`flex max-w-[180px] items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-medium shadow-lg ${
                                            isDark
                                                ? 'border-zinc-600 bg-[#1f1f1f] text-white hover:bg-zinc-800'
                                                : 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50'
                                        } ring-1 ring-cyan-400/50`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setOpenMarkId((prev) => (prev === analysis._markId ? null : analysis._markId));
                                        }}
                                    >
                                        <span className="truncate">{activeData.label_name}</span>
                                        <ChevronDown
                                            size={10}
                                            className={`shrink-0 opacity-70 ${openDropdown ? 'rotate-180' : ''}`}
                                        />
                                    </button>
                                    {onDismissAnalysis ? (
                                        <button
                                            type="button"
                                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white/90 shadow hover:bg-black/80"
                                            title={tUi("移除此分析")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setOpenMarkId(null);
                                                onDismissAnalysis(analysis._markId);
                                            }}
                                        >
                                            <X size={10} />
                                        </button>
                                    ) : null}

                                    {openDropdown && (
                                        <div
                                            className={`absolute left-0 top-full z-[140] mt-1 min-w-[148px] overflow-hidden rounded-lg border py-0.5 ${dropdownPanelClass}`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            {(['detail', 'part', 'overall'] as FocusEditLevel[]).map((level) => {
                                                const item = analysis.levels[level];
                                                const active = analysis.activeLevel === level;
                                                return (
                                                    <button
                                                        key={level}
                                                        type="button"
                                                        className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[10px] ${
                                                            active
                                                                ? isDark
                                                                    ? 'bg-zinc-800 text-cyan-200'
                                                                    : 'bg-cyan-50 text-cyan-800'
                                                                : isDark
                                                                  ? 'bg-[#1f1f1f] text-zinc-200 hover:bg-zinc-800'
                                                                  : 'bg-white text-zinc-800 hover:bg-zinc-50'
                                                        }`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setOpenMarkId(null);
                                                            onLevelChange(analysis._markId, level);
                                                        }}
                                                    >
                                                        {active ? (
                                                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                                                        ) : (
                                                            <span className="w-1.5 shrink-0" />
                                                        )}
                                                        <span className="flex min-w-0 flex-col">
                                                            <span className="truncate font-medium">{item.label_name}</span>
                                                            <span
                                                                className={`truncate text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                                                            >
                                                                {tUi(FOCUS_EDIT_LEVEL_LABELS[level])}
                                                            </span>
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </React.Fragment>
                    );
                })}
        </div>
    );
}

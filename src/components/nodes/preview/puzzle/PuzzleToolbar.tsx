import React, { useMemo, useState } from 'react';
import { Settings } from 'lucide-react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../../UI/NodeParamDropdown';
import {
    PUZZLE_ASPECT_OPTIONS,
    PUZZLE_GRID_MAX,
    PUZZLE_LAYOUT_TABS,
    filterPuzzleTemplates,
    resolvePuzzleRows,
    type PreviewPuzzleSettings,
    type PuzzleLayoutMode,
} from '../../../../utils/previewPuzzleLogic';
import { PuzzleStylePanel } from './PuzzleStylePanel';
import { tUi, useUiLanguage } from '../../../../i18n/uiLanguage';


function Stepper({
    isDark,
    label,
    value,
    min,
    max,
    onChange,
}: {
    isDark: boolean;
    label: string;
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
}) {
    useUiLanguage();
    const btn = `h-6 w-6 rounded text-xs ${
        isDark ? 'text-zinc-400 hover:text-white hover:bg-white/5' : 'text-zinc-500 hover:text-zinc-900 hover:bg-black/5'
    }`;
    return (
        <span className="inline-flex items-center gap-1">
            <span className="opacity-70">{label}</span>
            <button type="button" className={btn} onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}>
                -
            </button>
            <span className="w-4 text-center tabular-nums">{value}</span>
            <button type="button" className={btn} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}>
                +
            </button>
        </span>
    );
}

export function PuzzleToolbar({
    scopeId,
    isDark,
    puzzle,
    imageCount,
    onChange,
    compact = false,
    menuZIndex,
    menuPlacement = 'below',
    showMerge = false,
    merging = false,
    onMerge,
}: {
    scopeId: string;
    isDark: boolean;
    puzzle: PreviewPuzzleSettings;
    imageCount: number;
    onChange: (next: PreviewPuzzleSettings) => void;
    compact?: boolean;
    menuZIndex?: number;
    menuPlacement?: 'below' | 'above' | 'auto';
    showMerge?: boolean;
    merging?: boolean;
    onMerge?: () => void;
}) {
    useUiLanguage();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const [styleOpen, setStyleOpen] = useState(false);
    const templates = useMemo(() => filterPuzzleTemplates(imageCount), [imageCount]);
    const gridCols = puzzle.gridCols;
    const gridRows = resolvePuzzleRows(imageCount, puzzle.gridCols, puzzle.gridRows);
    const isConcat = puzzle.layoutMode === 'horizontal' || puzzle.layoutMode === 'vertical';
    const tabClass = (active: boolean) =>
        `flex-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap text-center ${
            active
                ? isDark
                    ? 'bg-white text-zinc-900'
                    : 'bg-zinc-900 text-white'
                : isDark
                    ? 'text-zinc-400 hover:text-zinc-200'
                    : 'text-zinc-500 hover:text-zinc-800'
        }`;

    const patch = (partial: Partial<PreviewPuzzleSettings>) => onChange({ ...puzzle, ...partial });
    const labelCls = `shrink-0 text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`;

    return (
        <div className={`flex flex-col nodrag nopan nowheel ${compact ? 'gap-1.5' : 'gap-3'}`}>
            <div className="flex items-center gap-1">
                <div
                    className={`inline-flex min-w-0 flex-1 items-center rounded-lg p-0.5 ${
                        isDark ? 'bg-black/30' : 'bg-zinc-100'
                    }`}
                >
                    {PUZZLE_LAYOUT_TABS.map((tab) => (
                        <button
                            key={tab.mode}
                            type="button"
                            className={tabClass(puzzle.layoutMode === tab.mode)}
                            onClick={() => {
                                const next: PuzzleLayoutMode = tab.mode;
                                patch({
                                    layoutMode: next,
                                    selectedTemplateId:
                                        next === 'template' && !templates.some((t) => t.id === puzzle.selectedTemplateId)
                                            ? templates[0]?.id || ''
                                            : puzzle.selectedTemplateId,
                                });
                            }}
                        >
                            {tUi(tab.label)}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    title={tUi("样式设置")}
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                        styleOpen
                            ? isDark
                                ? 'text-white'
                                : 'text-zinc-900'
                            : isDark
                                ? 'text-zinc-500 hover:text-zinc-200'
                                : 'text-zinc-400 hover:text-zinc-700'
                    }`}
                    onClick={() => setStyleOpen((open) => !open)}
                >
                    <Settings size={12} />
                </button>
            </div>

            {!isConcat && (
                <div className="flex items-center gap-3 min-w-0 px-1">
                    <label className="flex shrink-0 items-center gap-1.5">
                        <span className={labelCls}>{tUi("比例")}</span>
                        <NodeParamDropdown
                            scopeId={scopeId}
                            dropdownType="puzzle-aspect"
                            value={puzzle.gridAspectRatio}
                            options={PUZZLE_ASPECT_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(value) => patch({ gridAspectRatio: value })}
                            menuPlacement={menuPlacement}
                            menuZIndex={menuZIndex}
                            minMenuWidth={88}
                            buttonVariant="bare"
                        />
                    </label>
                    {puzzle.layoutMode === 'grid' && (
                        <div className="flex min-w-0 flex-1 items-center gap-3 text-[11px]">
                            <Stepper
                                isDark={isDark}
                                label={tUi("列")}
                                value={gridCols}
                                min={1}
                                max={PUZZLE_GRID_MAX}
                                onChange={(value) =>
                                    patch({ gridCols: value, gridColRatios: null, gridRowRatios: null, gridRows: null })
                                }
                            />
                            <Stepper
                                isDark={isDark}
                                label={tUi("行")}
                                value={gridRows}
                                min={Math.max(1, Math.ceil(imageCount / gridCols) || 1)}
                                max={Math.max(PUZZLE_GRID_MAX, Math.ceil(imageCount / gridCols) || 1)}
                                onChange={(value) => patch({ gridRows: value, gridRowRatios: null })}
                            />
                            <span className="opacity-70 whitespace-nowrap">
                                {gridCols}×{gridRows} = {gridCols * gridRows}{tUi(" 格")}</span>
                            {(puzzle.gridColRatios || puzzle.gridRowRatios) && (
                                <button
                                    type="button"
                                    className={`text-[11px] underline-offset-2 hover:underline ${
                                        isDark ? 'text-zinc-400' : 'text-zinc-500'
                                    }`}
                                    onClick={() => patch({ gridColRatios: null, gridRowRatios: null })}
                                >
                                    {tUi("重置等分")}</button>
                            )}
                        </div>
                    )}
                    {puzzle.layoutMode === 'template' && (
                        <label className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className={labelCls}>{tUi("模板")}</span>
                            <div className="min-w-0 flex-1">
                                <NodeParamDropdown
                                    scopeId={scopeId}
                                    dropdownType="puzzle-template"
                                    value={
                                        templates.some((t) => t.id === puzzle.selectedTemplateId)
                                            ? puzzle.selectedTemplateId
                                            : ''
                                    }
                                    options={
                                        templates.length === 0
                                            ? [{ value: '', label: '连接更多图片' }]
                                            : templates.map((tpl) => ({ value: tpl.id, label: tpl.name }))
                                    }
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={(value) => {
                                        if (value) patch({ layoutMode: 'template', selectedTemplateId: value });
                                    }}
                                    disabled={templates.length === 0}
                                    menuPlacement={menuPlacement}
                                    menuZIndex={menuZIndex}
                                    minMenuWidth={120}
                                    buttonVariant="bare"
                                />
                            </div>
                        </label>
                    )}
                </div>
            )}

            {styleOpen && <PuzzleStylePanel isDark={isDark} puzzle={puzzle} onChange={onChange} />}

            {showMerge && (
                <button
                    type="button"
                    disabled={imageCount < 2 || merging}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                        isDark
                            ? 'bg-white/10 text-zinc-100 hover:bg-white/15 disabled:text-zinc-500'
                            : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200 disabled:text-zinc-400'
                    } disabled:cursor-not-allowed disabled:opacity-40`}
                    onClick={onMerge}
                >
                    {merging ? tUi("合成中…") : tUi("合成发送到画布")}
                </button>
            )}
        </div>
    );
}

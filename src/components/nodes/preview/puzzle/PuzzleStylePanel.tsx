import React from 'react';
import { CanvasBackgroundColorPicker } from '../../../UI/CanvasBackgroundColorPicker';
import { PUZZLE_GAP_MAX, type PreviewPuzzleSettings } from '../../../../utils/previewPuzzleLogic';
import { tUi, useUiLanguage } from '../../../../i18n/uiLanguage';


function PuzzleColorSwatch({
    isDark,
    title,
    value,
    fallback,
    onChange,
}: {
    isDark: boolean;
    title: string;
    value: string;
    fallback: string;
    onChange: (hex: string) => void;
}) {
    useUiLanguage();
    return (
        <CanvasBackgroundColorPicker
            isDark={isDark}
            title={title}
            size="md"
            placement="above"
            canvasBackgroundColor={value}
            canvasBackgroundDefaultHex={fallback}
            onCanvasBackgroundColorChange={onChange}
        />
    );
}

export function PuzzleStylePanel({
    isDark,
    puzzle,
    onChange,
}: {
    isDark: boolean;
    puzzle: PreviewPuzzleSettings;
    onChange: (next: PreviewPuzzleSettings) => void;
}) {
    useUiLanguage();
    const patchStyle = (partial: Partial<PreviewPuzzleSettings['style']>) =>
        onChange({ ...puzzle, style: { ...puzzle.style, ...partial } });
    const patchWatermark = (partial: Partial<PreviewPuzzleSettings['watermark']>) =>
        onChange({ ...puzzle, watermark: { ...puzzle.watermark, ...partial } });
    const field = `flex items-center gap-2 text-[11px] min-w-0 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`;

    return (
        <div className="flex flex-col gap-2 px-1 py-1">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                <label className={field}>
                    {tUi("间距")}<input
                        type="range"
                        min={0}
                        max={PUZZLE_GAP_MAX}
                        value={puzzle.style.gap}
                        onChange={(e) => patchStyle({ gap: Number(e.target.value) })}
                        className="min-w-0 flex-1"
                    />
                    <span className="w-5 tabular-nums">{puzzle.style.gap}</span>
                </label>
                <label className={field}>
                    {tUi("圆角")}<input
                        type="range"
                        min={0}
                        max={24}
                        value={puzzle.style.borderRadius}
                        onChange={(e) => patchStyle({ borderRadius: Number(e.target.value) })}
                        className="min-w-0 flex-1"
                    />
                    <span className="w-5 tabular-nums">{puzzle.style.borderRadius}</span>
                </label>
                <label className={field}>
                    {tUi("背景")}<PuzzleColorSwatch
                        isDark={isDark}
                        title={tUi("背景色")}
                        value={puzzle.style.backgroundColor}
                        fallback="#000000"
                        onChange={(hex) => patchStyle({ backgroundColor: hex })}
                    />
                </label>
                <label className={field}>
                    {tUi("边框")}<input
                        type="range"
                        min={0}
                        max={4}
                        value={puzzle.style.borderWidth}
                        onChange={(e) => patchStyle({ borderWidth: Number(e.target.value) })}
                        className="min-w-0 flex-1"
                    />
                    <span className="w-5 tabular-nums">{puzzle.style.borderWidth}</span>
                    {puzzle.style.borderWidth > 0 && (
                        <>
                            <span className="opacity-70">{tUi("框色")}</span>
                            <PuzzleColorSwatch
                                isDark={isDark}
                                title={tUi("框色")}
                                value={puzzle.style.borderColor}
                                fallback="#ffffff"
                                onChange={(hex) => patchStyle({ borderColor: hex })}
                            />
                        </>
                    )}
                </label>
            </div>
            <label className={`${field} cursor-pointer`}>
                <input
                    type="checkbox"
                    checked={puzzle.style.shadowEnabled}
                    onChange={(e) => patchStyle({ shadowEnabled: e.target.checked })}
                />
                {tUi("阴影")}</label>
            <div className={`h-px ${isDark ? 'bg-zinc-700' : 'bg-zinc-200'}`} />
            <div className="flex items-center gap-2 flex-wrap text-[11px]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                        type="checkbox"
                        checked={puzzle.watermark.enabled}
                        onChange={(e) => patchWatermark({ enabled: e.target.checked })}
                    />
                    {tUi("水印")}</label>
                {puzzle.watermark.enabled && (
                    <>
                        <input
                            type="text"
                            value={puzzle.watermark.text}
                            placeholder={tUi("输入你的水印")}
                            onChange={(e) => patchWatermark({ text: e.target.value })}
                            className={`h-5 min-w-[72px] flex-1 bg-transparent px-0 text-center text-[10px] outline-none border-0 ${
                                isDark
                                    ? 'text-zinc-200 placeholder:text-zinc-500'
                                    : 'text-zinc-700 placeholder:text-zinc-400'
                            }`}
                        />
                        <PuzzleColorSwatch
                            isDark={isDark}
                            title={tUi("水印色")}
                            value={puzzle.watermark.color}
                            fallback="#ffffff"
                            onChange={(hex) => patchWatermark({ color: hex })}
                        />
                    </>
                )}
            </div>
            {puzzle.watermark.enabled && (
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                    <label className={field}>
                        {tUi("透明")}<input
                            type="range"
                            min={5}
                            max={50}
                            value={Math.round(puzzle.watermark.opacity * 100)}
                            onChange={(e) => patchWatermark({ opacity: Number(e.target.value) / 100 })}
                            className="min-w-0 flex-1"
                        />
                    </label>
                    <label className={field}>
                        {tUi("字号")}<input
                            type="range"
                            min={10}
                            max={48}
                            value={puzzle.watermark.fontSize}
                            onChange={(e) => patchWatermark({ fontSize: Number(e.target.value) })}
                            className="min-w-0 flex-1"
                        />
                    </label>
                </div>
            )}
        </div>
    );
}

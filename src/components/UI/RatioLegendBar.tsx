import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { DROPDOWN_OPTION_KEY_ATTR, DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 比例说明项：label 显示名，ratio 宽高比（用于绘制形状），Auto 用 null */
const RATIO_LEGEND_ITEMS: { label: string; ratio: [number, number] | null }[] = [
    { label: '自适应', ratio: null },   // Auto
    { label: '21:9', ratio: [21, 9] },
    { label: '16:9', ratio: [16, 9] },
    { label: '8:1', ratio: [8, 1] },
    { label: '4:1', ratio: [4, 1] },
    { label: '3:2', ratio: [3, 2] },
    { label: '4:3', ratio: [4, 3] },
    { label: '7:4', ratio: [7, 4] },
    { label: '5:4', ratio: [5, 4] },
    { label: '1:1', ratio: [1, 1] },
    { label: '4:5', ratio: [4, 5] },
    { label: '3:4', ratio: [3, 4] },
    { label: '4:7', ratio: [4, 7] },
    { label: '2:3', ratio: [2, 3] },
    { label: '1:4', ratio: [1, 4] },
    { label: '9:16', ratio: [9, 16] },
    { label: '1:8', ratio: [1, 8] },
];

type RatioLegendItem = { label: string; ratio: [number, number] | null; value?: string };

interface RatioLegendBarProps {
    isDark: boolean;
    /** 当前选中的比例（如 'Auto', '16:9'），用于高亮 */
    selectedRatio?: string;
    /** 只显示这些比例（若为空则显示全部） */
    filterRatios?: string[];
    /** 点击比例项时回调，传入比例值如 'Auto'/'16:9'；不传则仅展示不可点击 */
    onSelect?: (ratio: string) => void;
    /**
     * bar：横向长条（默认）
     * list：始终展开的竖向列表
     * dropdown：折叠触发器，点击展开竖向列表（裁剪局部重绘）
     */
    layout?: 'bar' | 'list' | 'dropdown';
}

function ratioKey(item: RatioLegendItem): string {
    if (item.value) return item.value;
    return item.ratio ? `${item.ratio[0]}:${item.ratio[1]}` : 'Auto';
}

function isFreeformRatio(item: RatioLegendItem): boolean {
    return !item.ratio && !!item.value && item.value !== '自定义' && item.value !== '原图比例';
}

export function RatioShapeIcon({
    item,
    isDark,
}: {
    item: RatioLegendItem;
    isDark: boolean;
}) {
    return (
        <div
            className="flex items-center justify-center shrink-0"
            style={{ width: 26, height: 20, minWidth: 26, minHeight: 20 }}
        >
            {item.ratio ? (
                <div
                    className="rounded-[2px] bg-transparent box-border"
                    style={{
                        '--ratio-shape-width': `${Math.min(16, 12 * item.ratio[0] / item.ratio[1])}px`,
                        '--ratio-shape-height': `${Math.min(12, 16 * item.ratio[1] / item.ratio[0])}px`,
                        aspectRatio: `${item.ratio[0]} / ${item.ratio[1]}`,
                        maxWidth: item.ratio[0] >= item.ratio[1] ? 20 : 14,
                        maxHeight: item.ratio[1] >= item.ratio[0] ? 16 : 12,
                        minWidth: 6,
                        minHeight: 6,
                        borderWidth: 1.75,
                        borderStyle: 'solid',
                        borderColor: isDark ? 'rgba(255,255,255,0.9)' : 'rgba(63,63,70,0.78)',
                    } as React.CSSProperties}
                />
            ) : isFreeformRatio(item) ? (
                <div
                    className="rounded-[2px] bg-transparent box-border"
                    style={{
                        width: 16,
                        height: 12,
                        borderWidth: 1.75,
                        borderStyle: 'solid',
                        borderColor: isDark ? 'rgba(255,255,255,0.9)' : 'rgba(63,63,70,0.78)',
                    }}
                />
            ) : ratioKey(item) === '自定义' ? (
                <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" className="opacity-90">
                    <rect x="1" y="1" width="12" height="10" rx="1" strokeDasharray="2.2 1.6" />
                    <path d="M7 3.5v5M4.5 6h5" />
                </svg>
            ) : (
                /* 自适应：四角取景框 + 中心矩形（对齐参考图） */
                <svg
                    width="16"
                    height="14"
                    viewBox="0 0 16 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.55"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="opacity-95"
                >
                    <path d="M1.5 4.2V2.4c0-.5.4-.9.9-.9H4.4" />
                    <path d="M11.6 1.5h2c.5 0 .9.4.9.9v1.8" />
                    <path d="M14.5 9.8v1.8c0 .5-.4.9-.9.9h-2" />
                    <path d="M4.4 12.5H2.4c-.5 0-.9-.4-.9-.9V9.8" />
                    <rect x="5" y="4" width="6" height="6" rx="0.8" />
                </svg>
            )}
        </div>
    );
}

/**
 * 比例选择条 - 横向长条 / 竖向列表 / 折叠下拉
 * 用于 AI 绘画节点和 AI 视频节点的比例选择器；裁剪局部重绘用 dropdown
 */
export const RatioLegendBar: React.FC<RatioLegendBarProps> = ({
    isDark,
    selectedRatio,
    filterRatios,
    onSelect,
    layout = 'bar',
}) => {
    useUiLanguage();
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    const allItemsMap = new Map<string, RatioLegendItem>();
    RATIO_LEGEND_ITEMS.forEach((item) => {
        allItemsMap.set(ratioKey(item), item);
    });

    const items: RatioLegendItem[] = filterRatios && filterRatios.length > 0
        ? filterRatios
            .map((r) => {
                const item = allItemsMap.get(r);
                if (item) return item;
                if (r === 'Auto') return { label: '自适应', ratio: null };
                if (r === '原图比例' || r === 'original') {
                    return { label: '原图比例', ratio: null, value: '原图比例' };
                }
                if (r === '自定义' || r === 'custom') return { label: '自定义', ratio: null, value: '自定义' };
                // 支持小数比例（如官方 Grok 的 19.5:9）；必须保留原字符串为 value，
                // 否则 parseInt('19.5')→19 会使 ratioKey 变成 19:9，选中后匹配失败回退自适应
                const parts = r.split(':');
                if (parts.length === 2) {
                    const w = Number(parts[0]);
                    const h = Number(parts[1]);
                    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
                        return { label: r, ratio: [w, h] as [number, number], value: r };
                    }
                }
                return { label: r, ratio: null, value: r };
            })
            .filter((item): item is RatioLegendItem => !!item)
        : RATIO_LEGEND_ITEMS;

    useEffect(() => {
        if (layout !== 'dropdown' || !dropdownOpen) return;
        const handlePointerDownOutside = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (!target || rootRef.current?.contains(target)) return;
            setDropdownOpen(false);
        };
        document.addEventListener('mousedown', handlePointerDownOutside, true);
        return () => document.removeEventListener('mousedown', handlePointerDownOutside, true);
    }, [layout, dropdownOpen]);

    const borderColor = isDark ? 'border-white/30' : 'border-zinc-300';
    const selectedBg = isDark ? 'bg-white/10' : 'bg-zinc-100';
    const selectedTextColor = isDark ? '' : 'text-zinc-900';
    const hoverBg = isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-100';
    const textColor = isDark ? 'text-zinc-300' : 'text-zinc-600';

    const isList = layout === 'list';
    const isDropdown = layout === 'dropdown';

    const selectedItem =
        items.find((item) => ratioKey(item) === selectedRatio) ||
        items[0] ||
        { label: selectedRatio || '比例', ratio: null };

    const rowClassName = (isSelected: boolean, asTrigger: boolean) =>
        isList || isDropdown
            ? `w-full flex flex-row items-center gap-2 px-1.5 py-1 rounded border transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-white/50 ${
                  isSelected && !asTrigger ? selectedBg : ''
              } ${borderColor} ${onSelect || asTrigger ? hoverBg : ''} ${
                  asTrigger ? (isDark ? 'bg-zinc-900/40' : 'bg-white') : ''
              }`
            : `flex flex-col items-center gap-0.5 px-1.5 py-1 rounded border transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-white/50 shrink-0 ${
                  isSelected ? selectedBg : ''
              } ${borderColor} ${onSelect ? hoverBg : ''}`;

    const renderOptionRow = (item: RatioLegendItem, opts?: { asTrigger?: boolean }) => {
        const r = ratioKey(item);
        const isSelected = selectedRatio === r;
        const asTrigger = opts?.asTrigger === true;
        const labelClass = `text-[9px] font-medium leading-none min-w-0 truncate ${
            isSelected && selectedTextColor && !asTrigger ? selectedTextColor : textColor
        } ${asTrigger || isList || isDropdown ? 'flex-1 text-left' : ''}`;
        const inner = (
            <>
                <RatioShapeIcon item={item} isDark={isDark} />
                <span className={labelClass}>{isFreeformRatio(item) ? item.label : tUi(item.label)}</span>
                {asTrigger ? (
                    <ChevronDown
                        size={12}
                        className={`shrink-0 opacity-70 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`}
                    />
                ) : null}
            </>
        );

        if (asTrigger) {
            return (
                <button
                    key={r}
                    type="button"
                    onClick={() => setDropdownOpen((open) => !open)}
                    className={rowClassName(isSelected, true)}
                    {...(isFreeformRatio(item) ? { 'data-freeform-ratio': 'true' } : {})}
                    title={`${item.label} ${item.ratio ? `(${r})` : ''}`}
                >
                    {inner}
                </button>
            );
        }

        if (onSelect) {
            return (
                <button
                    key={r}
                    type="button"
                    onClick={() => {
                        onSelect(r);
                        if (isDropdown) setDropdownOpen(false);
                    }}
                    {...(isSelected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                    {...{ [DROPDOWN_OPTION_KEY_ATTR]: r }}
                    className={rowClassName(isSelected, false)}
                    {...(isFreeformRatio(item) ? { 'data-freeform-ratio': 'true' } : {})}
                    title={`${item.label} ${item.ratio ? `(${r})` : ''}`}
                >
                    {inner}
                </button>
            );
        }

        return (
            <div
                key={r}
                {...(isSelected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                {...{ [DROPDOWN_OPTION_KEY_ATTR]: r }}
                {...(isFreeformRatio(item) ? { 'data-freeform-ratio': 'true' } : {})}
                className={rowClassName(isSelected, false)}
                title={`${item.label} ${item.ratio ? `(${r})` : ''}`}
            >
                {inner}
            </div>
        );
    };

    if (isDropdown) {
        return (
            <div ref={rootRef} className="relative w-full">
                {renderOptionRow(selectedItem, { asTrigger: true })}
                {dropdownOpen ? (
                    <div
                        className={`absolute left-0 right-0 top-full z-30 mt-1 flex flex-col gap-0.5 max-h-36 overflow-y-auto inpaint-crop-scroll rounded-lg border p-1 shadow-lg ${
                            isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        {items.map((item) => renderOptionRow(item))}
                    </div>
                ) : null}
            </div>
        );
    }

    return (
        <div
            className={
                isList
                    ? 'flex flex-col gap-0.5 max-h-36 overflow-y-auto inpaint-crop-scroll py-0.5'
                    : 'flex flex-nowrap items-center gap-1 p-2'
            }
        >
            {items.map((item) => renderOptionRow(item))}
        </div>
    );
};

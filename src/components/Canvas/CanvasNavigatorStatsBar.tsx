/**
 * 画布导航统计条 — 连线 / 节点 / 分组数量，点击节点数打开画廊。
 * default：右下角胶囊；minimal：左下坞，与素材库视口条同极简无底样式。
 */

import React from 'react';
import { ArrowRight, Box, LayoutGrid, Map } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CanvasNavigatorStatsBarProps {
    connectionCount: number;
    nodeCount: number;
    groupCount: number;
    isDark: boolean;
    nodeGalleryOpen?: boolean;
    groupGalleryOpen?: boolean;
    onNodeCountClick: () => void;
    onGroupCountClick: () => void;
    onBackToMinimap: () => void;
    /** minimal：无背景，与 CanvasViewportBar 同色同尺寸同间距 */
    variant?: 'default' | 'minimal';
}

const MINIMAL_SLOT =
    'flex items-center justify-center h-4 shrink-0 p-0 m-0 leading-none [line-height:0] border-0 bg-transparent cursor-pointer transition-colors duration-200';

export function CanvasNavigatorStatsBar({
    connectionCount,
    nodeCount,
    groupCount,
    isDark,
    nodeGalleryOpen = false,
    groupGalleryOpen = false,
    onNodeCountClick,
    onGroupCountClick,
    onBackToMinimap,
    variant = 'default',
}: CanvasNavigatorStatsBarProps) {
    useUiLanguage();
    if (variant === 'minimal') {
        const iconColor = isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800';
        const activeColor = isDark ? 'text-blue-400' : 'text-blue-600';
        const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-500';

        const renderMinimalStat = (
            icon: React.ReactNode,
            count: number,
            onClick?: () => void,
            ariaLabel?: string,
            active = false,
        ) => (
            <button
                type="button"
                className={`${MINIMAL_SLOT} gap-1 ${active ? activeColor : iconColor} ${onClick ? '' : 'cursor-default'}`}
                onClick={onClick}
                aria-label={ariaLabel}
                disabled={!onClick}
                data-toolbar-active={active ? 'true' : 'false'}
                aria-pressed={onClick ? active : undefined}
            >
                <span className="block shrink-0 flex items-center">{icon}</span>
                <span className={`text-xs leading-none tabular-nums whitespace-nowrap ${active ? '' : mutedText}`}>
                    {count}
                </span>
            </button>
        );

        return (
            <div
                className="grid grid-flow-col auto-cols-max items-center gap-x-2 h-4 leading-none"
                data-canvas-navigator-stats="true"
                data-canvas-navigator-stats-variant="minimal"
            >
                <button
                    type="button"
                    className={`${MINIMAL_SLOT} w-4 ${iconColor}`}
                    onClick={onBackToMinimap}
                    aria-label={tUi("返回鸟瞰图")}
                    data-tip={tUi("返回鸟瞰图")}
                    title={tUi("返回鸟瞰图")}
                >
                    <Map size={16} strokeWidth={1.75} className="block shrink-0" />
                </button>
                {renderMinimalStat(
                    <ArrowRight size={16} strokeWidth={1.75} className="block shrink-0" />,
                    connectionCount,
                    undefined,
                    '连线数量',
                )}
                {renderMinimalStat(
                    <LayoutGrid size={16} strokeWidth={1.75} className="block shrink-0" />,
                    nodeCount,
                    onNodeCountClick,
                    '节点数量',
                    nodeGalleryOpen,
                )}
                {renderMinimalStat(
                    <Box size={16} strokeWidth={1.75} className="block shrink-0" />,
                    groupCount,
                    onGroupCountClick,
                    '分组数量',
                    groupGalleryOpen,
                )}
            </div>
        );
    }

    const shellClass = isDark
        ? 'border-zinc-700/60 bg-zinc-900/92 text-zinc-100 shadow-[0_8px_32px_rgba(0,0,0,0.45)]'
        : 'border-zinc-200/90 bg-white/95 text-zinc-800 shadow-[0_8px_32px_rgba(0,0,0,0.12)]';
    const dividerClass = isDark ? 'bg-zinc-600/50' : 'bg-zinc-300/80';
    const statBtnClass = isDark
        ? 'hover:bg-zinc-800/80 active:bg-zinc-700/80'
        : 'hover:bg-zinc-100 active:bg-zinc-200/80';
    const mutedClass = isDark ? 'text-zinc-400' : 'text-zinc-500';

    const renderStat = (
        icon: React.ReactNode,
        count: number,
        onClick?: () => void,
        ariaLabel?: string,
        active = false,
    ) => (
        <button
            type="button"
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${statBtnClass} ${onClick ? 'cursor-pointer' : 'cursor-default'} ${
                active
                    ? isDark
                        ? 'bg-zinc-100/12 ring-1 ring-zinc-500/45'
                        : 'bg-zinc-900/8 ring-1 ring-zinc-400/50'
                    : ''
            }`}
            onClick={onClick}
            aria-label={ariaLabel}
            disabled={!onClick}
        >
            <span className={mutedClass}>{icon}</span>
            <span className="tabular-nums">{count}</span>
        </button>
    );

    return (
        <div
            className={`flex items-center gap-0.5 rounded-full border px-1 py-1 backdrop-blur-md ${shellClass}`}
            data-canvas-navigator-stats="true"
        >
            <button
                type="button"
                className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${statBtnClass}`}
                onClick={onBackToMinimap}
                aria-label={tUi("返回鸟瞰图")}
                title={tUi("返回鸟瞰图")}
            >
                <Map size={13} className={mutedClass} />
            </button>
            <span className={`mx-0.5 h-4 w-px ${dividerClass}`} />
            {renderStat(<ArrowRight size={13} />, connectionCount, undefined, '连线数量')}
            <span className={`mx-0.5 h-4 w-px ${dividerClass}`} />
            {renderStat(
                <LayoutGrid size={13} />,
                nodeCount,
                onNodeCountClick,
                '节点数量',
                nodeGalleryOpen,
            )}
            <span className={`mx-0.5 h-4 w-px ${dividerClass}`} />
            {renderStat(
                <Box size={13} />,
                groupCount,
                onGroupCountClick,
                '分组数量',
                groupGalleryOpen,
            )}
        </div>
    );
}

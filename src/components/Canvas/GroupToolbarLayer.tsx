/**
 * 分组工具栏：选中打组后显示
 * 运行 · 解组 | 布局 · 颜色 | 演示 · 下载
 */

import React, { memo, useMemo, useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Download, LayoutDashboard, LayoutGrid, Play, Presentation, Shapes, Ungroup } from 'lucide-react';
import type { NodeGroup, CanvasNode } from '../../types';
import { GROUP_COLORS } from '../../types';
import { getGroupFrameBounds } from '../../utils/groupHelpers';
import {
    canvasCapsuleToolbarClass,
    getFrameAboveToolbarWrapStyle,
    groupColorSwatchDisplay,
} from '../../utils/selectionFrameStyles';
import { toolbarTip } from '../../utils/toolbarTip';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import type { ArrangeMode } from '../../utils/canvasAlignment';
import { useRunningGroupIds } from '../../utils/runningGroupStore';
import './CanvasNodeSelectionFrame.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface GroupToolbarLayerProps {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    selectedGroupId: string | null;
    onGroupNameChange: (groupId: string, name: string) => void;
    onGroupColorChange: (groupId: string, color: string) => void;
    onGroupDelete: (groupId: string) => void;
    onGroupExecute: (groupId: string) => void;
    /** 组内节点整理：宫格 / 水平（与框选整理同源） */
    onArrangeGroup?: (groupId: string, mode: ArrangeMode) => void;
    /** 下载组内可导出媒体 */
    onDownloadGroup?: (groupId: string) => void;
    /** 演示组内媒体 */
    onDemoGroup?: (groupId: string) => void;
    isDark?: boolean;
    onTogglePreviewCollapsed?: (groupId: string) => void;
    isDownloading?: boolean;
}

const areGroupToolbarLayerPropsEqual = (prev: GroupToolbarLayerProps, next: GroupToolbarLayerProps) =>
    prev.groups === next.groups &&
    prev.nodes === next.nodes &&
    prev.selectedGroupId === next.selectedGroupId &&
    prev.isDark === next.isDark &&
    prev.isDownloading === next.isDownloading &&
    prev.onGroupNameChange === next.onGroupNameChange &&
    prev.onGroupColorChange === next.onGroupColorChange &&
    prev.onGroupDelete === next.onGroupDelete &&
    prev.onGroupExecute === next.onGroupExecute &&
    prev.onArrangeGroup === next.onArrangeGroup &&
    prev.onDownloadGroup === next.onDownloadGroup &&
    prev.onDemoGroup === next.onDemoGroup &&
    prev.onTogglePreviewCollapsed === next.onTogglePreviewCollapsed;

const GroupToolbarLayerComponent: React.FC<GroupToolbarLayerProps> = ({
    groups,
    nodes,
    selectedGroupId,
    onGroupColorChange,
    onGroupDelete,
    onGroupExecute,
    onArrangeGroup,
    onDownloadGroup,
    onDemoGroup,
    isDark = false,
    isDownloading = false,
}) => {
    useUiLanguage();
    const runningGroupIds = useRunningGroupIds();
    const [colorPickerGroupId, setColorPickerGroupId] = useState<string | null>(null);
    const [pickerAnchor, setPickerAnchor] = useState<{ x: number; y: number } | null>(null);
    const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
    const colorBtnRef = useRef<HTMLButtonElement | null>(null);
    const layoutBtnRef = useRef<HTMLButtonElement | null>(null);
    const toolbarWrapRef = useRef<HTMLDivElement | null>(null);
    const zoomCompRef = useRef<HTMLDivElement | null>(null);

    const groupsRenderData = useMemo(() => {
        return groups
            .filter((g) => !g.collapsed)
            .map((group) => ({
                ...group,
                bounds: getGroupFrameBounds(group, nodes),
            }));
    }, [groups, nodes]);

    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', !!selectedGroupId);

    const closeColorPicker = useCallback(() => {
        setColorPickerGroupId(null);
        setPickerAnchor(null);
    }, []);

    const handleToggleColorPicker = useCallback(
        (groupId: string, e: React.MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            setLayoutMenuOpen(false);
            if (colorPickerGroupId === groupId) {
                closeColorPicker();
                return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            setPickerAnchor({ x: rect.left + rect.width / 2, y: rect.top });
            setColorPickerGroupId(groupId);
        },
        [colorPickerGroupId, closeColorPicker],
    );

    const handleSelectColor = useCallback(
        (groupId: string, color: string, e: React.MouseEvent) => {
            e.stopPropagation();
            onGroupColorChange(groupId, color);
            closeColorPicker();
        },
        [onGroupColorChange, closeColorPicker],
    );

    useEffect(() => {
        setLayoutMenuOpen(false);
        closeColorPicker();
    }, [selectedGroupId, closeColorPicker]);

    useEffect(() => {
        if (!colorPickerGroupId && !layoutMenuOpen) return;
        const onDocMouseDown = (ev: MouseEvent) => {
            const t = ev.target as HTMLElement | null;
            if (t?.closest('[data-group-color-picker]')) return;
            if (t?.closest('[data-group-layout-menu]')) return;
            if (colorBtnRef.current?.contains(t ?? null)) return;
            if (layoutBtnRef.current?.contains(t ?? null)) return;
            closeColorPicker();
            setLayoutMenuOpen(false);
        };
        document.addEventListener('mousedown', onDocMouseDown, true);
        return () => document.removeEventListener('mousedown', onDocMouseDown, true);
    }, [colorPickerGroupId, layoutMenuOpen, closeColorPicker]);

    useEffect(() => {
        if (!toolbarWrapRef.current || !selectedGroupId) return;
        const selectedGroup = groupsRenderData.find((g) => g.id === selectedGroupId);
        if (!selectedGroup) return;

        const style = getFrameAboveToolbarWrapStyle(selectedGroup.bounds);
        toolbarWrapRef.current.style.left = `${style.left}px`;
        toolbarWrapRef.current.style.top = `${style.top}px`;
        toolbarWrapRef.current.style.transform = style.transform;
        toolbarWrapRef.current.style.transformOrigin = style.transformOrigin;
    }, [selectedGroupId, groupsRenderData]);

    const handleDelete = useCallback(
        (groupId: string, e: React.MouseEvent) => {
            e.stopPropagation();
            onGroupDelete(groupId);
        },
        [onGroupDelete],
    );

    const handleExecute = useCallback(
        (groupId: string, e: React.MouseEvent) => {
            e.stopPropagation();
            onGroupExecute(groupId);
        },
        [onGroupExecute],
    );

    const handleArrange = useCallback(
        (groupId: string, mode: ArrangeMode) => {
            onArrangeGroup?.(groupId, mode);
            setLayoutMenuOpen(false);
        },
        [onArrangeGroup],
    );

    const tooltipScope = `input-node-fast-tooltip ${isDark ? 'input-node-fast-tooltip--dark' : 'input-node-fast-tooltip--light'}`;
    const iconBtn = 'w-11 h-11 flex items-center justify-center transition-colors shrink-0';
    const labelBtn =
        'toolbar-label-btn h-11 px-3 flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap text-[12px]';
    const labelIdle = isDark ? 'text-zinc-200' : 'text-zinc-700';
    const iconIdle = isDark ? 'text-zinc-200 hover:bg-white/10' : 'text-zinc-700';
    const iconActive = isDark ? 'text-white bg-white/12' : 'text-white';
    const capsuleClass = `flex items-center overflow-hidden ${canvasCapsuleToolbarClass(isDark)}`;
    const dividerClass = `${isDark ? 'bg-white/10' : 'bg-black/10'} w-px h-6 shrink-0`;
    const layoutMenuItemClass = `flex items-center gap-2.5 w-full px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
        isDark ? 'text-zinc-200 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'
    }`;

    const colorPickerPortal =
        colorPickerGroupId &&
        pickerAnchor &&
        typeof document !== 'undefined'
            ? createPortal(
                  <div
                      data-group-color-picker
                      className={`fixed z-[100000] p-1.5 flex gap-1 pointer-events-auto ${canvasCapsuleToolbarClass(isDark)}`}
                      style={{
                          left: pickerAnchor.x,
                          top: pickerAnchor.y - 8,
                          transform: 'translate(-50%, -100%)',
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                  >
                      {GROUP_COLORS.map((color) => {
                          const activeGroup = groups.find((g) => g.id === colorPickerGroupId);
                          const activeColor = activeGroup?.color ?? '#ffffff';
                          return (
                              <button
                                  key={color}
                                  type="button"
                                  className="w-5 h-5 rounded-full border transition-all hover:scale-110"
                                  style={{
                                      backgroundColor: groupColorSwatchDisplay(color, isDark),
                                      borderColor:
                                          activeColor === color
                                              ? isDark
                                                  ? '#e4e4e7'
                                                  : '#18181b'
                                              : isDark
                                                ? '#3f3f46'
                                                : '#d4d4d8',
                                      borderWidth: activeColor === color ? '2px' : '1px',
                                  }}
                                  onClick={(e) => handleSelectColor(colorPickerGroupId, color, e)}
                              />
                          );
                      })}
                  </div>,
                  document.body,
              )
            : null;

    return (
        <>
            {colorPickerPortal}
            <div
                className="absolute pointer-events-none"
                style={{
                    zIndex: 100,
                    left: 0,
                    top: 0,
                    width: '100%',
                    height: '100%',
                }}
            >
                {groupsRenderData.map((group) => {
                    if (group.id !== selectedGroupId) return null;
                    const showColorPicker = group.id === colorPickerGroupId;
                    const isRunning = runningGroupIds.has(group.id);

                    return (
                        <div
                            key={`toolbar-${group.id}`}
                            data-group-toolbar-wrap={group.id}
                            ref={group.id === selectedGroupId ? toolbarWrapRef : null}
                            className="absolute pointer-events-auto"
                            style={getFrameAboveToolbarWrapStyle(group.bounds)}
                        >
                            <div
                                ref={zoomCompRef}
                                style={{ transition: 'none', willChange: 'transform' }}
                            >
                                <div
                                    data-group-toolbar
                                    className={`${capsuleClass} ${tooltipScope}`}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <button
                                        type="button"
                                        className={`${labelBtn} ${labelIdle} relative`}
                                        data-toolbar-active={isRunning ? 'true' : 'false'}
                                        aria-label={isRunning ? tUi("取消运行") : tUi("运行")}
                                        onClick={(e) => handleExecute(group.id, e)}
                                    >
                                        <span className="relative inline-flex w-4 h-4 shrink-0 items-center justify-center">
                                            {isRunning && <span className="group-run-ping" aria-hidden />}
                                            <Play size={16} className="relative shrink-0" fill="currentColor" />
                                        </span>
                                        <span>{isRunning ? tUi("取消") : tUi("运行")}</span>
                                    </button>

                                    <button
                                        type="button"
                                        className={`${labelBtn} ${labelIdle}`}
                                        data-toolbar-active="false"
                                        aria-label={tUi("解组")}
                                        onClick={(e) => handleDelete(group.id, e)}
                                    >
                                        <Ungroup size={16} className="shrink-0" />
                                        <span>{tUi("解组")}</span>
                                    </button>

                                    <div className={dividerClass} aria-hidden />

                                    {onArrangeGroup && (
                                        <div className="relative shrink-0 flex items-center" data-group-layout-menu>
                                            <button
                                                ref={layoutBtnRef}
                                                type="button"
                                                className={`${iconBtn} ${layoutMenuOpen ? iconActive : iconIdle}`}
                                                data-tip={toolbarTip('布局')}
                                                data-toolbar-active={layoutMenuOpen ? 'true' : 'false'}
                                                aria-label={tUi("布局")}
                                                aria-expanded={layoutMenuOpen}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    closeColorPicker();
                                                    setLayoutMenuOpen((open) => !open);
                                                }}
                                            >
                                                <LayoutDashboard size={18} />
                                            </button>
                                            {layoutMenuOpen && (
                                                <div
                                                    className={`absolute left-0 top-[calc(100%+8px)] z-[200] flex flex-col gap-0.5 p-1.5 rounded-xl border min-w-[132px] backdrop-blur-xl ${
                                                        isDark
                                                            ? 'bg-[rgba(28,28,32,0.82)] border-white/10 shadow-none'
                                                            : 'bg-[rgba(246,246,246,0.82)] border-black/[0.12] shadow-sm'
                                                    }`}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                >
                                                    <button
                                                        type="button"
                                                        className={layoutMenuItemClass}
                                                        onClick={() => handleArrange(group.id, 'grid')}
                                                    >
                                                        <LayoutGrid size={16} className="shrink-0 opacity-90" />
                                                        {tUi("宫格布局")}</button>
                                                    <button
                                                        type="button"
                                                        className={layoutMenuItemClass}
                                                        onClick={() => handleArrange(group.id, 'horizontal')}
                                                    >
                                                        <Shapes size={16} className="shrink-0 opacity-90" />
                                                        {tUi("水平布局")}</button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <button
                                        ref={showColorPicker ? colorBtnRef : undefined}
                                        type="button"
                                        className={`${iconBtn} ${showColorPicker ? iconActive : iconIdle}`}
                                        data-tip={toolbarTip('分组颜色')}
                                        data-toolbar-active={showColorPicker ? 'true' : 'false'}
                                        aria-label={tUi("分组颜色")}
                                        onClick={(e) => handleToggleColorPicker(group.id, e)}
                                    >
                                        <div
                                            className={`w-4 h-4 rounded-full ${isDark ? 'border border-zinc-500' : 'border border-zinc-400'}`}
                                            style={{
                                                backgroundColor: groupColorSwatchDisplay(group.color, isDark),
                                            }}
                                        />
                                    </button>

                                    {(onDemoGroup || onDownloadGroup) && (
                                        <>
                                            <div className={dividerClass} aria-hidden />
                                            {onDemoGroup && (
                                                <button
                                                    type="button"
                                                    className={`${iconBtn} ${iconIdle}`}
                                                    data-tip={toolbarTip('全屏演示组内图片/视频（方向键或滚轮翻页）')}
                                                    data-toolbar-active="false"
                                                    aria-label={tUi("演示")}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onDemoGroup(group.id);
                                                    }}
                                                >
                                                    <Presentation size={18} />
                                                </button>
                                            )}
                                            {onDownloadGroup && (
                                                <button
                                                    type="button"
                                                    className={`${iconBtn} ${iconIdle} ${isDownloading ? 'opacity-50 cursor-not-allowed' : ''}`}
                                                    data-tip={toolbarTip('下载组内图片/视频/音频')}
                                                    data-toolbar-active="false"
                                                    aria-label={tUi("下载")}
                                                    disabled={isDownloading}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onDownloadGroup(group.id);
                                                    }}
                                                >
                                                    <Download
                                                        size={18}
                                                        className={isDownloading ? 'animate-pulse' : ''}
                                                    />
                                                </button>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </>
    );
};

export const GroupToolbarLayer = memo(GroupToolbarLayerComponent, areGroupToolbarLayerPropsEqual);

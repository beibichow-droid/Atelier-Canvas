/**
 * 生成节点底栏：内联「导演工具箱」「运镜」，替代依赖画布单独拖入导演模式节点。
 * 相机写入 cinemaConfig，配色、风格与运镜写入 directorLook；旧版分类运镜仍写入 movementConfig。
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
    X,
    Eye,
    Video,
    Pause,
    MoveRight,
    MoveLeft,
    RotateCw,
    MoveHorizontal,
    User,
    Circle,
    Zap,
    Target,
    ArrowRight,
    ArrowLeft,
    ArrowUp,
    ArrowDown,
    TrendingUp,
    TrendingDown,
    Maximize,
    Navigation,
    RotateCcw,
    FastForward,
    Rewind,
    CornerUpRight,
    CornerRightDown,
    RefreshCw,
    Box,
    Maximize2,
    ZoomIn,
    RefreshCcw,
    Clock,
    Navigation2,
    Plane,
    Smartphone,
    GitBranch,
    Cpu,
} from 'lucide-react';
import type { CanvasNode } from '../../types';
import { DirectorToolbox } from './DirectorToolbox';
import {
    CAMERA_MOVEMENTS,
    MOVEMENT_DIRECTIONS,
    CAMERA_ANGLES,
    MOVEMENT_SPEEDS,
    SIGNATURE_STYLES,
    DEVICE_SIMULATIONS,
    buildMovementPrompt,
    type CameraMovementConfig,
} from '../../config/cameraMovements';
import {
    getGenNodePromptPlainText,
    getCursorOffsetForGenPrompt,
    insertTagIntoPromptText,
    removeTagFromPromptText,
    applyCursorPosAfterPromptChange,
} from '../../utils/genNodeMovementPromptTags';
import { setCursorToOffsetInEditable } from '../../utils/promptEditableCursor';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


// eslint-disable-next-line @typescript-eslint/no-explicit-any
const iconMap: Record<string, any> = {
    pause: Pause,
    'move-right': MoveRight,
    'move-left': MoveLeft,
    'rotate-cw': RotateCw,
    'move-horizontal': MoveHorizontal,
    user: User,
    circle: Circle,
    zap: Zap,
    target: Target,
    'arrow-right': ArrowRight,
    'arrow-left': ArrowLeft,
    'arrow-up': ArrowUp,
    'arrow-down': ArrowDown,
    eye: Eye,
    'trending-up': TrendingUp,
    'trending-down': TrendingDown,
    maximize: Maximize,
    navigation: Navigation,
    'rotate-ccw': RotateCcw,
    'refresh-ccw': RefreshCcw,
    'fast-forward': FastForward,
    rewind: Rewind,
    'corner-up-right': CornerUpRight,
    'corner-right-down': CornerRightDown,
    'refresh-cw': RefreshCw,
    box: Box,
    'maximize-2': Maximize2,
    'zoom-in': ZoomIn,
    clock: Clock,
    'navigation-2': Navigation2,
    plane: Plane,
    smartphone: Smartphone,
    'git-branch': GitBranch,
    cpu: Cpu,
    video: Video,
};

const EMPTY_MOVEMENT: CameraMovementConfig = {
    movementId: null,
    directionId: null,
    angleId: null,
    speedId: null,
    styleId: null,
    deviceId: null,
};

const getConfigArray = (config: CameraMovementConfig, key: keyof CameraMovementConfig): string[] => {
    const value = config[key];
    if (!value) return [];
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value;
    return [];
};

export interface GenInlineDirectorBarProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    /** 摄像机/运镜弹层打开时通知 App，禁用节点两侧连线「+」命中（支持多节点：active true/false） */
    onGenInlineDirectorUiChange?: (nodeId: string, active: boolean) => void;
    /** 运镜弹层打开/关闭：用于提示词区显示光标与「运镜」提示条 */
    onInlineMovementPanelChange?: (open: boolean) => void;
    /** 为 false 时隐藏「运镜」入口，仅显示导演工具箱。 */
    showMovementControls?: boolean;
}

export const GenInlineDirectorBar: React.FC<GenInlineDirectorBarProps> = ({
    node,
    isDark,
    updateNode,
    onGenInlineDirectorUiChange,
    onInlineMovementPanelChange,
    showMovementControls = false,
}) => {
    useUiLanguage();
    const [openPanel, setOpenPanel] = useState<'movement' | null>(null);
    const barRef = useRef<HTMLDivElement>(null);
    const movementShellRef = useRef<HTMLDivElement>(null);
    const movementPanelRef = useRef<HTMLDivElement>(null);

    const movementFromNode = (node.settings?.movementConfig as CameraMovementConfig) || EMPTY_MOVEMENT;

    useEffect(() => {
        const handlePointerDown = (e: PointerEvent) => {
            if (!openPanel) return;
            const el = barRef.current;
            if (el && !el.contains(e.target as Node)) {
                setOpenPanel(null);
            }
        };
        document.addEventListener('pointerdown', handlePointerDown, true);
        return () => document.removeEventListener('pointerdown', handlePointerDown, true);
    }, [openPanel]);

    /** 仅弹层打开时阻塞两侧连线「+」；不再用底栏 hover，否则关闭弹层后鼠标仍在底栏上会一直隐藏「+」 */
    const onGenInlineDirectorUiChangeRef = useRef(onGenInlineDirectorUiChange);
    onGenInlineDirectorUiChangeRef.current = onGenInlineDirectorUiChange;
    useEffect(() => {
        const blocking = openPanel !== null;
        onGenInlineDirectorUiChangeRef.current?.(node.id, blocking);
        return () => {
            onGenInlineDirectorUiChangeRef.current?.(node.id, false);
        };
    }, [openPanel, node.id]);

    useEffect(() => {
        if (!showMovementControls && openPanel === 'movement') {
            setOpenPanel(null);
        }
    }, [showMovementControls, openPanel]);

    const onInlineMovementPanelChangeRef = useRef(onInlineMovementPanelChange);
    onInlineMovementPanelChangeRef.current = onInlineMovementPanelChange;
    useEffect(() => {
        if (!showMovementControls) {
            onInlineMovementPanelChangeRef.current?.(false);
            return;
        }
        onInlineMovementPanelChangeRef.current?.(openPanel === 'movement');
        return () => onInlineMovementPanelChangeRef.current?.(false);
    }, [openPanel, showMovementControls]);

    /** 打开运镜面板时聚焦提示词并恢复光标，便于在光标处插入【分类：项】 */
    useEffect(() => {
        if (openPanel !== 'movement') return;
        const t = window.setTimeout(() => {
            const el = document.querySelector(
                `div[contenteditable][data-node-id="${node.id}"][data-node-type="gen-node"]`
            ) as HTMLDivElement | null;
            if (!el) return;
            el.focus();
            const text = getGenNodePromptPlainText(node.id, node.prompt || '');
            const raw = parseInt(el.dataset.cursorPos || '0', 10);
            const pos = Number.isNaN(raw) ? text.length : Math.min(Math.max(0, raw), text.length);
            setCursorToOffsetInEditable(el, pos);
        }, 0);
        return () => window.clearTimeout(t);
    }, [openPanel, node.id]);

    const handleMovementToggle = useCallback(
        (
            key: keyof CameraMovementConfig,
            optionId: string,
            categoryTitle: string,
            itemName: string
        ) => {
            const tagInner = `${categoryTitle}：${itemName}`;
            const currentArray = getConfigArray(movementFromNode, key);
            const isSelected = currentArray.includes(optionId);
            const newArray = isSelected ? currentArray.filter((id) => id !== optionId) : [...currentArray, optionId];
            const newConfig: CameraMovementConfig = {
                ...movementFromNode,
                [key]: newArray.length > 0 ? newArray : null,
            };

            const currentPrompt = getGenNodePromptPlainText(node.id, node.prompt || '');
            const cursorPos = getCursorOffsetForGenPrompt(node.id, currentPrompt);
            let nextPrompt = currentPrompt;
            if (isSelected) {
                nextPrompt = removeTagFromPromptText(currentPrompt, tagInner);
            } else {
                nextPrompt = insertTagIntoPromptText(currentPrompt, tagInner, cursorPos);
            }

            updateNode(node.id, {
                prompt: nextPrompt,
                settings: {
                    ...node.settings,
                    movementConfig: newConfig,
                },
                content: buildMovementPrompt(newConfig),
            });

            if (!isSelected && nextPrompt !== currentPrompt) {
                applyCursorPosAfterPromptChange(node.id, cursorPos, currentPrompt.length, nextPrompt.length);
            }

            const refocusPrompt = () => {
                const el = document.querySelector(
                    `div[contenteditable][data-node-id="${node.id}"][data-node-type="gen-node"]`
                ) as HTMLDivElement | null;
                if (!el) return;
                el.focus();
                const text = getGenNodePromptPlainText(node.id, nextPrompt);
                const pos = getCursorOffsetForGenPrompt(node.id, text);
                setCursorToOffsetInEditable(el, Math.min(Math.max(0, pos), text.length));
            };
            requestAnimationFrame(() => requestAnimationFrame(refocusPrompt));
        },
        [movementFromNode, node.id, node.prompt, node.settings, updateNode]
    );

    const isMovementSelected = (key: keyof CameraMovementConfig, optionId: string): boolean => {
        return getConfigArray(movementFromNode, key).includes(optionId);
    };

    /**
     * 运镜弹层内滚轮：默认上下滚动列表（避免穿透到画布缩放）；在横向选项行上按住 Shift 再滚轮可左右滚动该行。
     */
    useLayoutEffect(() => {
        if (openPanel !== 'movement') return;
        const shell = movementShellRef.current;
        const scrollBody = movementPanelRef.current;
        if (!shell || !scrollBody) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) {
                const row = (e.target as HTMLElement).closest('.gen-inline-movement-row');
                if (row) {
                    row.scrollLeft += e.deltaY;
                }
                return;
            }
            scrollBody.scrollTop += e.deltaY;
        };
        shell.addEventListener('wheel', onWheel, { passive: false });
        return () => shell.removeEventListener('wheel', onWheel);
    }, [openPanel]);

    const pillClass = `flex items-center gap-1 px-2 py-1 rounded text-[10px] border whitespace-nowrap shrink-0 transition-colors ${
        isDark
            ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
            : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;

    /** 摄像机/运镜面板主按钮：亮色黑底白字；暗色与图片输入节点「选择文件」一致（线框 + 浅字 + hover 灰底） */
    const directorPrimaryActionClass = isDark
        ? 'text-[11px] px-4 py-1.5 rounded-lg font-medium transition-colors border border-zinc-500 bg-transparent text-zinc-100 hover:bg-zinc-800/60'
        : 'text-[11px] px-4 py-1.5 rounded-lg font-medium transition-colors bg-black hover:bg-[#1f1f1f] text-white';

    const renderMovementOption = (
        item: { id: string; name: string; nameEn: string; icon: string },
        configKey: keyof CameraMovementConfig,
        categoryTitle: string,
        color: 'cyan' | 'blue' | 'purple' | 'green' | 'amber' | 'rose'
    ) => {
        const IconComponent = iconMap[item.icon] || Video;
        const isSelected = isMovementSelected(configKey, item.id);
        const ringSelected =
            isDark
                ? 'border-white/50 bg-white/5 ring-1 ring-white/30'
                : color === 'cyan'
                  ? 'border-cyan-500 bg-cyan-500/10 ring-1 ring-cyan-500/40'
                  : color === 'blue'
                    ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/40'
                    : color === 'purple'
                      ? 'border-purple-500 bg-purple-500/10 ring-1 ring-purple-500/40'
                      : color === 'green'
                        ? 'border-green-500 bg-green-500/10 ring-1 ring-green-500/40'
                        : color === 'amber'
                          ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40'
                          : 'border-rose-500 bg-rose-500/10 ring-1 ring-rose-500/40';
        const unselected = isDark
            ? 'border-zinc-700/50 bg-zinc-800/50 hover:border-zinc-600'
            : 'border-zinc-300 bg-zinc-100 hover:border-zinc-400';

        return (
            <button
                key={item.id}
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => handleMovementToggle(configKey, item.id, categoryTitle, item.name)}
                className={`flex flex-col items-center justify-center p-1.5 rounded-lg border min-w-[52px] ${isSelected ? ringSelected : unselected}`}
                title={`${item.name} (${item.nameEn})`}
            >
                <IconComponent size={16} className={isDark ? 'text-zinc-300' : 'text-zinc-600'} />
                <span className={`text-[9px] mt-0.5 leading-tight ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {item.name}
                </span>
            </button>
        );
    };

    const renderMovementSection = (
        title: string,
        titleEn: string,
        items: Array<{ id: string; name: string; nameEn: string; icon: string }>,
        configKey: keyof CameraMovementConfig,
        color: 'cyan' | 'blue' | 'purple' | 'green' | 'amber' | 'rose'
    ) => (
        <div className="mb-3">
            <div className={`text-[10px] mb-1.5 flex items-center gap-1 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                <span className="font-medium">{title}</span>
                <span className="text-[8px] opacity-60">({titleEn})</span>
            </div>
            <div className="gen-inline-movement-row flex gap-1 overflow-x-auto pb-2 director-scrollbar">
                {items.map((item) => renderMovementOption(item, configKey, title, color))}
            </div>
        </div>
    );

    const mCount = ['movementId', 'directionId', 'angleId', 'speedId', 'styleId', 'deviceId'].reduce((acc, k) => {
        const v = movementFromNode[k as keyof CameraMovementConfig];
        if (v == null) return acc;
        return acc + (Array.isArray(v) ? v.length : 1);
    }, 0);

    return (
        <div
            ref={barRef}
            data-gen-inline-director-bar
            className="relative flex items-center gap-1 shrink-0 flex-nowrap"
        >
            <DirectorToolbox node={node} isDark={isDark} updateNode={updateNode} onOpenChange={onGenInlineDirectorUiChange} />
            {showMovementControls && (
                <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.stopPropagation();
                        setOpenPanel((p) => (p === 'movement' ? null : 'movement'));
                    }}
                    className={`node-dropdown-button ${pillClass} ${openPanel === 'movement' ? (isDark ? 'ring-1 ring-white/40 bg-white/5' : 'ring-1 ring-zinc-400 bg-zinc-100') : ''}`}
                    title={tUi("镜头运镜")}
                    aria-label={tUi("运镜")}
                >
                    <Video size={12} className="opacity-80" />
                    {tUi("运镜")}{mCount > 0 && (
                        <span className={`text-[9px] px-1 rounded ${isDark ? 'bg-zinc-700 text-zinc-200' : 'bg-zinc-200 text-zinc-700'}`}>
                            {mCount}
                        </span>
                    )}
                </button>
            )}

            {showMovementControls && openPanel === 'movement' && (
                <div
                    ref={movementShellRef}
                    className={`absolute bottom-full right-0 mb-1 z-[120] w-[min(92vw,360px)] max-h-[min(70vh,420px)] rounded-2xl border flex flex-col ${
                        isDark ? 'border-zinc-600/80 bg-[#1f1f1f]' : 'border-zinc-300 bg-white'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div className={`flex items-center justify-between px-3 py-2 border-b shrink-0 ${isDark ? 'border-zinc-700/80' : 'border-zinc-200'}`}>
                        <span className={`text-sm font-medium ${isDark ? 'text-white' : 'text-zinc-900'}`}>{tUi("镜头运镜")}</span>
                        <button
                            type="button"
                            className={`p-1 rounded ${isDark ? 'hover:bg-zinc-800 text-zinc-400' : 'hover:bg-zinc-100 text-zinc-500'}`}
                            onClick={() => setOpenPanel(null)}
                            aria-label={tUi("关闭")}
                        >
                            <X size={16} />
                        </button>
                    </div>
                    <div
                        ref={movementPanelRef}
                        className={`overflow-y-auto minimal-scrollbar p-3 pt-2 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}
                    >
                        {renderMovementSection('机位运动', 'Movement', CAMERA_MOVEMENTS, 'movementId', 'cyan')}
                        {renderMovementSection('运动方向', 'Direction', MOVEMENT_DIRECTIONS, 'directionId', 'blue')}
                        {renderMovementSection('机位角度', 'Angle', CAMERA_ANGLES, 'angleId', 'purple')}
                        {renderMovementSection('速度/幅度', 'Speed', MOVEMENT_SPEEDS, 'speedId', 'green')}
                        {renderMovementSection('经典风格', 'Style', SIGNATURE_STYLES, 'styleId', 'amber')}
                        {renderMovementSection('模拟设备', 'Device', DEVICE_SIMULATIONS, 'deviceId', 'rose')}
                    </div>
                    <div className={`flex justify-end px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-700/80' : 'border-zinc-200'}`}>
                        <button
                            type="button"
                            className={`text-[11px] px-2 py-1 rounded ${isDark ? 'text-zinc-400 hover:text-white' : 'text-zinc-600 hover:text-zinc-900'}`}
                            onClick={() => {
                                updateNode(node.id, {
                                    settings: { ...node.settings, movementConfig: EMPTY_MOVEMENT },
                                    content: buildMovementPrompt(EMPTY_MOVEMENT),
                                });
                                setOpenPanel(null);
                            }}
                        >
                            {tUi("清空运镜")}</button>
                        <button
                            type="button"
                            className={`ml-2 ${directorPrimaryActionClass}`}
                            onClick={() => setOpenPanel(null)}
                        >
                            {tUi("完成")}</button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default GenInlineDirectorBar;

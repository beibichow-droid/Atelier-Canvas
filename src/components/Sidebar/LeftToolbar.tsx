/**
 * LeftToolbar - 左侧悬浮工具栏组件（胶囊形状）
 * 从 App.tsx 抽取的左侧工具栏 JSX
 */

import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { isStudioShellActive } from '../../app/studioShell/studioShellStore';
import {
    History, Users,
    Save, AlignCenter, Video, Cloud, Briefcase, ChevronDown, ChevronUp, GitMerge, Search, Type, Import,
    Orbit, Globe, Sparkles, Maximize, Table, Pencil, Scissors, Eye, BrainCircuit, Clapperboard, FileText, Box, Boxes, LayoutGrid, Workflow, Film, Layers2,
} from 'lucide-react';
import { DoodleStrokeIcon } from '../UI/DoodleStrokeIcon';
import { toolbarTip } from '../../utils/toolbarTip';
import { LeftToolbarOverflowMenu, type ToolbarOverflowItem } from './LeftToolbarOverflowMenu';
import { ToolbarOverflowOrderModal } from '../modals/ToolbarOverflowOrderModal';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import {
    TOOLBAR_OVERFLOW_ORDER_CHANGED_EVENT,
    applyToolbarOverflowOrder,
    loadToolbarOverflowOrderFromCacheDirectory,
    loadToolbarOverflowOrderFromLocalStorage,
} from '../../utils/toolbarOverflowOrder';
import {
    TOOLBAR_SIDEBAR_PINS_CHANGED_EVENT,
    loadToolbarSidebarPinsFromCacheDirectory,
    loadToolbarSidebarPinsFromLocalStorage,
} from '../../utils/toolbarSidebarPins';
import { prefetchHistoryPanel } from '../../app/lazyDeferredUi';
import { useIsHistoryOpen } from '../../utils/historyPanelOpenStore';
import { useIsCharactersOpen } from '../../stores/charactersPanelStore';
import { useLibraryPanelOpen } from '../../stores/libraryPanelStore';
import { useLeftToolbarActions, type LeftToolbarActions } from '../../utils/leftToolbarActionsStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 工具栏线性图标统一规格 */
const TOOLBAR_ICON = { size: 17, strokeWidth: 1.75 } as const;
const TOGGLE_ICON = { size: 14, strokeWidth: 1.75 } as const;
const ICON_CLS = 'sketch-toolbar-icon';

export type LeftToolbarOrientation = 'vertical' | 'horizontal';

/** Display/state props only. Action callbacks come from leftToolbarActionsStore (prop fallback for tests). */
export interface LeftToolbarProps extends Partial<LeftToolbarActions> {
    /** vertical=左侧竖向胶囊；horizontal=底部横向胶囊（与参考图一致） */
    orientation?: LeftToolbarOrientation;
    /** 工具栏是否处于收缩状态（仅显示 4 个常用功能） */
    collapsed?: boolean;
    isDark: boolean;
    activeTool: string;
    /** @deprecated 由 historyPanelOpenStore 订阅，可省略 */
    historyOpen?: boolean;
    projectPanelOpen?: boolean;
    poseLibraryOpen?: boolean;
    projectMemoryOpen?: boolean;
    textToolActive?: boolean;
    doodleToolActive?: boolean;
}

const LeftToolbarComponent: React.FC<LeftToolbarProps> = ({
    orientation = 'vertical',
    collapsed = false,
    onToggleCollapsed: onToggleCollapsedProp,
    isDark,
    activeTool,
    historyOpen: historyOpenProp,
    projectPanelOpen = false,
    poseLibraryOpen = false,
    projectMemoryOpen = false,
    textToolActive = false,
    doodleToolActive = false,
    onToggleHistory: onToggleHistoryProp,
    onToggleCharacters: onToggleCharactersProp,
    onToggleKlingSubjects: onToggleKlingSubjectsProp,
    onToggleRhAppLibrary: onToggleRhAppLibraryProp,
    onToggleProjectPanel: onToggleProjectPanelProp,
    onTogglePoseLibrary: onTogglePoseLibraryProp,
    onToggleProjectMemory: onToggleProjectMemoryProp,
    onToggleTextTool: onToggleTextToolProp,
    onToggleDoodleTool: onToggleDoodleToolProp,
    onSaveProject: onSaveProjectProp,
    onImportWorkflow: onImportWorkflowProp,
    onOpenSkillToWorkflow: onOpenSkillToWorkflowProp,
    onToggleAlignPanel: onToggleAlignPanelProp,
    onCreateNodeAtCanvasCenter: onCreateNodeAtCanvasCenterProp,
}) => {
    const language = useUiLanguage();
    const storedActions = useLeftToolbarActions();
    const onToggleCollapsed = storedActions?.onToggleCollapsed ?? onToggleCollapsedProp;
    const onToggleHistory = storedActions?.onToggleHistory ?? onToggleHistoryProp ?? (() => {});
    const onToggleCharacters = storedActions?.onToggleCharacters ?? onToggleCharactersProp ?? (() => {});
    const onToggleKlingSubjects = storedActions?.onToggleKlingSubjects ?? onToggleKlingSubjectsProp;
    const onToggleRhAppLibrary = storedActions?.onToggleRhAppLibrary ?? onToggleRhAppLibraryProp;
    const onToggleProjectPanel = storedActions?.onToggleProjectPanel ?? onToggleProjectPanelProp;
    const onTogglePoseLibrary = storedActions?.onTogglePoseLibrary ?? onTogglePoseLibraryProp;
    const onToggleProjectMemory = storedActions?.onToggleProjectMemory ?? onToggleProjectMemoryProp;
    const onToggleTextTool = storedActions?.onToggleTextTool ?? onToggleTextToolProp;
    const onToggleDoodleTool = storedActions?.onToggleDoodleTool ?? onToggleDoodleToolProp;
    const onSaveProject = storedActions?.onSaveProject ?? onSaveProjectProp ?? (() => {});
    const onImportWorkflow = storedActions?.onImportWorkflow ?? onImportWorkflowProp ?? (() => {});
    const onOpenSkillToWorkflow = storedActions?.onOpenSkillToWorkflow ?? onOpenSkillToWorkflowProp;
    const onToggleAlignPanel = storedActions?.onToggleAlignPanel ?? onToggleAlignPanelProp ?? (() => {});
    const onCreateNodeAtCanvasCenter =
        storedActions?.onCreateNodeAtCanvasCenter ?? onCreateNodeAtCanvasCenterProp;
    const isHorizontal = orientation === 'horizontal';
    const historyOpenFromStore = useIsHistoryOpen();
    const historyOpen = historyOpenProp ?? historyOpenFromStore;
    const charactersOpen = useIsCharactersOpen();
    const klingSubjectsOpen = useLibraryPanelOpen('kling');
    const rhAppLibraryOpen = useLibraryPanelOpen('rh');

    const [overflowItemKeys, setOverflowItemKeys] = useState(() => loadToolbarOverflowOrderFromLocalStorage());
    const [pinnedToolKeys, setPinnedToolKeys] = useState(() => loadToolbarSidebarPinsFromLocalStorage());
    const [overflowOrderModalOpen, setOverflowOrderModalOpen] = useState(false);

    useEffect(() => {
        const reloadFromDisk = async () => {
            const [diskOrder, diskPins] = await Promise.all([
                loadToolbarOverflowOrderFromCacheDirectory(),
                loadToolbarSidebarPinsFromCacheDirectory(),
            ]);
            if (diskOrder) setOverflowItemKeys(diskOrder);
            if (diskPins) setPinnedToolKeys(diskPins);
        };
        void reloadFromDisk();
        const onCacheReady = () => void reloadFromDisk();
        const onOrderChanged = (e: Event) => {
            const detail = (e as CustomEvent<{ itemKeys?: string[] }>).detail;
            if (detail?.itemKeys?.length) setOverflowItemKeys(detail.itemKeys);
        };
        const onPinsChanged = (e: Event) => {
            const detail = (e as CustomEvent<{ pinnedKeys?: string[] }>).detail;
            if (detail?.pinnedKeys?.length) setPinnedToolKeys(detail.pinnedKeys);
        };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, onCacheReady);
        window.addEventListener(TOOLBAR_OVERFLOW_ORDER_CHANGED_EVENT, onOrderChanged);
        window.addEventListener(TOOLBAR_SIDEBAR_PINS_CHANGED_EVENT, onPinsChanged);
        return () => {
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, onCacheReady);
            window.removeEventListener(TOOLBAR_OVERFLOW_ORDER_CHANGED_EVENT, onOrderChanged);
            window.removeEventListener(TOOLBAR_SIDEBAR_PINS_CHANGED_EVENT, onPinsChanged);
        };
    }, []);

    /** 底部横向条使用 overflow-x-auto 时，CSS 会把 overflow-y 当作 auto，::after 提示会被裁切；用 Portal 挂到 body */
    const [horizontalTip, setHorizontalTip] = useState<{ text: string; x: number; y: number } | null>(null);
    useEffect(() => setHorizontalTip(null), [language]);

    const handleHorizontalToolbarMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        const root = e.currentTarget;
        const btn = (e.target as HTMLElement).closest('button[data-tip]');
        if (!btn || !root.contains(btn)) {
            setHorizontalTip(null);
            return;
        }
        const text = toolbarTip(btn.getAttribute('data-tip') ?? '');
        if (!text) {
            setHorizontalTip(null);
            return;
        }
        const r = btn.getBoundingClientRect();
        setHorizontalTip({ text, x: r.left + r.width / 2, y: r.top });
    }, []);

    const handleHorizontalToolbarMouseLeave = useCallback(() => {
        setHorizontalTip(null);
    }, []);

    const horizontalSurfaceProps = isHorizontal
        ? {
              onMouseMove: handleHorizontalToolbarMouseMove,
              onMouseLeave: handleHorizontalToolbarMouseLeave,
          }
        : {};

    const horizontalTipPortal =
        isHorizontal && horizontalTip
            ? createPortal(
                  <div
                      role="tooltip"
                      className={`left-toolbar-portal-tip fixed z-[100000] pointer-events-none ${
                          isDark ? 'left-toolbar-portal-tip--dark' : 'left-toolbar-portal-tip--light'
                      }`}
                      style={{
                          left: horizontalTip.x,
                          top: horizontalTip.y - 8,
                          transform: 'translate(-50%, -100%)',
                      }}
                  >
                      {horizontalTip.text}
                  </div>,
                  document.body,
              )
            : null;

    const tooltipScope = `left-toolbar-fast-tooltip ${
        isHorizontal ? 'left-toolbar-fast-tooltip--horizontal left-toolbar-use-portal-tip' : ''
    } ${isDark ? 'left-toolbar-fast-tooltip--dark' : 'left-toolbar-fast-tooltip--light'}`;

    const toolbarRootClass = [
        'sketch-toolbar toolbar',
        isHorizontal
            ? 'sketch-toolbar--horizontal left-toolbar-bottom-strip max-w-[min(96vw,calc(100vw-2rem))] overflow-x-auto'
            : 'sketch-toolbar--vertical',
        isDark ? 'sketch-toolbar-dark' : '',
        tooltipScope,
    ].filter(Boolean).join(' ');

    const itemClass = 'sketch-toolbar-item';
    const toggleClass = 'sketch-toolbar-toggle';
    const dividerClass = 'sketch-toolbar-divider';

    const stop = (handler?: (e?: React.MouseEvent) => void) => (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        handler?.(e);
    };
    const stopDoubleClick = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
    };

    const overflowItems = useMemo<ToolbarOverflowItem[]>(
        () => [
            {
                key: 'text',
                label: '文本工具',
                description: '在画布拖拽框选后直接输入文字',
                keywords: ['text', 'font', 'wenben'],
                icon: <Type {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleTextTool),
                active: textToolActive,
                show: Boolean(onToggleTextTool),
            },
            {
                key: 'doodle',
                label: '涂鸦画笔',
                description: '在空白画布上自由手绘涂鸦',
                keywords: ['doodle', 'brush', 'draw', 'tuya'],
                icon: <DoodleStrokeIcon size={17} />,
                onClick: stop(onToggleDoodleTool),
                active: doodleToolActive,
                show: Boolean(onToggleDoodleTool),
            },
            {
                key: 'history',
                label: '生成历史',
                description: '回溯并复用过往生成的图片与视频',
                keywords: ['history', 'lishi'],
                icon: <History {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleHistory),
                active: historyOpen,
            },
            {
                key: 'project-memory',
                label: '个人记忆',
                description: '查看和管理当前项目记忆信息',
                keywords: ['memory', 'jiyi'],
                icon: <BrainCircuit {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleProjectMemory),
                active: projectMemoryOpen,
                show: false,
            },
            {
                key: 'pose-library',
                label: '本地资料查阅',
                description: '快速检索并引用本地参考素材',
                keywords: ['pose', 'library', 'search', 'ziliao'],
                icon: <Search {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onTogglePoseLibrary),
                active: poseLibraryOpen,
                show: Boolean(onTogglePoseLibrary),
            },
            {
                key: 'project-panel',
                label: '项目管理',
                description: '管理工作流与画布素材项目',
                keywords: ['project', 'xiangmu'],
                icon: <Briefcase {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleProjectPanel),
                active: projectPanelOpen,
                show: Boolean(onToggleProjectPanel) && !isStudioShellActive(),
            },
            ...(onCreateNodeAtCanvasCenter
                ? ([
                      {
                          key: 'image-fusion',
                          label: '多图融合',
                          description: '多素材统一光影、色调与透视融合',
                          keywords: ['fusion', 'blend', 'duotu', 'ronghe'],
                          icon: <Layers2 {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('image-fusion')),
                      },
                      {
                          key: 'rh-app',
                          label: 'RH 应用',
                          description: '接入 RunningHub 云端 AI 应用节点',
                          keywords: ['rh', 'runninghub', 'app'],
                          icon: <Cloud {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('rh-app')),
                      },
                      {
                          key: 'rh-comfy',
                          label: 'RH ComfyUI',
                          shortLabel: 'ComfyUI',
                          description: '在画布中直接运行云端 ComfyUI 工作流',
                          keywords: ['rh', 'comfy', 'comfyui', 'workflow'],
                          icon: <Workflow {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('rh-comfy')),
                      },
                      {
                          key: 'video-timeline',
                          label: '剪辑时间线',
                          description: '多轨镜头拼接、配乐与成片导出',
                          keywords: ['timeline', 'video', 'edit', 'jianji'],
                          icon: <Film {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('video-timeline')),
                      },
                      {
                          key: 'director-3d',
                          label: '3D导演台',
                          description: '自由调度机位、镜头与空间构图关系',
                          keywords: ['3d', 'director', 'camera', 'daoyan'],
                          icon: <Orbit {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('director-3d')),
                      },
                      {
                          key: 'previs-stage',
                          label: '预演片场',
                          description: '编排多角色对白与场景镜头组合',
                          keywords: ['previs', 'stage', 'yuyan', 'pianchang'],
                          icon: <Clapperboard {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('previs-stage')),
                      },
                      {
                          key: 'smart-build',
                          label: '智能搭建',
                          description: 'AI 辅助快速搭建 3D 虚拟分镜空间',
                          keywords: ['smart', 'build', '3d', 'dajian'],
                          icon: <Sparkles {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('smart-build')),
                      },
                      {
                          key: 'gen-3d',
                          label: '3D',
                          shortLabel: '3D 模型',
                          description: '文生 / 图生 3D 模型资产节点',
                          keywords: ['3d', 'model', 'mesh', 'gen3d'],
                          icon: <Box {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('gen-3d')),
                      },
                      {
                          key: 'world-3d',
                          label: '3D世界',
                          description: '构建可漫游的 3D 沉浸场景世界',
                          keywords: ['3d', 'world', 'scene', 'shijie'],
                          icon: <Boxes {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('world-3d')),
                      },
                      {
                          key: 'global-perspective',
                          label: '全局视角',
                          description: '全景与多视角空间展开控制',
                          keywords: ['global', 'perspective', 'view', 'quanju'],
                          icon: <Globe {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('global-perspective')),
                      },
                      {
                          key: 'jimeng-super-resolution',
                          label: '智能超清',
                          description: '4K / 8K 细节重绘与高清放大',
                          keywords: ['upscale', 'hd', '4k', '8k', 'jimeng', 'chaoqing'],
                          icon: <Sparkles {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('jimeng-super-resolution')),
                      },
                      {
                          key: 'image-wash',
                          label: '质感增强',
                          description: '提升画面纹理细节与真实质感',
                          keywords: ['wash', 'enhance', 'texture', 'zhigan'],
                          icon: <Sparkles {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('image-wash')),
                      },
                      {
                          key: 'image-upscale',
                          label: '图像放大',
                          description: '本地分块重绘，放大图片并补充细节',
                          keywords: ['upscale', 'enlarge', 'superres', 'realesrgan', 'klein', 'fangda', 'chaofen'],
                          icon: <Maximize {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('image-upscale')),
                      },
                      {
                          key: 'storyboard-node',
                          label: '分镜视表',
                          description: '可视化分镜画面卡片排布视图',
                          keywords: ['storyboard', 'fenjing', 'shibiao'],
                          icon: <LayoutGrid {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('storyboard-node')),
                      },
                      {
                          key: 'storyboard-chart-node',
                          label: '分镜图表',
                          description: '结构化分镜脚本与镜头参数表',
                          keywords: ['storyboard', 'chart', 'fenjing', 'tubiao'],
                          icon: <LayoutGrid {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('storyboard-chart-node')),
                      },
                      {
                          key: 'table-editor-node',
                          label: '表格编辑',
                          description: '在画布中直接编辑结构化数据表',
                          keywords: ['table', 'excel', 'sheet', 'biaoge'],
                          icon: <Table {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('table-editor-node')),
                      },
                      {
                          key: 'doodle-canvas',
                          label: '涂鸦画板',
                          description: '独立手绘草图画板，支持连线生图',
                          keywords: ['doodle', 'canvas', 'sketch', 'huaban'],
                          icon: <Pencil {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('doodle-canvas')),
                      },
                      {
                          key: 'video-input',
                          label: '视频抽帧',
                          description: '从视频中提取关键帧作为参考图',
                          keywords: ['video', 'frame', 'extract', 'chouzhen'],
                          icon: <Video {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('video-input')),
                      },
                      {
                          key: 'video-analyze',
                          label: '视频拆解',
                          description: '智能解析视频镜头语言与内容结构',
                          keywords: ['video', 'analyze', 'chaijie'],
                          icon: <Scissors {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('video-analyze')),
                      },
                      {
                          key: 'shot-breakdown',
                          label: '逐帧拉片',
                          description: '逐镜头拆解景别、构图与节奏',
                          keywords: ['shot', 'breakdown', 'lapian'],
                          icon: <Clapperboard {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('shot-breakdown')),
                      },
                      {
                          key: 'script-parse',
                          label: '脚本解析',
                          description: '将脚本文本拆解为分镜节点流程',
                          keywords: ['script', 'parse', 'jiaoben'],
                          icon: <FileText {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('script-parse')),
                      },
                      {
                          key: 'preview',
                          label: '预览与拼图',
                          shortLabel: '预览拼图',
                          description: '多图对比预览与网格拼图输出',
                          keywords: ['preview', 'collage', 'pintu', 'yulan'],
                          icon: <Eye {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('preview')),
                      },
                      {
                          key: 'local-save',
                          label: '指定保存',
                          description: '将结果按规则自动保存到本地目录',
                          keywords: ['save', 'local', 'export', 'baocun'],
                          icon: <Save {...TOOLBAR_ICON} className={ICON_CLS} />,
                          onClick: stop(() => onCreateNodeAtCanvasCenter('local-save')),
                      },
                  ] satisfies ToolbarOverflowItem[])
                : []),
            {
                key: 'align',
                label: '节点对齐',
                description: '选中 ≥2 个节点快速排版与对齐',
                keywords: ['align', 'layout', 'duiqi'],
                icon: <AlignCenter {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleAlignPanel),
            },
            {
                key: 'characters',
                label: '角色库',
                description: '统一管理与复用角色设定与形象',
                keywords: ['character', 'role', 'juese'],
                icon: <Users {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleCharacters),
                active: charactersOpen,
            },
            {
                key: 'kling-subjects',
                label: '可灵主体库',
                shortLabel: '可灵主体',
                description: '管理可灵一致性主体参考资产',
                keywords: ['kling', 'subject', 'keling', 'zhuti'],
                icon: <Video {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleKlingSubjects),
                active: klingSubjectsOpen,
                show: Boolean(onToggleKlingSubjects),
            },
            {
                key: 'rh-app-library',
                label: 'RH AI 应用库',
                shortLabel: 'RH 应用库',
                description: '浏览并调用收藏的 RH 云端应用',
                keywords: ['rh', 'library', 'app'],
                icon: <Cloud {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onToggleRhAppLibrary),
                active: rhAppLibraryOpen,
                show: Boolean(onToggleRhAppLibrary),
            },
            {
                key: 'save',
                label: '导出项目',
                description: '打包导出当前完整画布项目文件',
                keywords: ['save', 'export', 'daochu'],
                icon: <Save {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onSaveProject),
                section: '项目',
            },
            {
                key: 'import',
                label: '导入工作流',
                description: '导入已有工作流文件到当前画布',
                keywords: ['import', 'workflow', 'daoru'],
                icon: <Import {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onImportWorkflow),
                section: '项目',
            },
            {
                key: 'skill-workflow',
                label: '从 Skill 生成工作流',
                shortLabel: 'Skill 工作流',
                description: '基于 Skill 自动编排画布节点流',
                keywords: ['skill', 'workflow', 'ai'],
                icon: <GitMerge {...TOOLBAR_ICON} className={ICON_CLS} />,
                onClick: stop(onOpenSkillToWorkflow),
                show: Boolean(onOpenSkillToWorkflow),
                section: '项目',
            },
        ],
        [
            charactersOpen,
            doodleToolActive,
            historyOpen,
            klingSubjectsOpen,
            onCreateNodeAtCanvasCenter,
            onImportWorkflow,
            onOpenSkillToWorkflow,
            onSaveProject,
            onToggleAlignPanel,
            onToggleCharacters,
            onToggleDoodleTool,
            onToggleHistory,
            onToggleKlingSubjects,
            onTogglePoseLibrary,
            onToggleProjectMemory,
            onToggleProjectPanel,
            onToggleRhAppLibrary,
            onToggleTextTool,
            poseLibraryOpen,
            projectMemoryOpen,
            projectPanelOpen,
            rhAppLibraryOpen,
            textToolActive,
        ],
    );

    const pinnedToolSet = useMemo(() => new Set(pinnedToolKeys), [pinnedToolKeys]);

    const orderedOverflowItems = useMemo(
        () => applyToolbarOverflowOrder(overflowItems, overflowItemKeys).filter((item) => !pinnedToolSet.has(item.key)),
        [overflowItems, overflowItemKeys, pinnedToolSet],
    );

    const overflowByKey = useMemo(() => {
        const map = new Map<string, ToolbarOverflowItem>();
        for (const item of overflowItems) {
            if (item.show !== false) map.set(item.key, item);
        }
        return map;
    }, [overflowItems]);

    const renderPinnedTool = (key: string) => {
        const item = overflowByKey.get(key);
        if (!item) return null;
        return (
            <button
                key={key}
                type="button"
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (key === 'history') prefetchHistoryPanel();
                    item.onClick(e);
                }}
                onMouseEnter={key === 'history' ? () => prefetchHistoryPanel() : undefined}
                onFocus={key === 'history' ? () => prefetchHistoryPanel() : undefined}
                className={itemClass}
                data-toolbar-active={item.active ? 'true' : 'false'}
                data-tip={toolbarTip(item.label)}
                aria-label={tUi(item.label)}
            >
                {item.icon}
            </button>
        );
    };

    // 收缩模式：默认可见长度 + 加号悬停展示其余工具
    if (collapsed) {
        return (
            <>
                <div
                    {...horizontalSurfaceProps}
                    className={toolbarRootClass}
                    onDoubleClick={stopDoubleClick}
                >
                <LeftToolbarOverflowMenu
                    orientation={orientation}
                    isDark={isDark}
                    items={orderedOverflowItems}
                    onOpenOrderSettings={() => setOverflowOrderModalOpen(true)}
                />
                {pinnedToolKeys.map((key) => renderPinnedTool(key))}
            </div>
                <ToolbarOverflowOrderModal
                    isOpen={overflowOrderModalOpen}
                    onClose={() => setOverflowOrderModalOpen(false)}
                    isDark={isDark}
                    itemKeys={overflowItemKeys}
                    pinnedKeys={pinnedToolKeys}
                    onSaved={setOverflowItemKeys}
                    onSavedPins={setPinnedToolKeys}
                />
                {horizontalTipPortal}
            </>
        );
    }

    return (
        <>
            <div
                {...horizontalSurfaceProps}
                className={toolbarRootClass}
                onDoubleClick={stopDoubleClick}
            >
            {/* 收缩按钮：竖条用 ∨；横条用 ∧ 表示收拢为精简一行 */}
            {onToggleCollapsed && (
                <button
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleCollapsed(); }}
                    className={toggleClass}
                    data-tip={toolbarTip('收缩工具栏（仅显示常用功能）')}
                >
                    {isHorizontal ? <ChevronUp {...TOGGLE_ICON} className={ICON_CLS} /> : <ChevronDown {...TOGGLE_ICON} className={ICON_CLS} />}
                </button>
            )}
            {/* 节点对齐：按 ` 或点击呼出 */}
            <button
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleAlignPanel(); }}
                className={itemClass}
                data-tip={toolbarTip('节点对齐（按 ` 或点击，需选中 ≥2 个节点）')}
            >
                <AlignCenter {...TOOLBAR_ICON} className={ICON_CLS} />
            </button>
            {onToggleTextTool && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleTextTool(e);
                    }}
                    className={itemClass}
                    data-toolbar-active={textToolActive ? 'true' : 'false'}
                    data-tip={toolbarTip('文本工具（在画布拖拽框选后直接输入）')}
                >
                    <Type {...TOOLBAR_ICON} className={ICON_CLS} />
                </button>
            )}
            {onToggleDoodleTool && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleDoodleTool(e);
                    }}
                    className={itemClass}
                    data-toolbar-active={doodleToolActive ? 'true' : 'false'}
                    data-tip={toolbarTip('涂鸦画笔（在空白画布上拖拽手绘）')}
                >
                    <DoodleStrokeIcon size={17} />
                </button>
            )}

            {/* 历史记录 */}
            <button
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleHistory(e);
                }}
                onMouseEnter={() => prefetchHistoryPanel()}
                onFocus={() => prefetchHistoryPanel()}
                className={itemClass}
                data-toolbar-active={historyOpen ? 'true' : 'false'}
                data-tip={tUi("生成历史")}
            >
                <History {...TOOLBAR_ICON} className={ICON_CLS} />
            </button>

            {/* 角色库 */}
            <button
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleCharacters(e);
                }}
                className={itemClass}
                data-toolbar-active={charactersOpen ? 'true' : 'false'}
                data-tip={tUi("角色库")}
            >
                <Users {...TOOLBAR_ICON} className={ICON_CLS} />
            </button>

            {/* 本地资料查阅 */}
            {onTogglePoseLibrary && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onTogglePoseLibrary(e);
                    }}
                    className={itemClass}
                    data-toolbar-active={poseLibraryOpen ? 'true' : 'false'}
                    data-tip={tUi("本地资料查阅")}
                >
                    <Search {...TOOLBAR_ICON} className={ICON_CLS} />
                </button>
            )}

            {/* 可灵主体库 */}
            {onToggleKlingSubjects && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleKlingSubjects(e);
                    }}
                    className={itemClass}
                    data-toolbar-active={klingSubjectsOpen ? 'true' : 'false'}
                    data-tip={tUi("可灵主体库")}
                >
                    <Video {...TOOLBAR_ICON} className={ICON_CLS} />
                </button>
            )}

            {/* RH AI 应用库 */}
            {onToggleRhAppLibrary && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleRhAppLibrary(e);
                    }}
                    className={itemClass}
                    data-toolbar-active={rhAppLibraryOpen ? 'true' : 'false'}
                    data-tip={tUi("RH AI 应用库")}
                >
                    <Cloud {...TOOLBAR_ICON} className={ICON_CLS} />
                </button>
            )}

            {/* 项目管理 */}
            {onToggleProjectPanel && !isStudioShellActive() && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleProjectPanel(e);
                    }}
                    className={itemClass}
                    data-toolbar-active={projectPanelOpen ? 'true' : 'false'}
                    data-tip={toolbarTip('项目管理（工作流+画布素材，不含生成历史）')}
                >
                    <Briefcase {...TOOLBAR_ICON} className={ICON_CLS} />
                </button>
            )}

            {/* 分隔线 */}
            <div className={dividerClass} aria-hidden />

            {/* 导出项目 */}
            <button
                onClick={onSaveProject}
                className={itemClass}
                data-tip={tUi("导出项目")}
            >
                <Save {...TOOLBAR_ICON} className={ICON_CLS} />
            </button>

            {/* 导入工作流 */}
            <button
                onClick={onImportWorkflow}
                className={itemClass}
                data-tip={tUi("导入工作流")}
                title={tUi("导入工作流")}
            >
                <Import {...TOOLBAR_ICON} className={ICON_CLS} />
            </button>

            {/* 从 Skill 生成工作流 */}
            {onOpenSkillToWorkflow && (
                <button
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenSkillToWorkflow();
                    }}
                    className={itemClass}
                    data-tip={tUi("从 Skill 生成工作流")}
                >
                    <GitMerge {...TOOLBAR_ICON} className={ICON_CLS} />
                </button>
            )}
        </div>
            {horizontalTipPortal}
        </>
    );
};

export const LeftToolbar = memo(LeftToolbarComponent);

export default LeftToolbar;

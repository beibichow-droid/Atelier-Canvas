import type React from 'react';
import type { CanvasNode } from '../../types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import type { LightboxItem } from '../UI';
import type { FocusEditAnalysis, FocusEditLevel } from '../../types/focusEdit';

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

export interface CanvasNodeWrapperProps {
    modelConfigState?: unknown;
    node: CanvasNode;
    isSelected: boolean;
    /** 框选模式下不显示节点亮边选中样式（由外围包围框表示选区） */
    suppressSelectionChrome?: boolean;
    /** 多选（≥2）时禁用单节点缩放手柄，避免误触 resize 抢走组拖 */
    disableResizeHandles?: boolean;
    /** Ctrl+框选多选：媒体节点保持轻壳（与 suppressSelectionChrome 同场景） */
    boxSelectLightShell?: boolean;
    /** 框选包围框组拖进行中：transform 读 live 坐标，避免 React 重渲染覆盖 DOM 直驱 */
    boxSelectGroupDragging?: boolean;
    isNodeDragging: boolean;
    isConnected: boolean;
    isDark: boolean;
    /** 大节点量虚拟化：节点重新挂载时淡入，减少“闪现”感 */
    enableMountFadeIn?: boolean;
    
    // 视口缩放信息；节点是否在屏内由上层节点级 selector 计算。
    view: ViewState;
    
    // 连接状态
    connectingSource: string | null;
    connectingTarget?: string | null;
    /** 多选批量拉线时的源节点 id 列表（与 connectingSource 一样需隐藏各自右侧「+」） */
    multiConnectingSourceIds?: string[] | null;
    /** 反向批量拉线时的目标节点 id 列表 */
    multiConnectingTargetIds?: string[] | null;
    /** 拉线中已同口连过：高斯模糊 + 降亮度，松手走拉线菜单 */
    isConnectDuplicateBlocked?: boolean;
    
    // 渲染质量（新增）
    renderQuality?: RenderQuality;

    /** ComfyUI 风格：仅 dirty 节点刷新内容（替代全局 dataVersion 整图重渲染） */
    nodeDirtyVersion?: number;
    /** 视频首尾帧连线签名：连线变更时立刻刷新子树（不等 dirty useEffect） */
    framesConnectionSignature?: string;
    /** 当前节点全部入边/出边签名；用于让 memo 只在此节点连线变化时放行 children。 */
    connectionSignature?: string;
    /** 节点所属的输出组；变化时更新 hover 回调闭包。 */
    groupId?: string | null;
    
    // 【新增】节点是否在组内
    isInGroup?: boolean;
    
    // 【分组预览折叠】是否处于“只显示灰卡片”状态
    isPreviewCollapsed?: boolean;
    
    // 边缘更新回调（由useEdgeSystem提供）
    onEdgeUpdate?: (nodeId: string) => void;
    
    // 回调函数
    onNodeMouseDown: (e: React.MouseEvent) => void;
    onNodeMouseUp: (e: React.MouseEvent) => void;
    onDeleteNode: () => void;
    onStartResize: (direction: { horizontal: 'left' | 'right' | 'none'; vertical: 'top' | 'bottom' | 'none' }) => void;
    onStartConnectFromOutput: (e: React.MouseEvent) => void;
    onStartConnectFromInput: (e: React.MouseEvent) => void;
    /** 按下节点「+/-」时（尚未越过拖拽阈值）即清掉先前选中 */
    onBeginConnectGesture?: () => void;
    onConnectToInput: (e: React.MouseEvent) => void;
    onConnectToOutput: (e: React.MouseEvent) => void;
    
    // 双击节点回调（用于打开 Lightbox）
    // 现在直接接收 setLightboxItem 函数，完全参考 lcb.html 的实现
    setLightboxItem?: (item: LightboxItem | null) => void;
    setLightboxOpen?: (open: boolean) => void;
    
    // 鼠标悬停回调（用于文件拖放）
    onMouseEnter?: () => void;
    onMouseLeave?: () => void;
    
    // 更新节点函数（用于编辑节点名称）
    updateNode?: (nodeId: string, updates: Partial<CanvasNode>) => void;
    
    // 【新增】端点悬浮拨盘回调
    onShowConnectionDial?: (params: {
        nodeId: string;
        portDirection: 'output' | 'input';
        x: number;
        y: number;
        options: Array<{ type: string; label: string; icon?: string }>;
    }) => void;
    onHideConnectionDial?: () => void;
    
    // 【新增】拨盘显示状态（由父组件传递）
    showConnectionDial?: boolean;
    connectionDialDirection?: 'output' | 'input';
    connectionDialOptions?: Array<{ type: string; label: string; icon?: string }>;
    onConnectionDialSelect?: (option: { type: string; label: string; icon?: string }) => void;
    
    /** 画布级状态下禁用节点拖拽（例如正在框选） */
    disableNodeDrag?: boolean;
    /** 子节点上报的裁剪模式；会用实际 DOM 模式标记校验，避免状态残留卡死单个节点 */
    cropSelectModeActive?: boolean;
    /** 子节点上报的标记模式；会用实际 DOM 模式标记校验，避免状态残留卡死单个节点 */
    markerModeActive?: boolean;
    
    /** 画布全局涂鸦笔/橡皮激活时：节点标题区等不拦截 mousedown，以便事件冒泡到画布落笔 */
    globalCanvasDoodleBrushOrEraser?: boolean;

    /** 【涂鸦画板】绘制中的节点ID，绘制时左右上边禁用拉伸/拖拽避免脱手 */
    doodleDrawingNodeId?: string | null;
    
    // 【新增】节点是否在视窗内（用于CSS隐藏，避免重新挂载）
    isVisible?: boolean;

    /** 与画布视口（屏幕坐标 AABB）是否相交；false 时整壳透明且不接收指针（仍挂载，非卸载） */
    canvasStrictInView?: boolean;
    /** 平移起手时是否已在屏幕视口内。手势期间用它锁 content-visibility，避免离屏余量节点跟着 transform 进屏才解码。 */
    panPaintKeep?: boolean;
    /** 画布空白拖移中：opacity 由 useCanvasEvents 的 RAF 写入，此处不传 opacity 以免冲掉 RAF */
    isCanvasPanning?: boolean;

    // 【修复节点过多时下拉无反应】当前节点是否有打开的下拉菜单；有则禁用 contain:paint 避免裁剪
    hasOpenDropdown?: boolean;
    /** 绘画/视频节点紧凑悬浮提示词面板打开：仅抬高节点壳 z-index（开合由 genPromptPanelOpenStore 驱动，不经 App props） */
    hasOpenGenPromptPanel?: boolean;
    /** 当前是否处于紧凑 UI 形态 */
    isCompactUiMode?: boolean;
    /** 全局隐藏所有图片输入节点在画布上的大图预览（与单节点 settings.inputImagePreviewHidden 叠加） */
    hideAllInputImagePreviews?: boolean;

    /** 是否显示节点右上角删除叉叉（默认 true，由「功能」菜单全局开关） */
    showNodeDeleteButton?: boolean;

    /** 精简生图从画布点选参考图：当前目标 gen-image 节点 id */
    compactRefCanvasPickTargetId?: string | null;
    compactRefCanvasPickEligible?: boolean;
    compactRefCanvasPickSelected?: boolean;
    onCompactRefCanvasPickedNode?: (sourceNodeId: string) => void;
    onCompactRefCanvasPickCancel?: () => void;
    /** 分镜表镜头从画布选图：当前分镜表节点 id（与精简点选互斥，由 App 保证） */
    storyboardCanvasPickBoardId?: string | null;
    onStoryboardCanvasPickPickedNode?: (sourceNodeId: string) => void;
    onStoryboardCanvasPickCancel?: () => void;
    /** 焦点编辑：目标 gen-image 节点 id */
    focusEditTargetGenNodeId?: string | null;
    focusEditActiveSourceNodeId?: string | null;
    focusEditAnalyzingNodeId?: string | null;
    focusEditAnalyses?: FocusEditAnalysis[];
    onFocusEditSelectSourceNode?: (sourceNodeId: string) => void;
    onFocusEditPointPick?: (sourceNodeId: string, clickX: number, clickY: number) => void;
    onFocusEditLevelChange?: (sourceNodeId: string, markId: string, level: FocusEditLevel) => void;
    onFocusEditDismissAnalysis?: (sourceNodeId: string, markId: string) => void;
    onFocusEditOpenTargetPrompt?: (genNodeId: string) => void;

    /** Ctrl+C 从剪贴板覆盖提示词成功时递增，用于在节点上方显示「麻衣已为你替换提示词」 */
    clipboardPromptReplaceTipNonce?: number;

    /** CanvasNodeSlot 按 nodeId 订阅的运行态：生成中但 node.isGenerating 可能闪断时仍显示秒表 */
    isGenerationTimerActive?: boolean;

    /** 功能菜单「秒表」：关闭后不挂载 GenerationTimer（不跳动、不占 DOM） */
    showCanvasGenerationTimer?: boolean;

    /** 功能菜单「生成动画」：粒子层挂在节点壳上，点选换轻壳/完整壳时不重挂 */
    enableGenerationNodeAnimation?: boolean;

    /** 拉线靠近目标节点时 3D 倾斜（默认开启） */
    enableConnectWireTilt?: boolean;
    /** 拉线靠近/连接完成时节点边框扫光（默认开启） */
    enableConnectWireMarquee?: boolean;

    /** 仅提示词库消费者携带；用于让 memo 放行最新 NodeContent children。 */
    promptLibraryState?: unknown;
    promptLibraryCollapsedState?: boolean;
    promptLibraryFormState?: unknown;

    // 子节点内容
    children: React.ReactNode;
}


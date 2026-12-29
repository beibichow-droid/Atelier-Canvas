import React, { memo, Suspense, useEffect } from 'react';
import type { CanvasNode, Connection, HistoryItem, Character, KlingSubject } from '../../types';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import type { ApiConfig } from '../../config/api.types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { isRenderQualityEnabled } from '../../config/performanceFeatures';
import type { CustomStyleTag } from '../../hooks/useScriptWriter';
import { resolveNodeGroupId } from './nodeGroups/nodeGroupMap';
import { getLoadedNodeGroupComponent, LAZY_NODE_GROUP_COMPONENTS } from './nodeGroups/lazyNodeGroups';
import { NodeContentSuspenseFallback } from './NodeContentSuspenseFallback';
import { preloadCoreNodeChunks } from './preloadNodeChunks';
import {
    setActiveDropdown as setStoreActiveDropdown,
    useActiveDropdownForNode,
} from '../../utils/nodeDropdownStore';
import { syncSmartEditDocumentLease } from '../../features/smartEdit';
import {
    areNodeContentViewPropsEqual,
    toNodeContentGroupProps,
    type NodeContentViewProps,
} from './nodeContentView';
export type { NodeContentViewProps } from './nodeContentView';

export interface NodeContentProps {
    documentSession?: import('../../app/generation/generationDocumentSession').GenerationDocumentSession;
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    /** 当前节点入边/出边的结构签名；避免任意连线变化使所有 NodeContent 失效。 */
    connectionSignature?: string;
    isDark: boolean;
    view: { x: number; y: number; zoom: number };
    
    // 【新增】渲染质量等级，用于分档渲染优化
    renderQuality?: RenderQuality;
    /** 媒体节点是否在屏幕视口内（与 App 中 renderQuality 判定一致，供 input-image 视窗剪裁） */
    mediaContentInView?: boolean;
    
    // 【新增】全局数据版本号，用于强制下游节点更新
    dataVersion?: number;

    /** 【简洁模式】当前节点是否处于简洁模式（点击图片显示上游信息） */
    isCompactMode?: boolean;
    /** 当前是否处于紧凑 UI 形态（用于节点形态差异） */
    isCompactUiMode?: boolean;
    /** 全局隐藏所有图片输入节点画布预览（与单节点 inputImagePreviewHidden 叠加） */
    hideAllInputImagePreviews?: boolean;
    /** 生成中节点进度条/脉冲条（默认开启） */
    enableGenerationNodeAnimation?: boolean;
    /** 【简洁模式】点击图片时的回调 */
    onCompactModeImageClick?: (nodeId: string) => void;
    /** 精简生图：开始从画布点选参考图（default=主参考；oref/sref=MJ 专用） */
    onStartCompactRefCanvasPick?: (genNodeId: string, mode?: 'default' | 'oref' | 'sref') => void;
    /** 当前处于画布点选模式时的目标节点 id（全局视角等复用同一套光标与完成逻辑） */
    compactRefCanvasPickTargetId?: string | null;
    onDismissCompactRefCanvasPick?: () => void;
    /** 画布内操作提示（如全局视角导出成功/失败） */
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
    /** 画布点选参考图完成后重新展开精简面板 */
    compactCanvasPickResumeSnap?: { genNodeId: string; t: number } | null;
    /** 焦点编辑：点击目标绘画节点后强制展开提示词 */
    focusEditPromptOpenSnap?: { genNodeId: string; t: number } | null;
    /** 分镜表：当前正在从画布选取参考图的镜头（与精简点选互斥） */
    storyboardCanvasPickTarget?: {
        boardNodeId: string;
        shotId: string;
        pickKind: 'ref' | 'startFrame' | 'endFrame';
    } | null;
    onStartStoryboardCanvasPick?: (
        boardNodeId: string,
        shotId: string,
        pickKind?: 'ref' | 'startFrame' | 'endFrame'
    ) => void;

    /** 焦点编辑（绘画节点） */
    focusEditActive?: boolean;
    onToggleFocusEdit?: () => void;
    /** 焦点编辑：当前选中的图片源节点 id（用于源节点切换原图显示） */
    focusEditActiveSourceNodeId?: string | null;
    
    // API相关
    apiConfigs: ApiConfig[];
    /** 绘画/视频节点专用模型列表（可含已隐藏模型） */
    genNodeApiConfigs?: ApiConfig[];
    isModelHiddenInList?: (modelId: string) => boolean;
    globalApiKey: string;
    /** 即梦智能超清工具：独立官方接口（不与其他模型共用） */
    jimengSuperResUrl?: string;
    jimengSuperResApiKey?: string;
    apiStatus: Record<string, string>;
    generationTimers?: Record<string, number>; // P1优化: 改为可选，各节点使用内部GenerationTimer
    
    // 连接状态
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    
    // 更新函数
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    /** 传入生成历史，供 gen-image/gen-video 等与历史面板一致展示失败信息 */
    generationHistory?: HistoryItem[];
    /** 素材库树：供 gen-image/gen-video 的 @ 资产库使用 */
    materialLibraryTree?: MaterialLibraryFolder | null;
    getMaterialLibraryPreviewUrl?: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getMaterialLibraryPreviewForCanvas?: (assetPath: string) => Promise<string | null>;
    /** 素材库拖入图片输入节点 */
    resolveMaterialLibraryDrop?: (
        assetPath: string,
        parentPath: string
    ) => Promise<{ content: string; settingsExtras: Record<string, unknown> } | null>;
    /** 画布内改图：单图图生图 */
    runEditImage?: (
        originalImageUrl: string,
        prompt: string,
        config: ApiConfig,
        ratio?: string,
        resolution?: string,
        options?: {
            onRemoteTaskId?: (remoteTaskId: string) => void;
            onProgress?: (progress: number) => void;
            refImages?: string[];
            markerMasks?: { nodeId: string; mask: string; width: number; height: number }[];
            platformGroup?: string;
            genUseAliyunOss?: boolean;
            sourceSettings?: Record<string, unknown>;
            rawPrompt?: boolean;
        },
    ) => Promise<string[] | null>;
    /** 图片输入节点工具：智能扩图 */
    runExpandImage?: (
        originalImageUrl: string,
        targetRatio: string,
        prompt: string,
        config: ApiConfig,
        scale?: number,
        scaleW?: number,
        scaleH?: number,
        resolution?: string
    ) => Promise<string[] | null>;
    /** 图片输入节点拆切/抠图进度条 */
    setCroppingNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    /** 智能扩图可用模型（与右键菜单一致） */
    visibleImageConfigs?: ApiConfig[];
    /** 智能扩图模型列表（与绘画节点一致，可含不常用模型） */
    expandImageConfigs?: ApiConfig[];
    generateId: () => string;
    
    // 连接相关
    setConnectingSource: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingTarget: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType: React.Dispatch<React.SetStateAction<'default' | 'oref' | 'sref' | 'veo_start' | 'veo_end' | null>>;
    setMousePos: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
    canvasRef: React.RefObject<HTMLDivElement>;
    /** 画布世界内容层（与节点同级），智能扩图等 overlay 须挂在此层以随平移缩放 */
    canvasPortalRef?: React.RefObject<HTMLDivElement | null>;
    
    // 各节点特定props
    frameSelectionRef: React.MutableRefObject<Record<string, number>>;
    setFrameContextMenu: React.Dispatch<React.SetStateAction<{ visible: boolean; x: number; y: number; nodeId: string | null; frame: { url: string; time: number } | null }>>;
    handleGeneratePrompts: (nodeId: string) => void;
    handleAutoVideoAnalysis: (nodeId: string) => void;
    handleShotBreakdown: (nodeId: string) => void;
    handleScriptParse: (nodeId: string) => void;
    handleScriptParseCompose: (nodeId: string, mode: 'concat' | 'smart', shotNo?: number) => void;
    handleScriptParseCreateGrid: (nodeId: string, mode: 'image' | 'video' | 'assets', assetKey?: string) => void;
    getConnectedVideoAnalyzeNode: (nodeId: string) => CanvasNode | null;
    importShotsFromAnalysis: (nodeId: string) => void;
    updateShot: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void;
    generateSingleShot: (nodeId: string, shot: Record<string, unknown>) => void;
    deleteShot: (nodeId: string, shotId: string) => void;
    addEmptyShot: (nodeId: string, insertAfterIndex?: number) => void;
    generateFromScript?: (nodeId: string, scriptText: string, gridLayout?: { rows: number; cols: number } | null, modelId?: string) => Promise<unknown>;
    generateFromScriptForChart?: (nodeId: string, scriptText: string, rows: number, cols: number, modelId?: string) => Promise<unknown>;  // 分镜图表：从剧本生成并分发给宫格
    splitImageToShots?: (nodeId: string, imageUrl: string, gridLayout: { rows: number; cols: number }) => Promise<unknown>;  // 新增：从图片拆解成镜头
    generateSequenceFromShot?: (nodeId: string, shot: Record<string, unknown>, sequenceCount?: number, modelId?: string) => Promise<unknown>;  // 新增：从单镜头生成分镜序列
    generateChartBatch?: (params: { nodeId: string; cells: Array<{ id: string; prompt: string }>; model: string; ratio: string; resolution: string; refImages: string[]; connections: Connection[]; nodes: CanvasNode[]; updateNode: (id: string, updates: Partial<CanvasNode>) => void; setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>; setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>; generateId?: () => string; gridRows?: number; gridCols?: number; targetPreviewId?: string; cellIndices?: number[] }) => Promise<void>;
    getConnectedInputImages: (nodeId: string) => string[];
    getConnectedInputItems?: (nodeId: string) => Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }>;
    getOrderedInputItems?: (nodeId: string) => Array<{ url: string; type: 'image' | 'video' | 'audio' }>;
    getConnectedImageForInput: (nodeId: string, inputType: string) => string | null;
    getConnectedTextForInput: (nodeId: string, inputType: string) => string | null;
    getConnectedDirectorNodes: (nodeId: string) => CanvasNode[];
    hasMultiImageSource: (nodeId: string) => boolean;
    
    // 角色库
    characterLibrary: Character[];
    setCharacterLibrary: React.Dispatch<React.SetStateAction<Character[]>>;
    setCharactersOpen: React.Dispatch<React.SetStateAction<boolean>>;
    
    // 可灵主体库
    klingSubjectLibrary: KlingSubject[];
    setKlingSubjectsOpen: React.Dispatch<React.SetStateAction<boolean>>;
    
    // 提示词库
    promptLibrary: Array<{ id: string; name: string; prompt: string }>;
    setPromptLibrary: React.Dispatch<React.SetStateAction<Array<{ id: string; name: string; prompt: string }>>>;
    promptLibraryCollapsed: boolean;
    setPromptLibraryCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
    promptLibraryEditorOpen: boolean;
    setPromptLibraryEditorOpen: React.Dispatch<React.SetStateAction<boolean>>;
    promptLibraryForm: { name: string; prompt: string };
    setPromptLibraryForm: React.Dispatch<React.SetStateAction<{ name: string; prompt: string }>>;
    
    // 下拉菜单
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    /** 生成节点底栏「摄像机/运镜」弹层打开：禁用连线「+」命中 */
    onGenInlineDirectorUiChange?: (nodeId: string, active: boolean) => void;
    /** 绘画/视频节点紧凑悬浮提示词面板打开：抬高节点壳 z-index */
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    // 生成函数
    generate: (node: CanvasNode) => void;
    
    // 删除节点函数
    deleteNode: (nodeId: string) => void;
    
    // 【新增】选中节点函数（用于画板节点）
    selectedNodeId?: string | null;
    /** 多选节点 id 集（与 App localInFocus / 轻壳策略一致） */
    selectedNodeIds?: ReadonlySet<string>;
    /** 精简绘画提示词面板是否打开（与 App localInFocus 一致） */
    hasOpenGenPromptPanel?: boolean;
    /** Ctrl+框选多选：媒体节点保持 Canvas*Thumb 轻壳 */
    boxSelectLightShell?: boolean;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    
    // 其他菜单
    setInputImageContextMenu: React.Dispatch<React.SetStateAction<{ visible: boolean; x: number; y: number; nodeId: string | null }>>;
    setPreviewContextMenu: React.Dispatch<React.SetStateAction<{ visible: boolean; x: number; y: number; item: { url: string; type: string; sourceNode?: CanvasNode } | null }>>;
    setLightboxItem: React.Dispatch<React.SetStateAction<HistoryItem | any | null>>;
    setLightboxOpen: React.Dispatch<React.SetStateAction<boolean>>;
    setChatFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setIsChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
    
    // 下载相关
    onDownloadFile?: (url: string, name: string, type: 'image' | 'video' | 'audio') => Promise<void>;
    /** 与右上角「下载」同一套：选中节点批量下载（可指定 nodeIds） */
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
    isDownloading?: boolean;
    downloadProgress?: { current: number; total: number };
    /** 分镜表批量下载视频（与工具栏下载同一套：进度、Toast、保存到指定目录） */
    onDownloadStoryboardVideos?: (items: { url: string; name: string }[]) => Promise<void>;
    
    // 【新增】画布全屏模式
    setIsCanvasFullscreen?: React.Dispatch<React.SetStateAction<boolean>>;
    
    /** 【涂鸦画板】绘制中时通知父组件，用于禁用边缘拉伸/拖拽避免脱手 */
    onDoodleDrawingChange?: (nodeId: string | null) => void;
    /** 3D导演台：打开全屏工作台（传入节点 id 以恢复该节点场景） */
    onOpenDirector3D?: (nodeId: string) => void;
    /** 预演片场：打开全屏编辑器 */
    onOpenPrevisStage?: (nodeId: string) => void;
    
    // 【新增】RH 应用库 - 获取应用信息成功后自动保存
    onSaveToRhLibrary?: (data: { webappId: string; webappName: string; covers: Array<{ thumbnailUri?: string; url?: string }>; nodeInfoListTemplate: unknown[]; rhParamValues: Record<string, string> }) => void;
    // 【新增】RH 应用库 - 保存 ComfyUI 工作流
    onSaveWorkflowToLibrary?: (data: {
        workflowId: string;
        customName: string;
        comfyEditableParams: unknown[];
        rhComfyParamValues: Record<string, string>;
        comfyRawWorkflowJson: string;
        rhUseOverseas: boolean;
        rhComfyUploadPreviews?: Record<string, string>;
        covers?: Array<{ thumbnailUri?: string; url?: string }>;
    }) => void;
    
    // 功能可见性控制
    /** 剧本创作的概念图风格列表（用于分镜图表绘图风格） */
    chartArtStyles?: CustomStyleTag[];
    /** ComfyUI 风格：仅 dirty 节点刷新内容 */
    nodeDirtyVersion?: number;
    /** 侧边栏 history / DOM 即时标记：紧凑预览与秒表同步 */
    isGenerationTimerActive?: boolean;
}

// 需要分档渲染的重节点类型（含图片/视频/复杂内容的节点）；这些节点在远距离时仍按 high 渲染，避免黑块与掉帧
const HEAVY_NODE_TYPES = new Set([
    'gen-image',
    'gen-video',
    'motion-control',
    'virtual-try-on',
    'video-relight',
    'preview',
    'storyboard-chart-node', // 分镜图表：多宫格+多图，远距离也保持 high
    'video-input',
    'video-timeline',
    'video-analyze',
    'shot-breakdown',
    'script-parse',
    'input-image',   // 图片输入节点
    'text-node',     // 文字节点（视觉反推）：避免缩放时外壳 class 抖动
    'rh-app',        // RH 应用节点（含生成内容）
    'rh-comfy',      // RH ComfyUI 工作流节点
    'jimeng-super-resolution', // 即梦智能超清
    'topaz-upscale', // Topaz 高清放大
    'image-wash',
    'image-upscale',
    'fal-rembg', // Fal 去除背景
    'global-perspective',
    'gen-3d',
    'world-3d',
    'three-d-studio',
]);

/** 允许在 low 档位使用轻量占位壳（不重载大图/视频），与视口淡出策略配合 */
const HEAVY_TYPES_ALLOW_LOW_PLACEHOLDER = new Set<string>([
    'preview',
    'gen-image',
    'gen-video',
    'video-input',
    'input-image',
    'topaz-upscale',
    'fal-rembg',
    'virtual-try-on',
]);

const NodeContentComponent: React.FC<NodeContentViewProps> = (props) => {
    const { node, renderQuality = 'high', contentServices } = props;
    const { document, generation, interaction, presentation } = contentServices;
    syncSmartEditDocumentLease({
        getNodes: () => document.nodes,
        getConnections: () => document.connections,
        setNodes: document.setNodes,
        setConnections: document.setConnections,
        generateId: document.generateId,
        setSelectedNodeId: interaction.setSelectedNodeId,
        apiConfigs: generation.genNodeApiConfigs || generation.apiConfigs,
        generate: generation.generate,
    });
    const storeDropdown = useActiveDropdownForNode(node.id);
    const groupProps = toNodeContentGroupProps(props, storeDropdown, setStoreActiveDropdown);

    const shouldForceQuality = false;
    const effectiveQuality =
        isRenderQualityEnabled() || shouldForceQuality ? renderQuality : 'high';

    const displayQuality =
        effectiveQuality === 'low' &&
        HEAVY_NODE_TYPES.has(node.type) &&
        !HEAVY_TYPES_ALLOW_LOW_PLACEHOLDER.has(node.type)
            ? 'high'
            : effectiveQuality;

    useEffect(() => {
        preloadCoreNodeChunks();
    }, []);

    const groupId = resolveNodeGroupId(node.type);
    if (!groupId) return null;

    const SyncGroup = getLoadedNodeGroupComponent(groupId);
    if (SyncGroup) {
        return <SyncGroup props={groupProps} contentServices={contentServices} displayQuality={displayQuality} />;
    }

    const LazyGroup = LAZY_NODE_GROUP_COMPONENTS[groupId];
    return (
        <Suspense fallback={<NodeContentSuspenseFallback node={node} isDark={presentation.isDark} />}>
            <LazyGroup props={groupProps} contentServices={contentServices} displayQuality={displayQuality} />
        </Suspense>
    );
};

export const NodeContent = memo<NodeContentViewProps>(NodeContentComponent, areNodeContentViewPropsEqual);

export default NodeContent;

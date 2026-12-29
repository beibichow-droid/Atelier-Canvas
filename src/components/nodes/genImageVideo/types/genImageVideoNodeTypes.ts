import type React from 'react';
import type { ApiConfig } from '../../../../config/api.types';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../../../config/materialLibrary';
import type { CanvasNode, Connection, HistoryItem } from '../../../../types';
import type { GenCompactUiBundle } from '../genCompactUiTypes';
import type { GenFullOverlayBundle, GenFullOverlayLatestVideoInfo } from '../genFullOverlayTypes';
import type { GenImageVideoRenderVariant } from '../isCompactGenNode';

/** 连线输入项（含 assetId，供引用图本地缓存优先） */
export type ConnectedInputItem = {
    url: string;
    type: 'image' | 'video' | 'audio';
    assetId?: string;
};

// Seedance 素材项（用于 @ 引用弹出）
export type SeedanceMaterialItem = {
    id: string;
    type: 'image' | 'video' | 'audio';
    name: string;
    url: string;
    assetUrl?: string;
    /** 与本地素材目录 manifest 对齐，重开工程后可用 tryResolveAssetUrl 恢复 blob */
    _cacheAssetId?: string;
};

export type AtMentionImageAssetItem = {
    id: string;
    name: string;
    category: string;
    thumbnailUrl: string;
    /** 素材库条目（@ 资产库从磁盘素材库拉取，不再使用生成历史） */
    materialAsset?: MaterialLibraryAsset;
    fromCanvas?: boolean;
    sourceCanvasNodeId?: string;
    canvasAssetId?: string;
    canvasImageUrl?: string;
    /** Agent 导入前的原图地址，用于关联旧聊天附件，不替代画布显示地址。 */
    canvasSourceUrl?: string;
    /** 画布「从画布上选择」项：来源节点类型 */
    canvasSourceNodeType?: 'input-image' | 'gen-image' | 'gen-video';
    /** 列表缩略：视频节点用 video 标签预览 */
    canvasMediaKind?: 'image' | 'video';
};

export interface GenImageVideoNodeInlineProps {
    documentSession?: import('../../../../app/generation/generationDocumentSession').GenerationDocumentSession;
    node: CanvasNode;
    /** 画布当前单选节点：切换节点时收起紧凑悬浮提示词面板 */
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    nodes: CanvasNode[];
    isDark: boolean;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    deleteNode: (nodeId: string) => void;
    apiConfigs: ApiConfig[];
    /** 智能扩图模型源（含不常用的即梦 CLI，再由 ExpandModal 白名单裁剪） */
    expandImageConfigs?: ApiConfig[];
    isModelHiddenInList?: (modelId: string) => boolean;
    apiStatus: Record<string, string>;
    globalApiKey: string;
    generationTimers?: Record<string, number>; // P1优化: 改为可选，优先使用内部GenerationTimer
    getConnectedInputImages: (nodeId: string) => string[];
    getConnectedImageForInput: (targetNodeId: string, inputType: string) => string | null;
    getConnectedDirectorNodes: (nodeId: string) => CanvasNode[];
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    setConnectingSource: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingTarget: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType: React.Dispatch<React.SetStateAction<string | null>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    connections: Connection[];
    canvasRef: React.RefObject<HTMLDivElement>;
    view: { x: number; y: number; zoom: number };
    setMousePos: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
    characterLibrary: Array<{ id: string; name: string; imageUrl?: string }>;
    setCharactersOpen: React.Dispatch<React.SetStateAction<boolean>>;
    klingSubjectLibrary: Array<{ id: string; name: string; type: string; description: string; mainImage: string; auxiliaryImages: string[] }>; // 可灵主体库
    setKlingSubjectsOpen: React.Dispatch<React.SetStateAction<boolean>>; // 打开可灵主体库侧边栏
    promptLibrary: Array<{ id: string; name: string; prompt: string }>;
    setPromptLibrary: React.Dispatch<React.SetStateAction<Array<{ id: string; name: string; prompt: string }>>>;
    promptLibraryCollapsed: boolean;
    setPromptLibraryCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
    promptLibraryEditorOpen: boolean;
    setPromptLibraryEditorOpen: React.Dispatch<React.SetStateAction<boolean>>;
    promptLibraryForm: { name: string; prompt: string };
    setPromptLibraryForm: React.Dispatch<React.SetStateAction<{ name: string; prompt: string }>>;
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    generate: (node: CanvasNode) => void;
    generateId: () => string;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>; // 【新增】用于创建预览节点
    /** per-node dirty：连线/上游变更时递增，替代全局 dataVersion 广播 */
    nodeDirtyVersion?: number;
    setLightboxItem?: React.Dispatch<React.SetStateAction<any>>; // 【新增】设置灯箱内容
    setLightboxOpen?: React.Dispatch<React.SetStateAction<boolean>>; // 【新增】打开/关闭灯箱
    setPreviewContextMenu?: React.Dispatch<React.SetStateAction<any>>; // 【新增】打开预览右键菜单
    /** 【简洁模式】当前是否处于简洁模式（与 App 中 MEDIA_NODE_TYPES 一致时仍会渲染本节点） */
    isCompactMode?: boolean;
    /** 当前是否处于紧凑 UI 形态 */
    isCompactUiMode?: boolean;
    /** 【简洁模式】单击图片时的回调 */
    onCompactModeImageClick?: (nodeId: string) => void;
    /** 精简生图：从画布点选参考图（由 App 切换画布光标并处理连线） */
    onStartCompactRefCanvasPick?: (genNodeId: string, mode?: 'default' | 'oref' | 'sref') => void;
    /** 画布点选完成后重新展开精简提示面板 */
    compactCanvasPickResumeSnap?: { genNodeId: string; t: number } | null;
    focusEditPromptOpenSnap?: { genNodeId: string; t: number } | null;
    /** 精简生图：正在从画布点选参考图（任意目标节点） */
    compactRefCanvasPickTargetId?: string | null;
    /** 分镜表：正在从画布点选参考图 / 首尾帧 */
    storyboardCanvasPickTarget?: {
        boardNodeId: string;
        shotId: string;
        pickKind: 'ref' | 'startFrame' | 'endFrame';
    } | null;
    /** 生成历史：用于在节点上与历史面板一致展示失败原因（sourceNodeId 关联本节点） */
    generationHistory?: HistoryItem[];
    /** 画布秒表 / history 驱动：Agent 触发生成时紧凑预览须同步 */
    isGenerationTimerActive?: boolean;
    /** 素材库目录树（@ 资产库数据源） */
    materialLibraryTree?: MaterialLibraryFolder | null;
    getMaterialLibraryPreviewUrl?: (asset: MaterialLibraryAsset) => Promise<string | null>;
    getMaterialLibraryPreviewForCanvas?: (assetPath: string) => Promise<string | null>;
    /** 底栏「摄像机/运镜」弹层打开时通知 App，用于禁用连线区「+」命中 */
    onGenInlineDirectorUiChange?: (nodeId: string, active: boolean) => void;
    /** 紧凑悬浮提示词面板打开时通知 App，用于抬高节点壳 z-index */
    onGenPromptPanelUiChange?: (nodeId: string, active: boolean) => void;
    /** 画布性能：low 时仅渲染轻量占位，不挂提示词/预览等重内容 */
    renderQuality?: 'low' | 'medium' | 'high';
    /** 生成中节点进度条/脉冲条（关闭时显示简约遮罩） */
    enableGenerationNodeAnimation?: boolean;
    /** 由 Router 分 chunk 注入；覆盖 node.settings.compactImageWidget */
    renderVariant?: GenImageVideoRenderVariant;
    /** 完整模式：由 GenFullImageVideoNodeInline 注入 Wan/Kling 弹层状态 */
    fullOverlay?: GenFullOverlayBundle;
    /** 完整模式：Kling 视频确认与生成共享 */
    latestVideoInfoRef?: React.MutableRefObject<GenFullOverlayLatestVideoInfo>;
    /** 紧凑模式：由 GenCompactImageVideoNodeInline 注入悬浮提示词 / 预览交互 */
    compactUi?: GenCompactUiBundle;
    /** memo 同步：紧凑悬浮提示词是否展开（须与 compactUi 同源） */
    compactWidgetPromptOpen?: boolean;
    /** memo 同步：Wan/Kling 等弹层是否打开 */
    genOverlayUiOpen?: boolean;
    /** 连线素材含 assetId，顶部引用图优先从资源缓存读取（与归档 Gen 节点一致） */
    getConnectedInputItems?: (nodeId: string) => ConnectedInputItem[];
    /** 焦点编辑：当前 gen 节点是否处于焦点模式 */
    focusEditActive?: boolean;
    onToggleFocusEdit?: () => void;
    /** 画布内改图，一键分层逐层复用 */
    runEditImage?: (
        originalImageUrl: string,
        prompt: string,
        config: ApiConfig,
        ratio?: string,
        resolution?: string,
        options?: {
            refImages?: string[];
            rawPrompt?: boolean;
            onProgress?: (progress: number) => void;
        },
    ) => Promise<string[] | null>;
    /** 智能扩图 API（与图片输入共用 deferred generation） */
    runExpandImage?: (
        originalImageUrl: string,
        targetRatio: string,
        prompt: string,
        config: ApiConfig,
        scale?: number,
        scaleW?: number,
        scaleH?: number,
        resolution?: string,
        gptOptions?: {
            quality?: string;
            background?: string;
            outputFormat?: string;
            moderation?: string;
            sourceOffsetXRatio?: number;
            sourceOffsetYRatio?: number;
            onRemoteTaskId?: (remoteTaskId: string) => void;
            onProgress?: (progress: number) => void;
            platformGroup?: string;
            genUseAliyunOss?: boolean;
        },
    ) => Promise<string[] | null>;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setCroppingNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    /** ExpandModal 挂到画布世界层 */
    canvasPortalRef?: React.RefObject<HTMLDivElement | null>;
    /** 与右上角侧栏「下载」同一逻辑（多图/本地缓存直拷/进度 Toast） */
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}

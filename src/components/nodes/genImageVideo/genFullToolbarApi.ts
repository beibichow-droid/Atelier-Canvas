import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type { CanvasNode } from '../../../types';
import type { ApiConfig } from '../../../config/api.types';
import type { MediaHostingProvider } from '../../../utils/mediaHostingOss';
import type { GenModelChannelId } from '../../../utils/genModelChannel';
import type { MetasoH3Input } from '../../../hooks/useGeneration/metasoH3Service';
import type { AtMentionImageAssetItem } from './types/genImageVideoNodeTypes';
import type { PromptReferenceDisplayItem } from '../../../utils/referenceStripAtTag';

/** 完整/紧凑展开态底栏 lazy chunk：仅注入无法自算的运行时依赖 */
export type GenFullToolbarApi = {
    node: CanvasNode;
    isDark: boolean;
    currentModel: string;
    currentModelConfig?: ApiConfig;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: Dispatch<SetStateAction<{ nodeId: string; type: string } | null>>;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    handleStartGenerate: () => void;
    onRecoverFlow: () => void;
    /** 生成中：发送钮转圈且不可再点（与语音/音乐节点一致） */
    isGeneratingUi: boolean;
    showPromptLibraryShortcut: boolean;
    onOpenPromptLibrary: () => void;
    allModels?: ApiConfig[];
    availableModels: ApiConfig[];
    isModelHiddenInList?: (modelId: string) => boolean;
    isModelOptionSelected: (modelId: string) => boolean;
    isModelDropdownOpen: boolean;
    modelDropdownButtonRef: RefObject<HTMLButtonElement | null>;
    ratioDropdownButtonRef: RefObject<HTMLButtonElement | null>;
    durationDropdownButtonRef: RefObject<HTMLButtonElement | null>;
    modelDropdownOptionKeys: string[];
    modelDropdownMenuWidth: number;
    selectedChannel: GenModelChannelId;
    onSelectChannel: (channel: GenModelChannelId) => void;
    getConnectedImageForInput: (targetNodeId: string, inputType: string) => string | null;
    genUseAliyunOss: boolean;
    onGenUseAliyunOssChange: (next: boolean) => void;
    getLatestNodeSettings: () => Record<string, unknown> | undefined;
    getMetasoInput?: () => MetasoH3Input;
    globalOssUploadEnabled: boolean;
    ossConfigured: boolean;
    mediaHostingProvider: MediaHostingProvider;
    pendingAudioFile: File | null;
    showAudioSegmentSelector: boolean;
    setPendingAudioFile: (file: File | null) => void;
    setShowAudioSegmentSelector: (show: boolean) => void;
    setWan26AudioError: (msg: string) => void;
    wan26AudioFileInputRef: RefObject<HTMLInputElement | null>;
    setShowVideoSegmentSelector: (show: boolean) => void;
    setShowKlingSubjectSelector: (show: boolean) => void;
    setShowKlingImageUploadPanel: (show: boolean) => void;
    /** 底栏「摄像机/运镜」弹层打开时通知 App，禁用连线区「+」命中 */
    onGenInlineDirectorUiChange?: (nodeId: string, active: boolean) => void;
    /** 运镜弹层开合：提示词区进入辅助编辑态（光标可见，便于插入【运镜】标签） */
    onInlineMovementPanelChange?: (open: boolean) => void;
    /** 工具栏与提示词复用的上游连接及素材库 @ 引用信息 */
    shotAtMention?: {
        connectedNodes: PromptReferenceDisplayItem[];
        assetItems: AtMentionImageAssetItem[];
        categories: string[];
        onSelectAsset: (item: AtMentionImageAssetItem) => void;
    };
};

export type GenFullToolbarApiRef = MutableRefObject<GenFullToolbarApi | null>;

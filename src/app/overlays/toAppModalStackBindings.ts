import type { PrevisStageDocument } from '../../features/previsStage/previsStagePersistence';
import type { ApiTestProgressSource } from '../../hooks/apiTestProgress';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { ApiConfig, ApiEndpoint } from '../../config';
import type {
    CanvasNode,
    Character,
    ChatSession,
    Connection,
    HistoryItem,
    KlingSubject,
    NodeGroup,
    ViewState,
} from '../../types';
import type { LightboxItem } from '../../components/UI';
import type { CanvasDoodleStroke, CanvasTextBox } from '../canvasDoodle';
import type { SkillWorkflowSession } from '../externalInput/skillWorkflowSession';
import type { SkillToWorkflowResult } from '../../services/skillToWorkflow.service';
import { useContextMenus } from '../../hooks/useContextMenus';
import { useCanvasDirectorSession } from '../canvasNodes/useCanvasDirectorSession';
import { useMaterialLibraryRuntime } from '../materialLibrary/useMaterialLibraryRuntime';
import type { AppModalStackAliases } from './toAppModalStackAliases';

type CanvasMenus = ReturnType<typeof useContextMenus>;
type MaterialRuntime = ReturnType<typeof useMaterialLibraryRuntime>;
type DirectorSession = ReturnType<typeof useCanvasDirectorSession>;
type HistoryWriter = (updater: HistoryItem[] | ((previous: HistoryItem[]) => HistoryItem[])) => void;
type ToastFn = (message: string) => void;

export type AppModalDocumentChrome = {
    documentSession?: import('../generation/generationDocumentSession').GenerationDocumentSession;
    isDark: boolean;
    nodes: CanvasNode[];
    view: ViewState;
    selectedNodeIds: Set<string>;
    history: HistoryItem[];
    setHistory: HistoryWriter;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    generateId: () => string;
    toastError: ToastFn;
    toastSuccess: ToastFn;
    canvasRef: RefObject<HTMLDivElement | null>;
    setLightboxItem: Dispatch<SetStateAction<HistoryItem | LightboxItem | null>>;
    setLightboxOpen: Dispatch<SetStateAction<boolean>>;
    onSendHistoryItemsToCanvas?: (items: HistoryItem[]) => Promise<boolean>;
};

export type AppModalCanvasMenus = {
    contextMenu: CanvasMenus['contextMenu'];
    setContextMenu: CanvasMenus['setContextMenu'];
    addNode: (
        type: string,
        x?: number,
        y?: number,
        sourceNodeId?: string,
        targetNodeId?: string,
        sourceNodeIds?: string[],
    ) => string;
    cancelConnectingWireState: () => void;
    commonCreateMenuTypeIds: string[];
    setCommonCreateMenuTypeIds: Dispatch<SetStateAction<string[]>>;
    setActiveTool: Dispatch<SetStateAction<string>>;
    openDirector3DDetached: DirectorSession['openDirector3DDetached'];
    previewContextMenu: CanvasMenus['previewContextMenu'];
    setPreviewContextMenu: CanvasMenus['setPreviewContextMenu'];
    setCroppingNodeId: CanvasMenus['setCroppingNodeId'];
    setIsChatOpen: Dispatch<SetStateAction<boolean>>;
    splitImageToShots: (
        nodeId: string,
        imageUrl: string,
        gridLayout: { rows: number; cols: number },
    ) => Promise<unknown>;
    runExpandImage?: (
        originalImageUrl: string,
        targetRatio: string,
        prompt: string,
        config: ApiConfig,
        scale?: number,
        scaleW?: number,
        scaleH?: number,
        resolution?: string,
    ) => Promise<string[] | null>;
    visibleImageConfigs: ApiConfig[];
    expandImageConfigs: ApiConfig[];
    openSaveToMaterialLibrary: MaterialRuntime['actions']['openSaveToMaterialLibrary'];
    inputImageContextMenu: CanvasMenus['inputImageContextMenu'];
    setInputImageContextMenu: CanvasMenus['setInputImageContextMenu'];
    historyContextMenu: CanvasMenus['historyContextMenu'];
    setHistoryContextMenu: CanvasMenus['setHistoryContextMenu'];
    activeShot: { nodeId: string | null; shotId: string | null };
    updateShot: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void;
    frameContextMenu: CanvasMenus['frameContextMenu'];
    setFrameContextMenu: CanvasMenus['setFrameContextMenu'];
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
};

export type AppModalSettings = {
    apiConfigs: ApiConfig[];
    chatModel: string;
    chatPlatformGroup: string;
    globalApiKey: string;
    globalBaseUrl: string;
    activeEndpoint: ApiEndpoint;
    apiTestProgress: ApiTestProgressSource;
    apiStatus: Record<string, 'idle' | 'success' | 'error'>;
    showBaseUrl: boolean;
    isModelHiddenInList: (modelId: string) => boolean;
    setModelHiddenInList: (modelId: string, hidden: boolean) => void;
    clearHiddenModelsInList: () => void;
    showHiddenModelsInGenNodes: boolean;
    setShowHiddenModelsInGenNodes: (show: boolean) => void;
    setGlobalApiKey: (key: string) => void;
    setGlobalBaseUrl: (url: string) => void;
    applyGlobalBaseUrlFromPicker: (url: string) => void;
    jimengSuperResUrl: string;
    jimengSuperResApiKey: string;
    setJimengSuperResUrl: (url: string) => void;
    setJimengSuperResApiKey: (key: string) => void;
    onTestJimengSuperResConnection: (
        url: string,
        apiKey: string,
    ) => Promise<{ success: boolean; message?: string }>;
    updateConfig: (id: string, updates: Partial<ApiConfig>) => void;
    updateConfigs: (configs: ApiConfig[]) => void;
    testApiConnection: (id: string) => Promise<void>;
    switchEndpoint: (id: string) => void;
    getEndpoints: () => ApiEndpoint[];
    filterModels: <T extends { id: string }>(items: T[]) => T[];
};

export type AppModalLibraries = {
    createCharacterOpen: boolean;
    setCreateCharacterOpen: Dispatch<SetStateAction<boolean>>;
    setCharacterLibrary: Dispatch<SetStateAction<Character[]>>;
    characterLibrary: Character[];
    createKlingSubjectOpen: boolean;
    setCreateKlingSubjectOpen: Dispatch<SetStateAction<boolean>>;
    setChatModel: (model: string) => void;
    setKlingSubjectLibrary: Dispatch<SetStateAction<KlingSubject[]>>;
    klingSubjectLibrary: KlingSubject[];
    aiRoleLibraryOpen: boolean;
    setAiRoleLibraryOpen: Dispatch<SetStateAction<boolean>>;
    aiRoleLibrary: MaterialRuntime['aiRoleLibrary'];
    refreshMaterialLibraryAndSyncRoles: MaterialRuntime['actions']['refreshMaterialLibraryAndSyncRoles'];
    materialLibrary: MaterialRuntime['materialLibrary'];
    handleApplyAiRoleToCanvas: MaterialRuntime['actions']['handleApplyAiRoleToCanvas'];
    saveToMaterialLibraryOpen: boolean;
    setSaveToMaterialLibraryOpen: Dispatch<SetStateAction<boolean>>;
    closeSaveToMaterialLibraryModal: MaterialRuntime['actions']['closeSaveToMaterialLibraryModal'];
    handleConfirmSaveToMaterialLibrary: MaterialRuntime['actions']['handleConfirmSaveToMaterialLibrary'];
};

/** 预演片场编辑器所需的会话与输出端口 */
export type PrevisStageBinding = {
    open: boolean;
    title: string;
    initialDocument: PrevisStageDocument | null;
    onClose: () => void;
    onDocumentChange: (document: PrevisStageDocument) => void;
    onRename: (name: string) => void;
    onSendImageToCanvas: (dataUrl: string, name: string) => void | Promise<unknown>;
    onSendMediaToCanvas: (url: string, kind: 'image' | 'video', name: string) => void | Promise<void>;
};

export type AppModalWorkspace = {
    closeDirector3D: DirectorSession['closeDirector3D'];
    director3DInitialScene: DirectorSession['director3DInitialScene'];
    director3DSmartBuild?: boolean;
    handleDirector3DSceneChange: DirectorSession['handleDirector3DSceneChange'];
    director3DOpen: boolean;
    handleDirector3DScreenshotToCanvas: (dataUrl: string, cameraName: string) => void | Promise<void>;
    handleDirector3DMediaToCanvas?: (url: string, kind: 'image' | 'video', name: string) => void | Promise<void>;
    previsStage?: PrevisStageBinding;
    skillWorkflowSession: SkillWorkflowSession;
    handleSkillToWorkflowCreate: (result: SkillToWorkflowResult, isCurrent: () => boolean) => void | Promise<void>;
    categorizedExportOpen: boolean;
    setCategorizedExportOpen: Dispatch<SetStateAction<boolean>>;
    connections: Connection[];
    groups: NodeGroup[];
    canvasTextBoxes: CanvasTextBox[];
    canvasDoodleStrokes: CanvasDoodleStroke[];
    projectName: string;
    chatSessions: ChatSession[];
    viewportSize: { width: number; height: number };
    setChatSessions: Dispatch<SetStateAction<ChatSession[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
    setView: Dispatch<SetStateAction<ViewState>>;
    setProjectName: (name: string) => void;
    setCanvasTextBoxes: Dispatch<SetStateAction<CanvasTextBox[]>>;
    setCanvasDoodleStrokes: Dispatch<SetStateAction<CanvasDoodleStroke[]>>;
};

export type AppModalStackProps = AppModalStackAliases &
    AppModalDocumentChrome &
    AppModalCanvasMenus &
    AppModalSettings &
    AppModalLibraries &
    AppModalWorkspace;

export type AppCanvasContextMenusProps = AppModalDocumentChrome &
    AppModalCanvasMenus &
    Pick<AppModalStackAliases, 'canvasPortalEl' | 'setChatFiles'>;

/** Shared overlay document. Not a second store; world still owns nodes. */
export function toAppModalDocumentChrome(
    params: AppModalDocumentChrome,
): AppModalDocumentChrome {
    return params;
}

/** Canvas context menus + node-type customization. Not settings or export. */
export function toAppModalCanvasMenus(params: AppModalCanvasMenus): AppModalCanvasMenus {
    return params;
}

/** Settings owners. */
export function toAppModalSettings(params: AppModalSettings): AppModalSettings {
    return params;
}

/** Character / Kling / AI-role / save-to-library overlays. */
export function toAppModalLibraries(params: AppModalLibraries): AppModalLibraries {
    return params;
}

/** Director 3D, skill→workflow, batch, categorized export. */
export function toAppModalWorkspace(params: AppModalWorkspace): AppModalWorkspace {
    return params;
}

/** Menu host projection. Drops settings/workspace fields. */
export function toAppCanvasContextMenusProps(
    stack: AppModalStackProps,
): AppCanvasContextMenusProps {
    return {
        documentSession: stack.documentSession,
        isDark: stack.isDark,
        nodes: stack.nodes,
        view: stack.view,
        selectedNodeIds: stack.selectedNodeIds,
        history: stack.history,
        setHistory: stack.setHistory,
        setNodes: stack.setNodes,
        setConnections: stack.setConnections,
        generateId: stack.generateId,
        toastError: stack.toastError,
        toastSuccess: stack.toastSuccess,
        canvasRef: stack.canvasRef,
        setLightboxItem: stack.setLightboxItem,
        setLightboxOpen: stack.setLightboxOpen,
        contextMenu: stack.contextMenu,
        setContextMenu: stack.setContextMenu,
        addNode: stack.addNode,
        cancelConnectingWireState: stack.cancelConnectingWireState,
        commonCreateMenuTypeIds: stack.commonCreateMenuTypeIds,
        setCommonCreateMenuTypeIds: stack.setCommonCreateMenuTypeIds,
        setActiveTool: stack.setActiveTool,
        openDirector3DDetached: stack.openDirector3DDetached,
        previewContextMenu: stack.previewContextMenu,
        setPreviewContextMenu: stack.setPreviewContextMenu,
        setCroppingNodeId: stack.setCroppingNodeId,
        setIsChatOpen: stack.setIsChatOpen,
        splitImageToShots: stack.splitImageToShots,
        runExpandImage: stack.runExpandImage,
        visibleImageConfigs: stack.visibleImageConfigs,
        expandImageConfigs: stack.expandImageConfigs,
        openSaveToMaterialLibrary: stack.openSaveToMaterialLibrary,
        inputImageContextMenu: stack.inputImageContextMenu,
        setInputImageContextMenu: stack.setInputImageContextMenu,
        historyContextMenu: stack.historyContextMenu,
        setHistoryContextMenu: stack.setHistoryContextMenu,
        activeShot: stack.activeShot,
        updateShot: stack.updateShot,
        frameContextMenu: stack.frameContextMenu,
        setFrameContextMenu: stack.setFrameContextMenu,
        updateNode: stack.updateNode,
        canvasPortalEl: stack.canvasPortalEl,
        setChatFiles: stack.setChatFiles,
    };
}

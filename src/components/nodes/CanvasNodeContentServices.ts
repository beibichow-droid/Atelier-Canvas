import type { NodeContentProps } from './NodeContent';

export type NodeScopedContentProp =
    | 'node'
    | 'connectionSignature'
    | 'renderQuality'
    | 'mediaContentInView'
    | 'generationHistory'
    | 'promptLibraryEditorOpen'
    | 'setPromptLibraryEditorOpen'
    | 'nodeDirtyVersion'
    | 'isGenerationTimerActive'
    | 'boxSelectLightShell'
    | 'focusEditActive'
    | 'focusEditActiveSourceNodeId'
    | 'onToggleFocusEdit';

/** NodeContent 的稳定服务/配置集合；节点级状态由 CanvasNodeSlot 单独传递。 */
export type CanvasNodeContentRuntimeProps = Omit<NodeContentProps, NodeScopedContentProp>;


/** 每个字段只有一个职责归属；新增 NodeContent 服务必须在这里明确分类。 */
export const CANVAS_NODE_CONTENT_KEYS = {
    document: [
        'documentSession',
        'nodes',
        'connections',
        'dataVersion',
        'updateNode',
        'setNodes',
        'setConnections',
        'setHistory',
        'generateId',
        'deleteNode',
    ],
    connections: [
        'getConnectedVideoAnalyzeNode',
        'getConnectedInputImages',
        'getConnectedInputItems',
        'getOrderedInputItems',
        'getConnectedImageForInput',
        'getConnectedTextForInput',
        'getConnectedDirectorNodes',
        'hasMultiImageSource',
    ],
    generation: [
        'apiConfigs',
        'genNodeApiConfigs',
        'isModelHiddenInList',
        'globalApiKey',
        'jimengSuperResUrl',
        'jimengSuperResApiKey',
        'apiStatus',
        'generationTimers',
        'runEditImage',
        'runExpandImage',
        'visibleImageConfigs',
        'expandImageConfigs',
        'generate',
    ],
    storyboard: [
        'handleGeneratePrompts',
        'handleAutoVideoAnalysis',
        'handleShotBreakdown',
        'handleScriptParse',
        'handleScriptParseCompose',
        'handleScriptParseCreateGrid',
        'importShotsFromAnalysis',
        'updateShot',
        'generateSingleShot',
        'deleteShot',
        'addEmptyShot',
        'generateFromScript',
        'generateFromScriptForChart',
        'splitImageToShots',
        'generateSequenceFromShot',
        'generateChartBatch',
        'chartArtStyles',
    ],
    libraries: [
        'materialLibraryTree',
        'getMaterialLibraryPreviewUrl',
        'getMaterialLibraryPreviewForCanvas',
        'resolveMaterialLibraryDrop',
        'characterLibrary',
        'setCharacterLibrary',
        'setCharactersOpen',
        'klingSubjectLibrary',
        'setKlingSubjectsOpen',
        'promptLibrary',
        'setPromptLibrary',
        'promptLibraryCollapsed',
        'setPromptLibraryCollapsed',
        'promptLibraryForm',
        'setPromptLibraryForm',
        'onSaveToRhLibrary',
        'onSaveWorkflowToLibrary',
    ],
    media: [
        'setCroppingNodeId',
        'frameSelectionRef',
        'setFrameContextMenu',
        'setInputImageContextMenu',
        'setPreviewContextMenu',
        'setLightboxItem',
        'setLightboxOpen',
        'setChatFiles',
        'setIsChatOpen',
        'onDownloadFile',
        'onDownloadSelected',
        'isDownloading',
        'downloadProgress',
        'onDownloadStoryboardVideos',
        'onOpenDirector3D',
        'onOpenPrevisStage',
    ],
    presentation: [
        'isDark',
        'view',
        'enableGenerationNodeAnimation',
        'hideAllInputImagePreviews',
        'isCompactMode',
        'isCompactUiMode',
        'canvasRef',
        'canvasPortalRef',
        'setIsCanvasFullscreen',
        'notifyCanvas',
    ],
    interaction: [
        'connectingSource',
        'connectingTarget',
        'connectingInputType',
        'setConnectingSource',
        'setConnectingTarget',
        'setConnectingInputType',
        'setMousePos',
        'selectedNodeId',
        'selectedNodeIds',
        'setSelectedNodeId',
        'setSelectedNodeIds',
        'onCompactModeImageClick',
        'onStartCompactRefCanvasPick',
        'compactRefCanvasPickTargetId',
        'onDismissCompactRefCanvasPick',
        'compactCanvasPickResumeSnap',
        'focusEditPromptOpenSnap',
        'storyboardCanvasPickTarget',
        'onStartStoryboardCanvasPick',
        'activeDropdown',
        'setActiveDropdown',
        'onGenInlineDirectorUiChange',
        'onGenPromptPanelUiChange',
        'hasOpenGenPromptPanel',
        'onDoodleDrawingChange',
    ],
} as const satisfies Record<string, readonly (keyof CanvasNodeContentRuntimeProps)[]>;

type Domain = keyof typeof CANVAS_NODE_CONTENT_KEYS;
type Keys<D extends Domain> = (typeof CANVAS_NODE_CONTENT_KEYS)[D][number];
export type CanvasNodeContentServices = {
    [D in Domain]: Pick<CanvasNodeContentRuntimeProps, Keys<D>>;
};
type AssertNever<T extends never> = T;
export type UnclassifiedNodeContentKeys = AssertNever<
    Exclude<keyof CanvasNodeContentRuntimeProps, Keys<Domain>>
>;
export type DuplicateNodeContentKeys = AssertNever<{
    [D in Domain]: Extract<Keys<D>, Keys<Exclude<Domain, D>>>;
}[Domain]>;

/** 仅在 NodeContent 分组边界适配旧节点正文；不克隆文档、集合或包装命令。 */
export function flattenCanvasNodeContentServices(services: CanvasNodeContentServices): CanvasNodeContentRuntimeProps {
    return {
        ...services.document,
        ...services.connections,
        ...services.generation,
        ...services.storyboard,
        ...services.libraries,
        ...services.media,
        ...services.presentation,
        ...services.interaction,
    };
}

/** 按域补丁扁平字段。只复制被改到的域，不新建文档 store。 */
export function patchCanvasNodeContentServices(
    services: CanvasNodeContentServices,
    patch: Partial<CanvasNodeContentRuntimeProps>,
): CanvasNodeContentServices {
    let next = services;
    for (const domain of Object.keys(CANVAS_NODE_CONTENT_KEYS) as Domain[]) {
        let bag: Record<string, unknown> | undefined;
        for (const key of CANVAS_NODE_CONTENT_KEYS[domain]) {
            if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
            bag ??= { ...services[domain] };
            bag[key] = patch[key as keyof typeof patch];
        }
        if (!bag) continue;
        if (next === services) next = { ...services };
        Object.assign(next, { [domain]: bag });
    }
    return next;
}

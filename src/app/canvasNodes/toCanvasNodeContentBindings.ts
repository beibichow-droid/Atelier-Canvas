import type { CanvasConnectionSession } from '../canvasConnection/useCanvasConnectionSession';
import type { CanvasNodeContentServices } from '../../components/nodes/CanvasNodeContentServices';
import { createStoryboardNodeServices } from './createStoryboardNodeServices';
import { toCanvasNodeRendererContentServices } from './toCanvasNodeRendererHostBindings';

type Interaction = CanvasNodeContentServices['interaction'];
type Presentation = CanvasNodeContentServices['presentation'];
type Media = CanvasNodeContentServices['media'];
type Document = CanvasNodeContentServices['document'];
type Libraries = CanvasNodeContentServices['libraries'];
type Generation = CanvasNodeContentServices['generation'];

/**
 * Node-content interaction slot. Projects connection + selection + pick sessions
 * onto NodeContent names. Does not invent omitted optionals (compact click,
 * shared dropdown, prompt-panel flag — those stay node-local / store-backed).
 */
export function toCanvasNodeContentInteraction(params: {
    connection: Pick<
        CanvasConnectionSession,
        | 'connectingSource'
        | 'connectingTarget'
        | 'connectingInputType'
        | 'setConnectingSource'
        | 'setConnectingTarget'
        | 'setConnectingInputType'
    >;
    selection: Pick<
        Interaction,
        'selectedNodeId' | 'selectedNodeIds' | 'setSelectedNodeId' | 'setSelectedNodeIds'
    >;
    setMousePos: Interaction['setMousePos'];
    pick: {
        startCompactRefCanvasPick: NonNullable<Interaction['onStartCompactRefCanvasPick']>;
        compactRefCanvasPickTargetId: Interaction['compactRefCanvasPickTargetId'];
        dismissCompactRefCanvasPick: NonNullable<Interaction['onDismissCompactRefCanvasPick']>;
        compactCanvasPickResumeSnap: Interaction['compactCanvasPickResumeSnap'];
        storyboardCanvasPickTarget: Interaction['storyboardCanvasPickTarget'];
        startStoryboardCanvasPick: NonNullable<Interaction['onStartStoryboardCanvasPick']>;
    };
    focusEditPromptOpenSnap: Interaction['focusEditPromptOpenSnap'];
    onGenInlineDirectorUiChange: NonNullable<Interaction['onGenInlineDirectorUiChange']>;
    onGenPromptPanelUiChange: NonNullable<Interaction['onGenPromptPanelUiChange']>;
    onDoodleDrawingChange: NonNullable<Interaction['onDoodleDrawingChange']>;
}): Interaction {
    const { connection, selection, pick } = params;
    return {
        connectingSource: connection.connectingSource,
        connectingTarget: connection.connectingTarget,
        connectingInputType: connection.connectingInputType,
        setConnectingSource: connection.setConnectingSource,
        setConnectingTarget: connection.setConnectingTarget,
        setConnectingInputType: connection.setConnectingInputType,
        setMousePos: params.setMousePos,
        selectedNodeId: selection.selectedNodeId,
        selectedNodeIds: selection.selectedNodeIds,
        setSelectedNodeId: selection.setSelectedNodeId,
        setSelectedNodeIds: selection.setSelectedNodeIds,
        onStartCompactRefCanvasPick: pick.startCompactRefCanvasPick,
        compactRefCanvasPickTargetId: pick.compactRefCanvasPickTargetId,
        onDismissCompactRefCanvasPick: pick.dismissCompactRefCanvasPick,
        compactCanvasPickResumeSnap: pick.compactCanvasPickResumeSnap,
        focusEditPromptOpenSnap: params.focusEditPromptOpenSnap,
        storyboardCanvasPickTarget: pick.storyboardCanvasPickTarget,
        onStartStoryboardCanvasPick: pick.startStoryboardCanvasPick,
        onGenInlineDirectorUiChange: params.onGenInlineDirectorUiChange,
        onGenPromptPanelUiChange: params.onGenPromptPanelUiChange,
        onDoodleDrawingChange: params.onDoodleDrawingChange,
    };
}

/** World-canvas node presentation. Compact board chrome stays off. */
export function toCanvasNodeContentPresentation(
    params: Omit<Presentation, 'isCompactMode' | 'isCompactUiMode'>,
): Presentation {
    return {
        ...params,
        isCompactMode: false,
        isCompactUiMode: false,
    };
}

/**
 * Node-content media slot: crop / lightbox / chat attach / download / director.
 * Aliases App owner names onto NodeContent. Does not leak abort UI, detached
 * director, or lightbox recovery internals.
 */
export function toCanvasNodeContentMedia(params: {
    setCroppingNodeId: Media['setCroppingNodeId'];
    frameSelectionRef: Media['frameSelectionRef'];
    setFrameContextMenu: Media['setFrameContextMenu'];
    setInputImageContextMenu: Media['setInputImageContextMenu'];
    setPreviewContextMenu: Media['setPreviewContextMenu'];
    setLightboxItem: Media['setLightboxItem'];
    setLightboxOpen: Media['setLightboxOpen'];
    setChatComposerFiles: Media['setChatFiles'];
    setIsChatOpen: Media['setIsChatOpen'];
    handleDownloadFile: Media['onDownloadFile'];
    handleDownloadSelected: Media['onDownloadSelected'];
    isDownloading: Media['isDownloading'];
    downloadProgress: Media['downloadProgress'];
    handleDownloadUrlList: Media['onDownloadStoryboardVideos'];
    openDirector3DForNode: Media['onOpenDirector3D'];
    openPrevisStageForNode?: Media['onOpenPrevisStage'];
}): Media {
    return {
        setCroppingNodeId: params.setCroppingNodeId,
        frameSelectionRef: params.frameSelectionRef,
        setFrameContextMenu: params.setFrameContextMenu,
        setInputImageContextMenu: params.setInputImageContextMenu,
        setPreviewContextMenu: params.setPreviewContextMenu,
        setLightboxItem: params.setLightboxItem,
        setLightboxOpen: params.setLightboxOpen,
        setChatFiles: params.setChatComposerFiles,
        setIsChatOpen: params.setIsChatOpen,
        onDownloadFile: params.handleDownloadFile,
        onDownloadSelected: params.handleDownloadSelected,
        isDownloading: params.isDownloading,
        downloadProgress: params.downloadProgress,
        onDownloadStoryboardVideos: params.handleDownloadUrlList,
        onOpenDirector3D: params.openDirector3DForNode,
        onOpenPrevisStage: params.openPrevisStageForNode,
    };
}

/**
 * Node-content document slot. Aliases App's generation-document session onto
 * NodeContent. Connections queries and generate() stay on their own slots.
 */
export function toCanvasNodeContentDocument(params: {
    generationDocument: Document['documentSession'];
} & Omit<Document, 'documentSession'>): Document {
    return {
        documentSession: params.generationDocument,
        nodes: params.nodes,
        connections: params.connections,
        dataVersion: params.dataVersion,
        updateNode: params.updateNode,
        setNodes: params.setNodes,
        setConnections: params.setConnections,
        setHistory: params.setHistory,
        generateId: params.generateId,
        deleteNode: params.deleteNode,
    };
}

/**
 * Node-content library slot: material preview/drop, RH save, character/Kling,
 * prompt library. Does not leak folder CRUD, AI-role apply, or panel open flags.
 */
export function toCanvasNodeContentLibraries(params: {
    rh: Pick<Libraries, 'onSaveToRhLibrary' | 'onSaveWorkflowToLibrary'>;
    materialLibrary: {
        tree: Libraries['materialLibraryTree'];
        getPreviewUrl: Libraries['getMaterialLibraryPreviewUrl'];
        getAssetPreviewForCanvas: Libraries['getMaterialLibraryPreviewForCanvas'];
    };
    resolveMaterialLibraryDrop: Libraries['resolveMaterialLibraryDrop'];
    characterLibrary: Libraries['characterLibrary'];
    setCharacterLibrary: Libraries['setCharacterLibrary'];
    setCharactersOpen: Libraries['setCharactersOpen'];
    klingSubjectLibrary: Libraries['klingSubjectLibrary'];
    setKlingSubjectsOpen: Libraries['setKlingSubjectsOpen'];
    prompt: Pick<
        Libraries,
        | 'promptLibrary'
        | 'setPromptLibrary'
        | 'promptLibraryCollapsed'
        | 'setPromptLibraryCollapsed'
        | 'promptLibraryForm'
        | 'setPromptLibraryForm'
    >;
}): Libraries {
    return {
        materialLibraryTree: params.materialLibrary.tree,
        getMaterialLibraryPreviewUrl: params.materialLibrary.getPreviewUrl,
        getMaterialLibraryPreviewForCanvas: params.materialLibrary.getAssetPreviewForCanvas,
        resolveMaterialLibraryDrop: params.resolveMaterialLibraryDrop,
        characterLibrary: params.characterLibrary,
        setCharacterLibrary: params.setCharacterLibrary,
        setCharactersOpen: params.setCharactersOpen,
        klingSubjectLibrary: params.klingSubjectLibrary,
        setKlingSubjectsOpen: params.setKlingSubjectsOpen,
        promptLibrary: params.prompt.promptLibrary,
        setPromptLibrary: params.prompt.setPromptLibrary,
        promptLibraryCollapsed: params.prompt.promptLibraryCollapsed,
        setPromptLibraryCollapsed: params.prompt.setPromptLibraryCollapsed,
        promptLibraryForm: params.prompt.promptLibraryForm,
        setPromptLibraryForm: params.prompt.setPromptLibraryForm,
        onSaveToRhLibrary: params.rh.onSaveToRhLibrary,
        onSaveWorkflowToLibrary: params.rh.onSaveWorkflowToLibrary,
    };
}

/**
 * Node-content generation slot. Chat-filtered configs become NodeContent
 * apiConfigs. Does not leak the runner, hide-list setters, or raw catalog.
 */
export function toCanvasNodeContentGeneration(params: {
    chatApiConfigs: Generation['apiConfigs'];
    genNodeApiConfigs: Generation['genNodeApiConfigs'];
    isModelHiddenInList: Generation['isModelHiddenInList'];
    globalApiKey: Generation['globalApiKey'];
    jimengSuperResUrl: Generation['jimengSuperResUrl'];
    jimengSuperResApiKey: Generation['jimengSuperResApiKey'];
    apiStatus: Generation['apiStatus'];
    generationTimers: Generation['generationTimers'];
    runEditImage: Generation['runEditImage'];
    runExpandImage: Generation['runExpandImage'];
    visibleImageConfigs: Generation['visibleImageConfigs'];
    expandImageConfigs: Generation['expandImageConfigs'];
    generate: Generation['generate'];
}): Generation {
    return {
        apiConfigs: params.chatApiConfigs,
        genNodeApiConfigs: params.genNodeApiConfigs,
        isModelHiddenInList: params.isModelHiddenInList,
        globalApiKey: params.globalApiKey,
        jimengSuperResUrl: params.jimengSuperResUrl,
        jimengSuperResApiKey: params.jimengSuperResApiKey,
        apiStatus: params.apiStatus,
        generationTimers: params.generationTimers,
        runEditImage: params.runEditImage,
        runExpandImage: params.runExpandImage,
        visibleImageConfigs: params.visibleImageConfigs,
        expandImageConfigs: params.expandImageConfigs,
        generate: params.generate,
    };
}

type StoryboardBind = Parameters<typeof createStoryboardNodeServices>;

/**
 * Assemble the seven content domains. Mapper aliases stay here so App
 * does not nest toCanvasNodeContent* calls. Flatten still happens in runtime.
 */
export function bindCanvasNodeRendererContentServices(p: {
    document: Parameters<typeof toCanvasNodeContentDocument>[0];
    connections: CanvasNodeContentServices['connections'];
    generation: Parameters<typeof toCanvasNodeContentGeneration>[0];
    storyboard: {
        analysis: StoryboardBind[0];
        storyboard: StoryboardBind[1];
        chart: StoryboardBind[2];
    };
    libraries: Parameters<typeof toCanvasNodeContentLibraries>[0];
    media: Parameters<typeof toCanvasNodeContentMedia>[0];
    presentation: Parameters<typeof toCanvasNodeContentPresentation>[0];
    interaction: Parameters<typeof toCanvasNodeContentInteraction>[0];
}): CanvasNodeContentServices {
    return toCanvasNodeRendererContentServices({
        document: toCanvasNodeContentDocument(p.document),
        connections: p.connections,
        generation: toCanvasNodeContentGeneration(p.generation),
        storyboard: createStoryboardNodeServices(
            p.storyboard.analysis,
            p.storyboard.storyboard,
            p.storyboard.chart,
        ),
        libraries: toCanvasNodeContentLibraries(p.libraries),
        media: toCanvasNodeContentMedia(p.media),
        presentation: toCanvasNodeContentPresentation(p.presentation),
        interaction: toCanvasNodeContentInteraction(p.interaction),
    });
}


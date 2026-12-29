import { expect, it, vi } from 'vitest';
import {
    toCanvasNodeContentDocument,
    toCanvasNodeContentGeneration,
    toCanvasNodeContentInteraction,
    toCanvasNodeContentLibraries,
    toCanvasNodeContentMedia,
    toCanvasNodeContentPresentation,
} from './toCanvasNodeContentBindings';
import { CANVAS_NODE_CONTENT_KEYS } from '../../components/nodes/CanvasNodeContentServices';

it('aliases pick-session fields onto NodeContent names and keeps handler identity', () => {
    const setConnectingSource = vi.fn();
    const startCompactRefCanvasPick = vi.fn();
    const dismissCompactRefCanvasPick = vi.fn();
    const startStoryboardCanvasPick = vi.fn();
    const onGenInlineDirectorUiChange = vi.fn();
    const onGenPromptPanelUiChange = vi.fn();
    const onDoodleDrawingChange = vi.fn();
    const setSelectedNodeId = vi.fn();
    const setSelectedNodeIds = vi.fn();
    const setMousePos = vi.fn();
    const selectedNodeIds = new Set(['a']);
    const resumeSnap = { genNodeId: 'g1', t: 1 };
    const storyboardTarget = { boardNodeId: 'b', shotId: 's', pickKind: 'ref' as const };

    const interaction = toCanvasNodeContentInteraction({
        connection: {
            connectingSource: 'src',
            connectingTarget: 'dst',
            connectingInputType: 'oref',
            setConnectingSource,
            setConnectingTarget: vi.fn(),
            setConnectingInputType: vi.fn(),
        },
        selection: {
            selectedNodeId: 'a',
            selectedNodeIds,
            setSelectedNodeId,
            setSelectedNodeIds,
        },
        setMousePos,
        pick: {
            startCompactRefCanvasPick,
            compactRefCanvasPickTargetId: 'gen-1',
            dismissCompactRefCanvasPick,
            compactCanvasPickResumeSnap: resumeSnap,
            storyboardCanvasPickTarget: storyboardTarget,
            startStoryboardCanvasPick,
        },
        focusEditPromptOpenSnap: { genNodeId: 'g1', t: 2 },
        onGenInlineDirectorUiChange,
        onGenPromptPanelUiChange,
        onDoodleDrawingChange,
    });

    expect(interaction.connectingSource).toBe('src');
    expect(interaction.connectingInputType).toBe('oref');
    expect(interaction.compactRefCanvasPickTargetId).toBe('gen-1');
    expect(interaction.storyboardCanvasPickTarget).toBe(storyboardTarget);
    expect(interaction.compactCanvasPickResumeSnap).toBe(resumeSnap);
    expect(interaction.selectedNodeIds).toBe(selectedNodeIds);
    expect(interaction.onStartCompactRefCanvasPick).toBe(startCompactRefCanvasPick);
    expect(interaction.onDismissCompactRefCanvasPick).toBe(dismissCompactRefCanvasPick);
    expect(interaction.onStartStoryboardCanvasPick).toBe(startStoryboardCanvasPick);
    expect(interaction.onGenInlineDirectorUiChange).toBe(onGenInlineDirectorUiChange);
    expect(interaction.onDoodleDrawingChange).toBe(onDoodleDrawingChange);
    expect(interaction.setConnectingSource).toBe(setConnectingSource);
    expect(interaction.setMousePos).toBe(setMousePos);
    expect('onCompactModeImageClick' in interaction).toBe(false);
    expect('activeDropdown' in interaction).toBe(false);
    expect('setActiveDropdown' in interaction).toBe(false);
    expect('hasOpenGenPromptPanel' in interaction).toBe(false);
});

it('locks world-canvas presentation off compact board chrome', () => {
    const canvasRef = { current: null };
    const canvasPortalRef = { current: null };
    const setIsCanvasFullscreen = vi.fn();
    const notifyCanvas = vi.fn();
    const view = { x: 1, y: 2, zoom: 1 };
    const presentation = toCanvasNodeContentPresentation({
        isDark: true,
        view,
        enableGenerationNodeAnimation: true,
        hideAllInputImagePreviews: true,
        canvasRef,
        canvasPortalRef,
        setIsCanvasFullscreen,
        notifyCanvas,
    });
    expect(presentation.isCompactMode).toBe(false);
    expect(presentation.isCompactUiMode).toBe(false);
    expect(presentation.view).toBe(view);
    expect(presentation.canvasRef).toBe(canvasRef);
    expect(presentation.canvasPortalRef).toBe(canvasPortalRef);
    expect(presentation.notifyCanvas).toBe(notifyCanvas);
});

it('aliases media owners onto NodeContent names without leaking abort or detached director', () => {
    const setCroppingNodeId = vi.fn();
    const frameSelectionRef = { current: {} };
    const setFrameContextMenu = vi.fn();
    const setInputImageContextMenu = vi.fn();
    const setPreviewContextMenu = vi.fn();
    const setLightboxItem = vi.fn();
    const setLightboxOpen = vi.fn();
    const setChatComposerFiles = vi.fn();
    const setIsChatOpen = vi.fn();
    const handleDownloadFile = vi.fn();
    const handleDownloadSelected = vi.fn();
    const handleDownloadUrlList = vi.fn();
    const openDirector3DForNode = vi.fn();
    const media = toCanvasNodeContentMedia({
        setCroppingNodeId,
        frameSelectionRef,
        setFrameContextMenu,
        setInputImageContextMenu,
        setPreviewContextMenu,
        setLightboxItem,
        setLightboxOpen,
        setChatComposerFiles,
        setIsChatOpen,
        handleDownloadFile,
        handleDownloadSelected,
        isDownloading: true,
        downloadProgress: 40,
        handleDownloadUrlList,
        openDirector3DForNode,
    });
    expect(Object.keys(media).sort()).toEqual([...CANVAS_NODE_CONTENT_KEYS.media].sort());
    expect(media.setChatFiles).toBe(setChatComposerFiles);
    expect(media.onDownloadFile).toBe(handleDownloadFile);
    expect(media.onDownloadSelected).toBe(handleDownloadSelected);
    expect(media.onDownloadStoryboardVideos).toBe(handleDownloadUrlList);
    expect(media.onOpenDirector3D).toBe(openDirector3DForNode);
    expect(media.setLightboxItem).toBe(setLightboxItem);
    expect(media.setCroppingNodeId).toBe(setCroppingNodeId);
    expect(media.frameSelectionRef).toBe(frameSelectionRef);
    expect(media.isDownloading).toBe(true);
    expect(media.downloadProgress).toBe(40);
    expect('abortActiveDownloadUi' in media).toBe(false);
    expect('closeDirector3D' in media).toBe(false);
    expect('cancelDownload' in media).toBe(false);
});

it('aliases the generation-document session onto NodeContent without leaking queries or generate', () => {
    const generationDocument = { lease: vi.fn() };
    const nodes: never[] = [];
    const connections: never[] = [];
    const updateNode = vi.fn();
    const setNodes = vi.fn();
    const setConnections = vi.fn();
    const setHistory = vi.fn();
    const generateId = vi.fn();
    const deleteNode = vi.fn();
    const document = toCanvasNodeContentDocument({
        generationDocument: generationDocument as never,
        nodes,
        connections,
        dataVersion: 7,
        updateNode,
        setNodes,
        setConnections,
        setHistory,
        generateId,
        deleteNode,
    });
    expect(Object.keys(document).sort()).toEqual([...CANVAS_NODE_CONTENT_KEYS.document].sort());
    expect(document.documentSession).toBe(generationDocument);
    expect(document.nodes).toBe(nodes);
    expect(document.connections).toBe(connections);
    expect(document.dataVersion).toBe(7);
    expect(document.updateNode).toBe(updateNode);
    expect(document.deleteNode).toBe(deleteNode);
    expect('generationDocument' in document).toBe(false);
    expect('generate' in document).toBe(false);
    expect('getConnectedInputImages' in document).toBe(false);
});

it('aliases material/RH/prompt owners onto NodeContent without leaking folder CRUD or panel flags', () => {
    const tree = { id: 'root' };
    const getPreviewUrl = vi.fn();
    const getAssetPreviewForCanvas = vi.fn();
    const resolveMaterialLibraryDrop = vi.fn();
    const characterLibrary: never[] = [];
    const setCharacterLibrary = vi.fn();
    const setCharactersOpen = vi.fn();
    const klingSubjectLibrary: never[] = [];
    const setKlingSubjectsOpen = vi.fn();
    const promptLibrary: never[] = [];
    const setPromptLibrary = vi.fn();
    const setPromptLibraryCollapsed = vi.fn();
    const promptLibraryForm = { name: '', prompt: '' };
    const setPromptLibraryForm = vi.fn();
    const onSaveToRhLibrary = vi.fn();
    const onSaveWorkflowToLibrary = vi.fn();
    const libraries = toCanvasNodeContentLibraries({
        rh: { onSaveToRhLibrary, onSaveWorkflowToLibrary },
        materialLibrary: {
            tree: tree as never,
            getPreviewUrl,
            getAssetPreviewForCanvas,
        },
        resolveMaterialLibraryDrop,
        characterLibrary,
        setCharacterLibrary,
        setCharactersOpen,
        klingSubjectLibrary,
        setKlingSubjectsOpen,
        prompt: {
            promptLibrary,
            setPromptLibrary,
            promptLibraryCollapsed: true,
            setPromptLibraryCollapsed,
            promptLibraryForm,
            setPromptLibraryForm,
        },
    });
    expect(Object.keys(libraries).sort()).toEqual([...CANVAS_NODE_CONTENT_KEYS.libraries].sort());
    expect(libraries.materialLibraryTree).toBe(tree);
    expect(libraries.getMaterialLibraryPreviewUrl).toBe(getPreviewUrl);
    expect(libraries.getMaterialLibraryPreviewForCanvas).toBe(getAssetPreviewForCanvas);
    expect(libraries.resolveMaterialLibraryDrop).toBe(resolveMaterialLibraryDrop);
    expect(libraries.characterLibrary).toBe(characterLibrary);
    expect(libraries.setCharactersOpen).toBe(setCharactersOpen);
    expect(libraries.klingSubjectLibrary).toBe(klingSubjectLibrary);
    expect(libraries.promptLibrary).toBe(promptLibrary);
    expect(libraries.promptLibraryCollapsed).toBe(true);
    expect(libraries.promptLibraryForm).toBe(promptLibraryForm);
    expect(libraries.onSaveToRhLibrary).toBe(onSaveToRhLibrary);
    expect(libraries.onSaveWorkflowToLibrary).toBe(onSaveWorkflowToLibrary);
    expect('allFolders' in libraries).toBe(false);
    expect('getAssetPreview' in libraries).toBe(false);
    expect('rootPath' in libraries).toBe(false);
    expect('openSaveToMaterialLibrary' in libraries).toBe(false);
    expect('aiRoleLibrary' in libraries).toBe(false);
    expect('materialLibraryOpen' in libraries).toBe(false);
});

it('aliases chat configs onto apiConfigs without leaking the runner or catalog setters', () => {
    const chatApiConfigs = [{ id: 'chat' }];
    const genNodeApiConfigs = [{ id: 'gen' }];
    const visibleImageConfigs = [{ id: 'img' }];
    const expandImageConfigs = [{ id: 'exp' }];
    const isModelHiddenInList = vi.fn();
    const runEditImage = vi.fn();
    const runExpandImage = vi.fn();
    const generate = vi.fn();
    const generationTimers = {};
    const generation = toCanvasNodeContentGeneration({
        chatApiConfigs: chatApiConfigs as never,
        genNodeApiConfigs: genNodeApiConfigs as never,
        isModelHiddenInList,
        globalApiKey: 'key',
        jimengSuperResUrl: 'https://sr',
        jimengSuperResApiKey: 'sr-key',
        apiStatus: {},
        generationTimers,
        runEditImage,
        runExpandImage,
        visibleImageConfigs: visibleImageConfigs as never,
        expandImageConfigs: expandImageConfigs as never,
        generate,
    });
    expect(Object.keys(generation).sort()).toEqual([...CANVAS_NODE_CONTENT_KEYS.generation].sort());
    expect(generation.apiConfigs).toBe(chatApiConfigs);
    expect(generation.genNodeApiConfigs).toBe(genNodeApiConfigs);
    expect(generation.visibleImageConfigs).toBe(visibleImageConfigs);
    expect(generation.expandImageConfigs).toBe(expandImageConfigs);
    expect(generation.isModelHiddenInList).toBe(isModelHiddenInList);
    expect(generation.runEditImage).toBe(runEditImage);
    expect(generation.runExpandImage).toBe(runExpandImage);
    expect(generation.generate).toBe(generate);
    expect(generation.generationTimers).toBe(generationTimers);
    expect('chatApiConfigs' in generation).toBe(false);
    expect('generationRunner' in generation).toBe(false);
    expect('setModelHiddenInList' in generation).toBe(false);
    expect('visibleApiConfigs' in generation).toBe(false);
    expect('showHiddenModelsInGenNodes' in generation).toBe(false);
    expect('platformGroupTokens' in generation).toBe(false);
});

import { createApiTestProgress } from '../../hooks/apiTestProgress';
import { expect, it, vi } from 'vitest';
import { createSkillWorkflowSession } from '../externalInput/skillWorkflowSession';
import {
    toAppCanvasContextMenusProps,
    toAppModalCanvasMenus,
    toAppModalDocumentChrome,
    toAppModalLibraries,
    toAppModalSettings,
    toAppModalWorkspace,
    type AppModalStackProps,
} from './toAppModalStackBindings';

const chrome = toAppModalDocumentChrome({
    isDark: true,
    nodes: [],
    view: { x: 0, y: 0, zoom: 1 },
    selectedNodeIds: new Set<string>(),
    history: [],
    setHistory: vi.fn(),
    setNodes: vi.fn(),
    setConnections: vi.fn(),
    generateId: () => 'id',
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
    canvasRef: { current: null },
    setLightboxItem: vi.fn(),
    setLightboxOpen: vi.fn(),
});

it('keeps overlay document chrome off the world generate path', () => {
    expect(chrome.isDark).toBe(true);
    expect(chrome.nodes).toEqual([]);
    expect('generate' in chrome).toBe(false);
    expect('contextMenu' in chrome).toBe(false);
    expect('director3DOpen' in chrome).toBe(false);
});

it('projects canvas menus without settings or export', () => {
    const menus = toAppModalCanvasMenus({
        contextMenu: { visible: false, x: 0, y: 0 },
        setContextMenu: vi.fn(),
        addNode: vi.fn(() => 'n1'),
        cancelConnectingWireState: vi.fn(),
        commonCreateMenuTypeIds: ['input-image'],
        setCommonCreateMenuTypeIds: vi.fn(),
        setActiveTool: vi.fn(),
        openDirector3DDetached: vi.fn(),
        previewContextMenu: { visible: false, x: 0, y: 0, item: null },
        setPreviewContextMenu: vi.fn(),
        setCroppingNodeId: vi.fn(),
        setIsChatOpen: vi.fn(),
        splitImageToShots: vi.fn(async () => null),
        visibleImageConfigs: [],
        expandImageConfigs: [],
        openSaveToMaterialLibrary: vi.fn(),
        inputImageContextMenu: { visible: false, x: 0, y: 0, nodeId: null },
        setInputImageContextMenu: vi.fn(),
        historyContextMenu: { visible: false, x: 0, y: 0, worldX: 0, worldY: 0, item: null },
        setHistoryContextMenu: vi.fn(),
        activeShot: { nodeId: null, shotId: null },
        updateShot: vi.fn(),
        frameContextMenu: { visible: false, x: 0, y: 0, nodeId: null, frame: null },
        setFrameContextMenu: vi.fn(),
        updateNode: vi.fn(),
    });
    expect(menus.cancelConnectingWireState).toBeTypeOf('function');
    expect(menus.commonCreateMenuTypeIds).toEqual(['input-image']);
    expect('filterModels' in menus).toBe(false);
    expect('director3DOpen' in menus).toBe(false);
    expect('generate' in menus).toBe(false);
    expect('setDirector3DOpen' in menus).toBe(false);
    expect('selectedNodeId' in menus).toBe(false);
});

it('keeps settings filterModels on settings bindings', () => {
    const filterModels = vi.fn((items: { id: string }[]) => items);
    const settings = toAppModalSettings({
        apiConfigs: [],
        chatModel: 'gpt',
        chatPlatformGroup: '',
        globalApiKey: '',
        globalBaseUrl: '',
        activeEndpoint: { id: 'e1', name: 'e', baseUrl: '' },
        apiTestProgress: createApiTestProgress(),
        apiStatus: {},
        showBaseUrl: true,
        isModelHiddenInList: () => false,
        setModelHiddenInList: vi.fn(),
        clearHiddenModelsInList: vi.fn(),
        showHiddenModelsInGenNodes: false,
        setShowHiddenModelsInGenNodes: vi.fn(),
        setGlobalApiKey: vi.fn(),
        setGlobalBaseUrl: vi.fn(),
        applyGlobalBaseUrlFromPicker: vi.fn(),
        jimengSuperResUrl: '',
        jimengSuperResApiKey: '',
        setJimengSuperResUrl: vi.fn(),
        setJimengSuperResApiKey: vi.fn(),
        onTestJimengSuperResConnection: vi.fn(async () => ({ success: true })),
        updateConfig: vi.fn(),
        updateConfigs: vi.fn(),
        testApiConnection: vi.fn(async () => undefined),
        switchEndpoint: vi.fn(),
        getEndpoints: () => [],
        filterModels,
    });
    expect(settings.filterModels).toBe(filterModels);
    expect('contextMenu' in settings).toBe(false);
    expect('generate' in settings).toBe(false);
});

it('drops unused world fields from the menu host projection', () => {
    const stack = {
        ...chrome,
        canvasPortalEl: null,
        setChatFiles: vi.fn(),
        projectImportDocument: { session: {}, commit: vi.fn() },
        contextMenu: { visible: false, x: 0, y: 0 },
        setContextMenu: vi.fn(),
        addNode: vi.fn(() => 'n1'),
        cancelConnectingWireState: vi.fn(),
        commonCreateMenuTypeIds: [],
        setCommonCreateMenuTypeIds: vi.fn(),
        setActiveTool: vi.fn(),
        openDirector3DDetached: vi.fn(),
        previewContextMenu: { visible: false, x: 0, y: 0, item: null },
        setPreviewContextMenu: vi.fn(),
        setCroppingNodeId: vi.fn(),
        setIsChatOpen: vi.fn(),
        splitImageToShots: vi.fn(async () => null),
        visibleImageConfigs: [],
        expandImageConfigs: [],
        openSaveToMaterialLibrary: vi.fn(),
        inputImageContextMenu: { visible: false, x: 0, y: 0, nodeId: null },
        setInputImageContextMenu: vi.fn(),
        historyContextMenu: { visible: false, x: 0, y: 0, worldX: 0, worldY: 0, item: null },
        setHistoryContextMenu: vi.fn(),
        activeShot: { nodeId: null, shotId: null },
        updateShot: vi.fn(),
        frameContextMenu: { visible: false, x: 0, y: 0, nodeId: null, frame: null },
        setFrameContextMenu: vi.fn(),
        updateNode: vi.fn(),
        skillWorkflowSession: createSkillWorkflowSession(),
        director3DOpen: true,
        apiConfigs: [],
    } as unknown as AppModalStackProps;
    const menus = toAppCanvasContextMenusProps(stack);
    expect(menus.canvasPortalEl).toBeNull();
    expect('skillWorkflowSession' in menus).toBe(false);
    expect('director3DOpen' in menus).toBe(false);
    expect('apiConfigs' in menus).toBe(false);
    expect('generate' in menus).toBe(false);
});

it('keeps library apply-to-canvas off generate()', () => {
    const handleApplyAiRoleToCanvas = vi.fn();
    const libraries = toAppModalLibraries({
        createCharacterOpen: false,
        setCreateCharacterOpen: vi.fn(),
        setCharacterLibrary: vi.fn(),
        characterLibrary: [],
        createKlingSubjectOpen: false,
        setCreateKlingSubjectOpen: vi.fn(),
        setChatModel: vi.fn(),
        setKlingSubjectLibrary: vi.fn(),
        klingSubjectLibrary: [],
        aiRoleLibraryOpen: false,
        setAiRoleLibraryOpen: vi.fn(),
        aiRoleLibrary: {} as never,
        refreshMaterialLibraryAndSyncRoles: vi.fn(async () => undefined),
        materialLibrary: {} as never,
        handleApplyAiRoleToCanvas,
        saveToMaterialLibraryOpen: false,
        setSaveToMaterialLibraryOpen: vi.fn(),
        closeSaveToMaterialLibraryModal: vi.fn(),
        handleConfirmSaveToMaterialLibrary: vi.fn(async () => undefined),
    });
    expect(libraries.handleApplyAiRoleToCanvas).toBe(handleApplyAiRoleToCanvas);
    expect('generate' in libraries).toBe(false);
    expect('contextMenu' in libraries).toBe(false);
});

it('keeps workspace screenshot/skill commands off the world stack', () => {
    const handleDirector3DScreenshotToCanvas = vi.fn();
    const handleSkillToWorkflowCreate = vi.fn();
    const workspace = toAppModalWorkspace({
        closeDirector3D: vi.fn(),
        director3DInitialScene: null,
        handleDirector3DSceneChange: vi.fn(),
        director3DOpen: false,
        handleDirector3DScreenshotToCanvas,
        skillWorkflowSession: createSkillWorkflowSession(),
        handleSkillToWorkflowCreate,
        categorizedExportOpen: false,
        setCategorizedExportOpen: vi.fn(),
        connections: [],
        groups: [],
        canvasTextBoxes: [],
        canvasDoodleStrokes: [],
        projectName: 'p',
        chatSessions: [],
        viewportSize: { width: 1, height: 1 },
        setChatSessions: vi.fn(),
        setGroups: vi.fn(),
        setView: vi.fn(),
        setProjectName: vi.fn(),
        setCanvasTextBoxes: vi.fn(),
        setCanvasDoodleStrokes: vi.fn(),
    });
    expect(workspace.handleDirector3DScreenshotToCanvas).toBe(handleDirector3DScreenshotToCanvas);
    expect(workspace.handleSkillToWorkflowCreate).toBe(handleSkillToWorkflowCreate);
    expect('generate' in workspace).toBe(false);
    expect('contextMenu' in workspace).toBe(false);
});

import { memo, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BatchManagePanelHost } from './BatchManagePanelHost';
import { SkillToWorkflowHost } from './SkillToWorkflowHost';
import { SaveToMaterialLibraryHost } from './materialLibrary/SaveToMaterialLibraryHost';
import {
    MountWhen,
    LazyDirector3DWorkbench,
    LazyPrevisStageEditor,
    LazyThreeDOverlayHost,
    LazyCategorizedExportModal,
    LazySettingsPanel,
    LazyConsolePanel,
    LazyAiRoleLibraryFullscreen,
    LazyCreateCharacterModal,
    LazyCreateKlingSubjectModal,
    schedulePrefetchSettingsStoragePanels,
    schedulePrefetchBatchManageModal,
} from './lazyDeferredUi';
import { AppCanvasContextMenus } from './AppCanvasContextMenus';
import type { AppModalStackProps } from './overlays/toAppModalStackBindings';
import { toAppCanvasContextMenusProps } from './overlays/toAppModalStackBindings';
import { SeedanceVideoUrlFallbackHost } from '../components/UI/SeedanceVideoUrlFallbackHost';
import {
    useSettingsOpen,
    closeSettingsPanel,
} from '../utils/settingsStorageModalStore';
import {
    useConsolePanelOpen,
    closeConsolePanel,
} from '../utils/consolePanelStore';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../config/materialLibrary';
import { backToMaterialLibrary } from './materialLibrary/materialLibraryNavigation';
import { useStudioContentTheme } from './studioShell/studioContentTheme';
import { isStudioShellActive } from './studioShell/studioShellStore';

function AppModalStackComponent(props: AppModalStackProps) {
    const {
        isDark,
        nodes,
        closeDirector3D,
        director3DInitialScene,
        handleDirector3DSceneChange,
        director3DOpen,
        view,
        selectedNodeIds,
        setNodes,
        setConnections,
        history,
        setHistory,
        setLightboxItem,
        setLightboxOpen,
        toastError,
        toastSuccess,
        skillWorkflowSession,
        apiConfigs,
        chatModel,
        chatPlatformGroup,
        globalApiKey,
        handleSkillToWorkflowCreate,
        createCharacterOpen,
        setCreateCharacterOpen,
        setCharacterLibrary,
        createKlingSubjectOpen,
        setCreateKlingSubjectOpen,
        setChatModel,
        setKlingSubjectLibrary,
        klingSubjectLibrary,
        handleDirector3DScreenshotToCanvas,
        globalBaseUrl,
        activeEndpoint,
        apiTestProgress,
        apiStatus,
        showBaseUrl,
        isModelHiddenInList,
        setModelHiddenInList,
        clearHiddenModelsInList,
        showHiddenModelsInGenNodes,
        setShowHiddenModelsInGenNodes,
        setGlobalApiKey,
        setGlobalBaseUrl,
        applyGlobalBaseUrlFromPicker,
        jimengSuperResUrl,
        jimengSuperResApiKey,
        setJimengSuperResUrl,
        setJimengSuperResApiKey,
        onTestJimengSuperResConnection,
        updateConfig,
        updateConfigs,
        testApiConnection,
        switchEndpoint,
        getEndpoints,
        filterModels,
        categorizedExportOpen,
        projectImportDocument,
        setCategorizedExportOpen,
        connections,
        groups,
        canvasTextBoxes,
        canvasDoodleStrokes,
        projectName,
        chatSessions,
        characterLibrary,
        viewportSize,
        setChatSessions,
        setGroups,
        setView,
        setProjectName,
        setCanvasTextBoxes,
        setCanvasDoodleStrokes,
        aiRoleLibraryOpen,
        setAiRoleLibraryOpen,
        aiRoleLibrary,
        refreshMaterialLibraryAndSyncRoles,
        materialLibrary,
        handleApplyAiRoleToCanvas,
        saveToMaterialLibraryOpen,
        setSaveToMaterialLibraryOpen,
        closeSaveToMaterialLibraryModal,
        handleConfirmSaveToMaterialLibrary,
    } = props;
    const settingsOpen = useSettingsOpen();
    const settingsTheme = useStudioContentTheme();
    const [settingsHeld, setSettingsHeld] = useState(false);
    useEffect(() => {
        if (settingsOpen) setSettingsHeld(true);
    }, [settingsOpen]);
    const consolePanelOpen = useConsolePanelOpen();
    const [resourceViewport, setResourceViewport] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (aiRoleLibraryOpen) {
            setResourceViewport(props.canvasRef.current?.closest<HTMLElement>('.app-canvas-viewport') ?? null);
        }
    }, [aiRoleLibraryOpen, props.canvasRef]);

    useEffect(() => {
        schedulePrefetchSettingsStoragePanels();
        schedulePrefetchBatchManageModal();
    }, []);

    return (
        <>
            <AppCanvasContextMenus {...toAppCanvasContextMenusProps(props)} />

            <BatchManagePanelHost
                documentSession={props.documentSession} isDark={isDark} history={history} nodes={nodes}
                setHistory={setHistory} setLightboxItem={setLightboxItem} setLightboxOpen={setLightboxOpen}
                toastSuccess={toastSuccess} toastError={toastError}
                onSendHistoryItemsToCanvas={props.onSendHistoryItemsToCanvas}
            />

            <SkillToWorkflowHost
                session={skillWorkflowSession}
                isDark={isDark}
                apiConfigs={apiConfigs}
                chatModel={chatModel}
                globalApiKey={globalApiKey}
                onCreateWorkflow={handleSkillToWorkflowCreate}
                onError={toastError}
            />

            <MountWhen show={createCharacterOpen}>
                <LazyCreateCharacterModal
                    isOpen={createCharacterOpen}
                    onClose={() => setCreateCharacterOpen(false)}
                    isDark={isDark}
                    history={history}
                    apiConfigs={apiConfigs}
                    globalApiKey={globalApiKey}
                    onSetCharacterLibrary={setCharacterLibrary}
                />
            </MountWhen>

            <MountWhen show={createKlingSubjectOpen}>
                <LazyCreateKlingSubjectModal
                    isOpen={createKlingSubjectOpen}
                    onClose={() => setCreateKlingSubjectOpen(false)}
                    isDark={isDark}
                    history={history}
                    apiConfigs={apiConfigs}
                    globalApiKey={globalApiKey}
                    chatModel={chatModel}
                    onSetChatModel={setChatModel}
                    onSetKlingSubjectLibrary={setKlingSubjectLibrary}
                    klingSubjectLibrary={klingSubjectLibrary}
                    onShowToast={(type, message) => {
                        if (type === 'success') toastSuccess(message);
                        else if (type === 'error') toastError(message);
                        else if (type === 'warning') toastError(message);
                        else if (type === 'info') toastSuccess(message);
                    }}
                />
            </MountWhen>

            <SeedanceVideoUrlFallbackHost isDark={isDark} />

            <MountWhen show={director3DOpen}>
                <LazyDirector3DWorkbench
                    isOpen={director3DOpen}
                    onClose={closeDirector3D}
                    initialScene={director3DInitialScene}
                    initialSmartBuild={props.director3DSmartBuild}
                    apiConfigs={apiConfigs}
                    chatModel={chatModel}
                    globalApiKey={globalApiKey}
                    onSceneChange={handleDirector3DSceneChange}
                    onSendScreenshotToCanvas={handleDirector3DScreenshotToCanvas}
                    onSendMediaToCanvas={props.handleDirector3DMediaToCanvas}
                />
            </MountWhen>

            <MountWhen show={Boolean(props.previsStage?.open)}>
                {props.previsStage ? (
                    <LazyPrevisStageEditor
                        isOpen={props.previsStage.open}
                        title={props.previsStage.title}
                        initialDocument={props.previsStage.initialDocument}
                        apiConfigs={apiConfigs}
                        chatModel={chatModel}
                        globalApiKey={globalApiKey}
                        onClose={props.previsStage.onClose}
                        onRename={props.previsStage.onRename}
                        onDocumentChange={props.previsStage.onDocumentChange}
                        onSendImageToCanvas={props.previsStage.onSendImageToCanvas}
                        onSendMediaToCanvas={props.previsStage.onSendMediaToCanvas}
                    />
                ) : null}
            </MountWhen>

            <LazyThreeDOverlayHost
                nodes={nodes}
                setNodes={setNodes}
                generateId={props.generateId}
                notifyCanvas={(message, kind) => {
                    if (kind === 'success') toastSuccess(message);
                    else toastError(message);
                }}
            />

            <MountWhen show={consolePanelOpen}>
                <LazyConsolePanel isOpen={consolePanelOpen} onClose={closeConsolePanel} isDark={isDark} />
            </MountWhen>

            {settingsHeld || settingsOpen ? (
                <Suspense fallback={null}>
                <LazySettingsPanel
                    isOpen={settingsOpen}
                    onClose={closeSettingsPanel}
                    agentModel={chatModel}
                    agentGroup={chatPlatformGroup}
                    isDark={isStudioShellActive() ? settingsTheme.isDark : isDark}
                    history={history}
                    apiConfigs={apiConfigs}
                    globalApiKey={globalApiKey}
                    globalBaseUrl={globalBaseUrl}
                    activeEndpoint={activeEndpoint}
                    apiTestProgress={apiTestProgress}
                    apiStatus={apiStatus}
                    showBaseUrl={showBaseUrl}
                    isModelHiddenInList={isModelHiddenInList}
                    onSetModelHiddenInList={setModelHiddenInList}
                    onClearUncommonModels={clearHiddenModelsInList}
                    showHiddenModelsInGenNodes={showHiddenModelsInGenNodes}
                    onSetShowHiddenModelsInGenNodes={setShowHiddenModelsInGenNodes}
                    onSetGlobalApiKey={setGlobalApiKey}
                    onSetGlobalBaseUrl={setGlobalBaseUrl}
                    onApplyGlobalBaseUrlFromPicker={applyGlobalBaseUrlFromPicker}
                    jimengSuperResUrl={jimengSuperResUrl}
                    jimengSuperResApiKey={jimengSuperResApiKey}
                    onSetJimengSuperResUrl={setJimengSuperResUrl}
                    onSetJimengSuperResApiKey={setJimengSuperResApiKey}
                    onTestJimengSuperResConnection={onTestJimengSuperResConnection}
                    onUpdateConfig={updateConfig}
                    onUpdateConfigs={updateConfigs}
                    onTestApiConnection={testApiConnection}
                    onSwitchEndpoint={switchEndpoint}
                    getEndpoints={getEndpoints}
                    filterModels={(items) => filterModels(items ?? [])}
                />
                </Suspense>
            ) : null}

            <MountWhen show={categorizedExportOpen}>
                <LazyCategorizedExportModal
                    importDocument={projectImportDocument}
                    isOpen={categorizedExportOpen}
                    onClose={() => setCategorizedExportOpen(false)}
                    isDark={isDark}
                    nodes={nodes}
                    connections={connections}
                    groups={groups}
                    canvasTextBoxes={canvasTextBoxes}
                    canvasDoodleStrokes={canvasDoodleStrokes}
                    projectName={projectName}
                    history={history}
                    selectedNodeIds={selectedNodeIds}
                    chatSessions={chatSessions}
                    characterLibrary={characterLibrary}
                    view={view}
                    viewportSize={viewportSize}
                    setNodes={setNodes}
                    setConnections={setConnections}
                    setHistory={setHistory}
                    setChatSessions={setChatSessions}
                    setCharacterLibrary={setCharacterLibrary}
                    setGroups={setGroups}
                    setView={setView}
                    setProjectName={setProjectName as never}
                    setCanvasTextBoxes={setCanvasTextBoxes}
                    setCanvasDoodleStrokes={setCanvasDoodleStrokes}
                />
            </MountWhen>

            {resourceViewport && createPortal(<MountWhen show={aiRoleLibraryOpen}>
                <LazyAiRoleLibraryFullscreen
                    isOpen={aiRoleLibraryOpen}
                    isDark={isDark}
                    roles={aiRoleLibrary.roles}
                    categories={aiRoleLibrary.categories}
                    filterOptions={aiRoleLibrary.filterOptions}
                    collapsedCategoryIds={aiRoleLibrary.collapsedCategoryIds}
                    imageAssets={aiRoleLibrary.imageAssets}
                    loading={aiRoleLibrary.loading}
                    saving={aiRoleLibrary.saving}
                    error={aiRoleLibrary.error}
                    onClose={() => setAiRoleLibraryOpen(false)}
                    onBackToMaterialLibrary={backToMaterialLibrary}
                    onRefresh={async () => {
                        await refreshMaterialLibraryAndSyncRoles();
                        await aiRoleLibrary.refresh();
                    }}
                    onCreateFromImportedImages={async () => {
                        try {
                            await aiRoleLibrary.createRoleFromImportedImages();
                            toastSuccess('已新建资源');
                        } catch (e) {
                            toastError((e as Error)?.message || '导入失败');
                        }
                    }}
                    onCreateFromExistingAssets={(assets) => {
                        aiRoleLibrary.createRoleFromExistingAssets(assets);
                        toastSuccess('已创建资源');
                    }}
                    onUpdateRole={async (id, patch) => {
                        try {
                            await aiRoleLibrary.updateRole(id, patch);
                        } catch (e) {
                            toastError((e as Error)?.message || '保存失败，素材文件未能重命名');
                            throw e;
                        }
                    }}
                    onDeleteRole={aiRoleLibrary.deleteRole}
                    onUpdateCategories={aiRoleLibrary.updateCategories}
                    onUpdateFilterOptions={aiRoleLibrary.updateFilterOptions}
                    onUpdateCollapsedCategoryIds={aiRoleLibrary.updateCollapsedCategoryIds}
                    getAssetPreviewUrl={async (ref) => {
                        const asset = (materialLibrary.allFolders as MaterialLibraryFolder[])
                            .flatMap((f) => f.assets)
                            .find((a: MaterialLibraryAsset) => a.path === ref.path);
                        if (!asset) return aiRoleLibrary.getAssetPreviewUrl(ref);
                        const { resolveMaterialLibraryThumbPreviewUrl } = await import(
                            '../utils/materialLibraryCanvasResolve'
                        );
                        return resolveMaterialLibraryThumbPreviewUrl(asset);
                    }}
                    getAssetOriginalPreviewUrl={async (ref) => {
                        const asset = (materialLibrary.allFolders as MaterialLibraryFolder[])
                            .flatMap((f) => f.assets)
                            .find((a: MaterialLibraryAsset) => a.path === ref.path);
                        if (!asset) return aiRoleLibrary.getAssetPreviewUrl(ref);
                        const { resolveMaterialLibraryOriginalPreviewUrl } = await import(
                            '../utils/materialLibraryCanvasResolve'
                        );
                        return resolveMaterialLibraryOriginalPreviewUrl(asset);
                    }}
                    getAssetPreviewFallbackUrl={async (ref) => {
                        const cached = materialLibrary.getPreviewFallbackUrl(ref.path);
                        if (cached) return cached;
                        const asset = (materialLibrary.allFolders as MaterialLibraryFolder[])
                            .flatMap((f) => f.assets)
                            .find((a: MaterialLibraryAsset) => a.path === ref.path);
                        if (!asset) return null;
                        const { getMaterialLibraryRemoteOriginalUrl } = await import(
                            '../utils/materialLibraryCanvasResolve'
                        );
                        return getMaterialLibraryRemoteOriginalUrl(asset);
                    }}
                    getMaterialAssetPreviewUrl={async (a) => {
                        const { resolveMaterialLibraryThumbPreviewUrl } = await import(
                            '../utils/materialLibraryCanvasResolve'
                        );
                        return resolveMaterialLibraryThumbPreviewUrl(a);
                    }}
                    getMaterialAssetPreviewFallbackUrl={async (a) => {
                        const cached = materialLibrary.getPreviewFallbackUrl(a.path);
                        if (cached) return cached;
                        const { getMaterialLibraryRemoteOriginalUrl } = await import(
                            '../utils/materialLibraryCanvasResolve'
                        );
                        return getMaterialLibraryRemoteOriginalUrl(a);
                    }}
                    onApplyToCanvas={handleApplyAiRoleToCanvas}
                    onSaved={() => toastSuccess('已保存')}
                    renameCategoryById={aiRoleLibrary.renameCategoryById}
                    addCategoryChildById={aiRoleLibrary.addCategoryChildById}
                    addCategoryEra={aiRoleLibrary.addCategoryEra}
                    deleteCategoryById={aiRoleLibrary.deleteCategoryById}
                    renameFilterOptionValue={aiRoleLibrary.renameFilterOptionValue}
                    removeFilterOptionValue={aiRoleLibrary.removeFilterOptionValue}
                    addFilterDimension={aiRoleLibrary.addFilterDimension}
                />
            </MountWhen>, resourceViewport)}

            <SaveToMaterialLibraryHost open={saveToMaterialLibraryOpen} isDark={isDark}
                library={materialLibrary} onClose={closeSaveToMaterialLibraryModal}
                onConfirm={handleConfirmSaveToMaterialLibrary}
            />
        </>
    );
}

/** App 根有大量画布状态；未变化的弹窗 props 不应跟随每次根更新重新执行。 */
export const AppModalStack = memo(AppModalStackComponent);

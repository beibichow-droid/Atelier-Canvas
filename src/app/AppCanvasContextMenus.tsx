import { lazy, memo, Suspense, useEffect, useState } from 'react';
import { CanvasContextMenu, FrameContextMenu, PreviewContextMenu, HistoryContextMenu, InputImageContextMenu } from '../components/menus';
import { MountWhen, LazyNodeCustomizationModal } from './lazyDeferredUi';
import type { AppCanvasContextMenusProps } from './overlays/toAppModalStackBindings';
import type { CanvasTransferContent } from './projectPersistence/canvasTransfer';
import { cloneJsonCompatible } from './projectPersistence/cloneProjectSnapshot';
import { getStudioActiveCanvasId } from './studioShell/studioShellStore';
import { studioActivitySnapshot } from './studioShell/studioActivity';
import { STUDIO_PROJECTS_CHANGED_EVENT } from './studioShell/studioProjectTreeStore';
import { memoryFeedbackResult, type MemoryFeedbackResult } from './projectMemory/projectMemoryFeedback';
import { formatImageBytes, type ImageProcessRequest } from '../features/imageProcess/imageProcess';

const SendToCanvasModal = lazy(() => import('../components/modals/SendToCanvasModal'));
const MemoryFeedbackDialog = lazy(() => import('./projectMemory/ProjectMemoryFeedbackDialog'));
const ImageProcessDialog = lazy(() => import('../features/imageProcess/ImageProcessDialog'));

/**
 * Viewport overlay context menus + node-type customization.
 * Lives next to AppModalStack, not inside CanvasWorldStack.
 */
function AppCanvasContextMenusComponent({
    documentSession,
    contextMenu,
    setContextMenu,
    isDark,
    addNode,
    nodes,
    cancelConnectingWireState,
    commonCreateMenuTypeIds,
    setActiveTool,
    openDirector3DDetached,
    setCommonCreateMenuTypeIds,
    previewContextMenu,
    setPreviewContextMenu,
    setCroppingNodeId,
    view,
    canvasPortalEl,
    selectedNodeIds,
    setChatFiles,
    setIsChatOpen,
    setNodes,
    setConnections,
    generateId,
    splitImageToShots,
    runExpandImage,
    visibleImageConfigs,
    expandImageConfigs,
    history,
    setHistory,
    setLightboxItem,
    setLightboxOpen,
    toastError,
    toastSuccess,
    openSaveToMaterialLibrary,
    inputImageContextMenu,
    setInputImageContextMenu,
    historyContextMenu,
    setHistoryContextMenu,
    activeShot,
    canvasRef,
    updateShot,
    frameContextMenu,
    setFrameContextMenu,
    updateNode,
}: AppCanvasContextMenusProps) {
    const [nodeCustomizationOpen, setNodeCustomizationOpen] = useState(false);
    const [imageProcess, setImageProcess] = useState<{ request: ImageProcessRequest; isCurrent: () => boolean } | null>(null);
    const openImageProcess = (request: ImageProcessRequest) => {
        const lease = documentSession?.lease();
        if (lease && !lease.isCurrent()) { toastError('画布尚未就绪，请稍后重试'); return; }
        setImageProcess({ request, isCurrent: lease?.isCurrent ?? (() => true) });
    };
    useEffect(() => documentSession?.subscribe(() => setImageProcess(null)), [documentSession]);
    const [feedback, setFeedback] = useState<{ result: MemoryFeedbackResult; isCurrent: () => boolean } | null>(null);
    const openFeedback = (input: Omit<Parameters<typeof memoryFeedbackResult>[0], 'projectId'>) => {
        const lease = documentSession?.lease();
        if (lease && !lease.isCurrent()) { toastError('画布尚未就绪，请稍后重试'); return; }
        const result = memoryFeedbackResult({ ...input, projectId: lease?.projectId ?? getStudioActiveCanvasId() });
        if (result) setFeedback({ result, isCurrent: lease?.isCurrent ?? (() => true) });
    };
    useEffect(() => documentSession?.subscribe(() => setFeedback(null)), [documentSession]);
    const [transfer, setTransfer] = useState<{
        content: CanvasTransferContent; sourceId: string | null; isCurrent: () => boolean;
    } | null>(null);
    const openCanvasTransfer = (content: CanvasTransferContent) => {
        const lease = documentSession?.lease();
        if (lease && !lease.isCurrent()) { toastError('画布尚未就绪，请稍后重试'); return; }
        setTransfer({ content: cloneJsonCompatible(content), sourceId: lease?.projectId ?? getStudioActiveCanvasId(), isCurrent: lease?.isCurrent ?? (() => true) });
    };
    useEffect(() => documentSession?.subscribe(() => setTransfer(null)), [documentSession]);

    return (
        <>
            {imageProcess && <Suspense fallback={null}><ImageProcessDialog
                request={imageProcess.request} isDark={isDark} isCurrent={imageProcess.isCurrent}
                onClose={() => setImageProcess(current => current === imageProcess ? null : current)}
                onComplete={result => {
                    if (!imageProcess.isCurrent()) return;
                    const { width: w, height: h } = result;
                    const scale = Math.max(Math.min(1, 260 / Math.max(w, h)), 80 / Math.min(w, h));
                    const node = {
                        id: generateId(), type: 'input-image' as const, ...imageProcess.request.position,
                        width: Math.round(w * scale), height: Math.round(h * scale), content: result.url, prompt: '',
                        nodeName: `${imageProcess.request.name.replace(/\.(png|jpe?g|webp)$/i, '')}_缩图.${result.format === 'jpeg' ? 'jpg' : result.format}`,
                        settings: { hasCustomSize: true, imageSize: `${w}×${h}`, dimensions: { w, h } },
                    };
                    setNodes(prev => imageProcess.isCurrent() ? [...prev, node] : prev);
                    toastSuccess(`图片处理完成：${w} × ${h} · ${formatImageBytes(result.bytes)}，已添加到画布`);
                }}
            /></Suspense>}
            {feedback && <Suspense fallback={null}><MemoryFeedbackDialog result={feedback.result} isCurrent={feedback.isCurrent} onClose={() => setFeedback(null)} onSaved={() => toastSuccess('经验已保存，将在相关创作中使用')} /></Suspense>}
            {transfer && <Suspense fallback={null}><SendToCanvasModal
                isDark={isDark} content={transfer.content} sourceId={transfer.sourceId}
                assertCanWrite={targetId => {
                    if (!transfer.isCurrent() || targetId === getStudioActiveCanvasId()) throw new Error('画布已切换，请重新选择发送目标');
                    if (studioActivitySnapshot().canvas.has(targetId)) throw new Error('目标画布正在执行任务，请等待完成后再发送');
                }}
                onClose={() => setTransfer(current => current === transfer ? null : current)}
                onSuccess={message => { window.dispatchEvent(new Event(STUDIO_PROJECTS_CHANGED_EVENT)); toastSuccess(message); }}
            /></Suspense>}
            <CanvasContextMenu
                contextMenu={contextMenu}
                setContextMenu={setContextMenu}
                isDark={isDark}
                view={view}
                addNode={addNode}
                nodes={nodes}
                compactMenuTypeOrder={commonCreateMenuTypeIds}
                onDismissConnectionWire={cancelConnectingWireState}
                onOpenDirector3D={() => {
                    setActiveTool('select');
                    openDirector3DDetached();
                }}
                onOpenNodeCustomization={() => {
                    setContextMenu((prev: any) => ({ ...prev, visible: false }));
                    cancelConnectingWireState?.();
                    setNodeCustomizationOpen(true);
                }}
            />
            <MountWhen show={nodeCustomizationOpen}>
                <LazyNodeCustomizationModal
                    isOpen={nodeCustomizationOpen}
                    onClose={() => setNodeCustomizationOpen(false)}
                    isDark={isDark}
                    commonNodeTypeIds={commonCreateMenuTypeIds}
                    onSaved={(ids) => setCommonCreateMenuTypeIds(ids)}
                />
            </MountWhen>

            <PreviewContextMenu
                onProcessImage={openImageProcess}
                onRememberResult={item => openFeedback({ url: item.url, node: item.sourceNode, assetId: item._assetId,
                    history: history.find(entry => entry.status === 'completed' && [entry.url, entry.originalUrl, ...(entry.mjImages ?? [])].includes(item.url)) })}
                documentSession={documentSession}
                previewContextMenu={previewContextMenu}
                setPreviewContextMenu={setPreviewContextMenu}
                setCroppingNodeId={setCroppingNodeId}
                isDark={isDark}
                nodes={nodes}
                view={view}
                canvasPortalEl={canvasPortalEl}
                selectedNodeIds={selectedNodeIds}
                setChatFiles={setChatFiles}
                setIsChatOpen={setIsChatOpen}
                setNodes={setNodes}
                setConnections={setConnections}
                generateId={generateId}
                splitImageToShots={splitImageToShots}
                runExpandImage={runExpandImage}
                imageConfigs={expandImageConfigs?.length ? expandImageConfigs : visibleImageConfigs}
                history={history}
                setHistory={setHistory}
                setLightboxItem={setLightboxItem as never}
                setLightboxOpen={setLightboxOpen}
                toastError={toastError}
                toastSuccess={toastSuccess}
                onSaveToMaterialLibrary={openSaveToMaterialLibrary}
                onSendToOtherCanvas={openCanvasTransfer}
            />

            <InputImageContextMenu
                onProcessImage={openImageProcess}
                inputImageContextMenu={inputImageContextMenu}
                setInputImageContextMenu={setInputImageContextMenu}
                setCroppingNodeId={setCroppingNodeId}
                isDark={isDark}
                nodes={nodes}
                selectedNodeIds={selectedNodeIds}
                setChatFiles={setChatFiles}
                setIsChatOpen={setIsChatOpen}
                view={view}
                canvasPortalEl={canvasPortalEl}
                setNodes={setNodes}
                setConnections={setConnections}
                generateId={generateId}
                splitImageToShots={splitImageToShots}
                setHistory={setHistory}
                setLightboxItem={setLightboxItem as never}
                setLightboxOpen={setLightboxOpen}
                toastError={toastError}
                toastSuccess={toastSuccess}
                onSaveToMaterialLibrary={openSaveToMaterialLibrary}
                onSendToOtherCanvas={openCanvasTransfer}
            />

            <HistoryContextMenu
                onRememberResult={item => {
                    const index = item.selectedMjImageIndex;
                    openFeedback({ url: index !== undefined ? item.mjImages?.[index] || item.url : item.url,
                        history: item, node: nodes.find(node => node.id === item.sourceNodeId),
                        assetId: index !== undefined ? item._mjAssetIds?.[index] : item._assetId });
                }}
                historyContextMenu={historyContextMenu}
                setHistoryContextMenu={setHistoryContextMenu}
                isDark={isDark}
                nodes={nodes}
                view={view}
                activeShot={activeShot}
                canvasRef={canvasRef as never}
                setChatFiles={setChatFiles}
                setIsChatOpen={setIsChatOpen}
                setNodes={setNodes}
                updateShot={updateShot}
                generateId={generateId}
                splitImageToShots={splitImageToShots}
                toastSuccess={toastSuccess}
                toastError={toastError}
                onSaveToMaterialLibrary={openSaveToMaterialLibrary}
            />

            <FrameContextMenu
                frameContextMenu={frameContextMenu}
                setFrameContextMenu={setFrameContextMenu}
                isDark={isDark}
                nodes={nodes}
                view={view}
                canvasRef={canvasRef as never}
                setChatFiles={setChatFiles}
                setIsChatOpen={setIsChatOpen}
                setNodes={setNodes}
                updateNode={updateNode}
                generateId={generateId}
            />
        </>
    );
}

export const AppCanvasContextMenus = memo(AppCanvasContextMenusComponent);

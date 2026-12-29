import React from 'react';
import type { NodeContentGroupProps } from './types';
import { nodeGroupShellSources } from './nodeGroupShellSources';

import { InputImageNodeRouter } from '../inputImage/InputImageNodeRouter';
import { CanvasPreviewThumb } from '../CanvasPreviewThumb';
import TextNode from '../TextNode';
import PreviewNodeInline from '../PreviewNodeInline';
import { CanvasGenMediaThumb } from '../CanvasGenMediaThumb';
import { GenImageVideoNodeRouter } from '../genImageVideo/GenImageVideoNodeRouter';
import { isCompactGenNode } from '../genImageVideo/isCompactGenNode';
import { shouldUseCanvasLightThumb } from '../../../utils/canvasLightThumbPolicy';
import { getIsGenPromptPanelOpen } from '../../../utils/genPromptPanelOpenStore';
import { notifyPreviewEventForLease } from '../../../app/generation/generationCanvasEffects';
import { useFloatingToolbarPresence } from '../../../app/canvasNodes/useFloatingToolbarPresence';

function GenMediaFullShell({
    light,
    selected,
    children,
}: {
    light: boolean;
    selected: boolean;
    children: React.ReactNode;
}) {
    const keepAfterDeselect = useFloatingToolbarPresence(selected && !light);
    const exiting = light && !selected && keepAfterDeselect;
    if (light && !exiting) return null;
    return (
        <div
            className={`${exiting ? 'pointer-events-none absolute inset-0' : 'relative'} z-[1] h-full w-full`}
            data-gen-full-exiting={exiting ? '' : undefined}
        >
            {children}
        </div>
    );
}

export function CoreNodesGroup({ props, contentServices, displayQuality }: NodeContentGroupProps) {
    const { node } = props;
    const { presentation, interaction } = nodeGroupShellSources(contentServices);
    const { document } = contentServices;
    const lightThumbFocusOptions = {
        selectedNodeIds: interaction.selectedNodeIds,
        genPromptPanelOpen: getIsGenPromptPanelOpen(node.id),
    };
    const useLightThumb = (n: {
        id: string;
        type: string;
        isGenerating?: boolean;
        settings?: Record<string, unknown>;
        previewMjImages?: unknown[];
    }) =>
        shouldUseCanvasLightThumb(
            displayQuality,
            n,
            interaction.selectedNodeId,
            props.boxSelectLightShell,
            props.focusEditActiveSourceNodeId,
            lightThumbFocusOptions,
        );
    switch (node.type) {
        case 'input-image': {
            // 低画质 / 平移 / 远景：轻壳；完整壳 lazy 加载 InputImageNode（见 InputImageNodeRouter）
            return (
                <InputImageNodeRouter
                    documentSession={document.documentSession}
                    node={node}
                    selectedNodeId={interaction.selectedNodeId}
                    boxSelectLightShell={props.boxSelectLightShell}
                    focusEditActiveSourceNodeId={props.focusEditActiveSourceNodeId}
                    selectedNodeIds={interaction.selectedNodeIds}
                    hideAllInputImagePreviews={props.hideAllInputImagePreviews}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    viewZoom={presentation.view.zoom}
                    view={presentation.view}
                    canvasRef={props.canvasRef}
                    canvasPortalRef={props.canvasPortalRef}
                    renderQuality={displayQuality}
                    mediaContentInView={props.mediaContentInView}
                    setInputImageContextMenu={props.setInputImageContextMenu}
                    isCompactMode={props.isCompactMode}
                    isCompactUiMode={props.isCompactUiMode}
                    onCompactModeImageClick={props.onCompactModeImageClick}
                    nodeDirtyVersion={props.nodeDirtyVersion}
                    setLightboxItem={(item) => {
                        console.log('[NodeContent] Received lightbox item from InputImageNode:', item);
                        console.log('[NodeContent] props.setLightboxItem type:', typeof props.setLightboxItem);
                        if (item && item.url) {
                            const lightboxData = {
                                id: node.id,
                                type: item.type,
                                url: item.url,
                                originalUrl: item.originalUrl || item.url,
                                _assetId:
                                    (item as { _assetId?: string })._assetId ||
                                    (node.settings as { _localCacheAssetId?: string; _contentAssetId?: string; _assetId?: string } | undefined)?._localCacheAssetId ||
                                    (node.settings as { _localCacheAssetId?: string; _contentAssetId?: string; _assetId?: string } | undefined)?._contentAssetId ||
                                    (node.settings as { _localCacheAssetId?: string; _contentAssetId?: string; _assetId?: string } | undefined)?._assetId ||
                                    (node as { _contentAssetId?: string })._contentAssetId,
                                preferDisplayUrls: (item as { preferDisplayUrls?: boolean }).preferDisplayUrls,
                                _ossRemoteUrl: (item as { _ossRemoteUrl?: string })._ossRemoteUrl,
                                _globalOssUrlOnly: (item as { _globalOssUrlOnly?: boolean })._globalOssUrlOnly,
                                ossUploaded: (item as { ossUploaded?: boolean }).ossUploaded,
                                prompt: node.prompt || '',
                                title: item.title
                            };
                            console.log('[NodeContent] Setting lightbox with data:', lightboxData);
                            console.log('[NodeContent] Calling props.setLightboxItem...');
                            try {
                                props.setLightboxItem(lightboxData as any);
                                console.log('[NodeContent] props.setLightboxItem called successfully');
                            } catch (error) {
                                console.error('[NodeContent] Error calling props.setLightboxItem:', error);
                            }
                        } else {
                            console.warn('[NodeContent] Invalid lightbox item:', item);
                            props.setLightboxItem(null);
                        }
                    }}
                    setLightboxOpen={props.setLightboxOpen}
                    nodes={document.nodes}
                    connections={document.connections}
                    setNodes={document.setNodes}
                    setConnections={document.setConnections}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    generateId={document.generateId}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    setHistory={document.setHistory}
                    resolveMaterialLibraryDrop={props.resolveMaterialLibraryDrop}
                    runEditImage={props.runEditImage}
                    runExpandImage={props.runExpandImage}
                    setCroppingNodeId={props.setCroppingNodeId}
                    visibleImageConfigs={props.visibleImageConfigs}
                    expandImageConfigs={props.expandImageConfigs}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedInputItems={props.getConnectedInputItems}
                    materialLibraryTree={props.materialLibraryTree}
                    getMaterialLibraryPreviewUrl={props.getMaterialLibraryPreviewUrl}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                    onDownloadSelected={props.onDownloadSelected}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId}
                />
            );
        }

        case 'text-node': {
            return (
                <TextNode
                    node={node}
                    selectedNodeId={interaction.selectedNodeId}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    connections={document.connections}
                    nodes={document.nodes}
                    setConnections={document.setConnections}
                    setNodes={document.setNodes}
                    materialLibraryTree={props.materialLibraryTree}
                    getMaterialLibraryPreviewUrl={props.getMaterialLibraryPreviewUrl}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getOrderedInputItems={props.getOrderedInputItems}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                    view={presentation.view}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId}
                />
            );
        }

        case 'gen-image':
        case 'gen-video': {
            const light = useLightThumb(node);
            return (
                <div className="relative h-full w-full">
                    <div className={light ? 'h-full w-full' : 'pointer-events-none absolute inset-0 z-0 overflow-hidden'}>
                        <CanvasGenMediaThumb
                            node={node}
                            isDark={presentation.isDark}
                            setNodes={document.setNodes}
                            boxSelectLightShell={props.boxSelectLightShell}
                            backgroundOnly={!light && isCompactGenNode(node)}
                            enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                            enableHoverPlayback={light}
                        />
                    </div>
                    <GenMediaFullShell light={light} selected={interaction.selectedNodeId === node.id}>
                <GenImageVideoNodeRouter
                    documentSession={document.documentSession}
                    node={node}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    nodes={document.nodes}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    deleteNode={document.deleteNode}
                    apiConfigs={props.genNodeApiConfigs ?? props.apiConfigs}
                    expandImageConfigs={props.expandImageConfigs}
                    isModelHiddenInList={props.isModelHiddenInList}
                    apiStatus={props.apiStatus as any}
                    globalApiKey={props.globalApiKey}
                    generationTimers={props.generationTimers as any}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedInputItems={props.getConnectedInputItems}
                    getConnectedImageForInput={props.getConnectedImageForInput}
                    getConnectedDirectorNodes={props.getConnectedDirectorNodes}
                    connectingSource={props.connectingSource}
                    connectingTarget={props.connectingTarget}
                    connectingInputType={props.connectingInputType}
                    setConnectingSource={props.setConnectingSource}
                    setConnectingTarget={props.setConnectingTarget}
                    setConnectingInputType={props.setConnectingInputType as any}
                    setConnections={document.setConnections}
                    connections={document.connections}
                    canvasRef={props.canvasRef}
                    view={presentation.view}
                    setMousePos={props.setMousePos}
                    characterLibrary={props.characterLibrary}
                    setCharactersOpen={props.setCharactersOpen}
                    klingSubjectLibrary={props.klingSubjectLibrary}
                    setKlingSubjectsOpen={props.setKlingSubjectsOpen}
                    promptLibrary={props.promptLibrary}
                    setPromptLibrary={props.setPromptLibrary}
                    promptLibraryCollapsed={props.promptLibraryCollapsed}
                    setPromptLibraryCollapsed={props.setPromptLibraryCollapsed}
                    promptLibraryEditorOpen={props.promptLibraryEditorOpen}
                    setPromptLibraryEditorOpen={props.setPromptLibraryEditorOpen}
                    promptLibraryForm={props.promptLibraryForm}
                    setPromptLibraryForm={props.setPromptLibraryForm}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                    generate={props.generate as any}
                    generateId={document.generateId}
                    setNodes={document.setNodes}
                    nodeDirtyVersion={props.nodeDirtyVersion}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    setPreviewContextMenu={props.setPreviewContextMenu as any}
                    isCompactMode={props.isCompactMode}
                    isCompactUiMode={props.isCompactUiMode}
                    onCompactModeImageClick={props.onCompactModeImageClick}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactCanvasPickResumeSnap={props.compactCanvasPickResumeSnap}
                    focusEditPromptOpenSnap={props.focusEditPromptOpenSnap}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId ?? null}
                    storyboardCanvasPickTarget={props.storyboardCanvasPickTarget ?? null}
                    generationHistory={props.generationHistory}
                    materialLibraryTree={props.materialLibraryTree}
                    getMaterialLibraryPreviewUrl={props.getMaterialLibraryPreviewUrl}
                    getMaterialLibraryPreviewForCanvas={props.getMaterialLibraryPreviewForCanvas}
                    onGenInlineDirectorUiChange={props.onGenInlineDirectorUiChange}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    renderQuality={displayQuality}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    focusEditActive={props.focusEditActive}
                    onToggleFocusEdit={props.onToggleFocusEdit}
                    runExpandImage={props.runExpandImage}
                    runEditImage={props.runEditImage}
                    setHistory={document.setHistory}
                    setCroppingNodeId={props.setCroppingNodeId}
                    canvasPortalRef={props.canvasPortalRef}
                    onDownloadSelected={props.onDownloadSelected}
                />
                    </GenMediaFullShell>
                </div>
            );
        }

        case 'preview':
            if (useLightThumb(node)) {
                return (
                    <CanvasPreviewThumb
                        node={node}
                        isDark={presentation.isDark}
                        nodes={document.nodes}
                        connections={document.connections}
                    />
                );
            }
            return (
                <PreviewNodeInline
                    documentSession={document.documentSession}
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    setNodes={document.setNodes}
                    setPreviewContextMenu={props.setPreviewContextMenu as any}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    setChatFiles={props.setChatFiles}
                    setIsChatOpen={props.setIsChatOpen}
                    generateId={document.generateId}
                    viewZoom={presentation.view.zoom}
                    onDownload={props.onDownloadFile}
                    isDownloading={props.isDownloading}
                    downloadProgress={props.downloadProgress}
                    renderQuality={displayQuality}
                    nodes={document.nodes}
                    connections={document.connections}
                    splitImageToShots={props.splitImageToShots}
                    setConnections={document.setConnections}
                    setIsCanvasFullscreen={props.setIsCanvasFullscreen}
                    isCompactMode={props.isCompactMode}
                    isCompactUiMode={props.isCompactUiMode}
                    onCompactModeImageClick={props.onCompactModeImageClick}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    onGenerateFromUpstream={(upstreamNode) => {
                        const lease = document.documentSession?.lease();
                        if (upstreamNode.type === 'storyboard-chart-node' && props.generateChartBatch && props.getConnectedInputImages) {
                            const rawCells = (upstreamNode.settings?.cells || []) as Array<{ id: string; prompt: string; refs?: number[] }>;
                            const gridMode = (upstreamNode.settings?.gridMode as 'grid' | 'rows-cols') ?? 'grid';
                            const rows = Math.max(1, Math.min(12, (upstreamNode.settings?.rows as number) ?? 3));
                            const cols = Math.max(1, Math.min(12, (upstreamNode.settings?.cols as number) ?? 3));
                            const totalGrids = Math.max(1, Math.min(64, (upstreamNode.settings?.totalGrids as number) ?? 9));
                            const totalCells = gridMode === 'grid' ? totalGrids : rows * cols;
                            const chartArtStyle = (upstreamNode.settings?.chartArtStyle as string) ?? 'auto';
                            const stylePrefix = chartArtStyle !== 'auto' && props.chartArtStyles?.length
                                ? (props.chartArtStyles.find((s: { id: string; prompt: string }) => s.id === chartArtStyle)?.prompt || '')
                                : '';
                            const styles = props.chartArtStyles || [];
                            const cellsToGen: Array<{ id: string; prompt: string }> = [];
                            for (let i = 0; i < totalCells; i++) {
                                const c = rawCells[i] || { id: `c-${i}`, prompt: '' };
                                let prompt = (c.prompt || '').trim();
                                try {
                                    const parsed = JSON.parse(prompt);
                                    if (parsed && typeof parsed.prompt === 'string') prompt = parsed.prompt.trim();
                                } catch { /* 非 JSON，保持原样 */ }
                                if (c.refs?.length) prompt = (prompt + ' ' + c.refs.map((r: number) => `@${r}`).join(' ')).trim();
                                let basePrompt = prompt || `分镜 ${i + 1} 描述`;
                                if (styles.length > 0) {
                                    const sorted = [...styles].sort((a: { prompt?: string }, b: { prompt?: string }) => (b.prompt?.length || 0) - (a.prompt?.length || 0));
                                    for (const s of sorted) {
                                        const p = (s.prompt || '').trim();
                                        if (!p) continue;
                                        if (basePrompt === p) { basePrompt = ''; break; }
                                        if (basePrompt.startsWith(p + ', ')) { basePrompt = basePrompt.slice(p.length + 2).trim(); break; }
                                        if (basePrompt.startsWith(p + ',')) { basePrompt = basePrompt.slice(p.length + 1).trim(); break; }
                                        if (basePrompt.startsWith(p)) { basePrompt = basePrompt.slice(p.length).trim(); break; }
                                    }
                                    if (!basePrompt.trim()) basePrompt = prompt || `分镜 ${i + 1} 描述`;
                                }
                                const withStyle = stylePrefix ? `${stylePrefix}, ${basePrompt}` : basePrompt;
                                cellsToGen.push({ id: c.id || `c-${i}`, prompt: withStyle });
                            }
                            const refImages = props.getConnectedInputImages(upstreamNode.id) || [];
                            props.generateChartBatch({
                                nodeId: upstreamNode.id,
                                cells: cellsToGen,
                                model: (upstreamNode.settings?.model as string) || 'qwen-image-edit',
                                ratio: (upstreamNode.settings?.ratio as string) || 'Auto',
                                resolution: (upstreamNode.settings?.resolution as string) || '2K',
                                refImages,
                                connections: document.connections,
                                nodes: document.nodes,
                                updateNode: document.updateNode,
                                setNodes: document.setNodes,
                                setConnections: document.setConnections,
                                generateId: document.generateId,
                                gridRows: gridMode === 'grid' ? Math.ceil(totalCells / 3) : rows,
                                gridCols: gridMode === 'grid' ? 3 : cols,
                                targetPreviewId: node.id,
                            }).catch(() => {
                                notifyPreviewEventForLease(lease, node.id, 'previewGenerateFailed');
                            });
                        } else {
                            // 先写死目标预览到上游节点，保证首帧进度就显示在本预览窗口，不跳到其他窗口
                            const targetSettings = { ...(upstreamNode.settings || {}), _autoCreatedPreviewId: node.id, selectedPreviewId: node.id };
                            document.updateNode(upstreamNode.id, { settings: targetSettings });
                            requestAnimationFrame(() => {
                                notifyPreviewEventForLease(lease, node.id, 'previewGenerationStarted');
                            });
                            props.generate({
                                ...upstreamNode,
                                settings: targetSettings
                            });
                        }
                    }}
                />
            );
        default:
            return null;
    }
}

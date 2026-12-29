import React from 'react';
import type { NodeContentGroupProps } from './types';
import { nodeGroupShellSources } from './nodeGroupShellSources';

import ImageCompareNodeInline from '../ImageCompareNodeInline';
import ImageTileNodeInline from '../ImageTileNodeInline';
import { GlobalPerspectiveNodeInline } from '../GlobalPerspectiveNodeInline';
import InpaintCropNodeInline from '../InpaintCropNodeInline';
import InpaintStitchNodeInline from '../InpaintStitchNodeInline';
import LocalSaveNodeInline from '../LocalSaveNodeInline';
import { JimengSuperResNodeInline } from '../JimengSuperResNodeInline';
import { TopazUpscaleNodeInline } from '../TopazUpscaleNodeInline';
import { ImageWashNodeInline } from '../ImageWashNodeInline';
import { ImageUpscaleNodeInline } from '../ImageUpscaleNodeInline';
import { RembgNodeInline } from '../RembgNodeInline';
import { VirtualTryOnNodeInline } from '../VirtualTryOnNodeInline';
import { CanvasGenMediaThumb } from '../CanvasGenMediaThumb';
import { shouldUseCanvasLightThumb } from '../../../utils/canvasLightThumbPolicy';
import { getIsGenPromptPanelOpen } from '../../../utils/genPromptPanelOpenStore';

export function MediaEditNodesGroup({ props, contentServices, displayQuality }: NodeContentGroupProps) {
    const { node } = props;
    const { presentation, interaction } = nodeGroupShellSources(contentServices);
    const { document } = contentServices;
    switch (node.type) {
        case 'image-compare':
            return (
                <ImageCompareNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    getConnectedInputImages={props.getConnectedInputImages}
                    nodes={document.nodes}
                    connections={document.connections}
                    dataVersion={document.dataVersion}
                    nodeDirtyVersion={props.nodeDirtyVersion}
                    isCompactMode={props.isCompactMode}
                    onCompactModeImageClick={props.onCompactModeImageClick}
                    isSelected={interaction.selectedNodeId === node.id}
                    viewZoom={presentation.view?.zoom ?? 1}
                />
            );

        case 'image-tile':
            return (
                <ImageTileNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    isSelected={interaction.selectedNodeId === node.id}
                    viewZoom={presentation.view?.zoom ?? 1}
                    dataVersion={document.dataVersion}
                    onDownloadSelected={props.onDownloadSelected}
                />
            );

        case 'global-perspective':
            return (
                <GlobalPerspectiveNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedInputItems={props.getConnectedInputItems}
                    dataVersion={document.dataVersion}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId ?? null}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    onDismissCompactRefCanvasPick={props.onDismissCompactRefCanvasPick}
                    setNodes={document.setNodes}
                    generateId={document.generateId}
                    notifyCanvas={props.notifyCanvas}
                />
            );

        case 'inpaint-crop':
            return (
                <InpaintCropNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    getConnectedInputImages={props.getConnectedInputImages}
                    setNodes={document.setNodes}
                    setConnections={document.setConnections}
                    generateId={document.generateId}
                />
            );

        case 'inpaint-stitch':
            return (
                <InpaintStitchNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    getConnectedInputImages={props.getConnectedInputImages}
                    setPreviewContextMenu={props.setPreviewContextMenu}
                />
            );

        case 'jimeng-super-resolution':
            if (
                shouldUseCanvasLightThumb(
                    displayQuality,
                    node,
                    interaction.selectedNodeId,
                    props.boxSelectLightShell,
                    props.focusEditActiveSourceNodeId,
                    {
                        selectedNodeIds: interaction.selectedNodeIds,
                        genPromptPanelOpen: getIsGenPromptPanelOpen(node.id),
                    },
                )
            ) {
                return (
                    <CanvasGenMediaThumb
                        node={node}
                        isDark={presentation.isDark}
                        setNodes={document.setNodes}
                        boxSelectLightShell={props.boxSelectLightShell}
                        enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    />
                );
            }
            return (
                <JimengSuperResNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    setNodes={document.setNodes}
                    setConnections={document.setConnections}
                    getConnectedInputImages={props.getConnectedInputImages}
                    jimengSuperResUrl={props.jimengSuperResUrl}
                    jimengSuperResApiKey={props.jimengSuperResApiKey}
                    globalApiKey={props.globalApiKey}
                    generateId={document.generateId}
                    setHistory={document.setHistory}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    onDownloadSelected={props.onDownloadSelected}
                />
            );

        case 'topaz-upscale':
            if (
                shouldUseCanvasLightThumb(
                    displayQuality,
                    node,
                    interaction.selectedNodeId,
                    props.boxSelectLightShell,
                    props.focusEditActiveSourceNodeId,
                    {
                        selectedNodeIds: interaction.selectedNodeIds,
                        genPromptPanelOpen: getIsGenPromptPanelOpen(node.id),
                    },
                )
            ) {
                return (
                    <CanvasGenMediaThumb
                        node={node}
                        isDark={presentation.isDark}
                        setNodes={document.setNodes}
                        boxSelectLightShell={props.boxSelectLightShell}
                        enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    />
                );
            }
            return (
                <TopazUpscaleNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    setNodes={document.setNodes}
                    setConnections={document.setConnections}
                    getConnectedInputImages={props.getConnectedInputImages}
                    generateId={document.generateId}
                    globalApiKey={props.globalApiKey}
                    setHistory={document.setHistory}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    onDownloadSelected={props.onDownloadSelected}
                />
            );

        case 'image-wash':
            return <ImageWashNodeInline {...props} node={node} isDark={presentation.isDark}
                setNodes={document.setNodes} updateNode={document.updateNode} setHistory={document.setHistory}
                documentSession={document.documentSession} selectedNodeId={interaction.selectedNodeId} />;

        case 'image-upscale':
            return <ImageUpscaleNodeInline {...props} node={node} isDark={presentation.isDark}
                setNodes={document.setNodes} updateNode={document.updateNode} setHistory={document.setHistory}
                documentSession={document.documentSession} selectedNodeId={interaction.selectedNodeId} />;

        case 'fal-rembg':
            if (
                shouldUseCanvasLightThumb(
                    displayQuality,
                    node,
                    interaction.selectedNodeId,
                    props.boxSelectLightShell,
                    props.focusEditActiveSourceNodeId,
                    {
                        selectedNodeIds: interaction.selectedNodeIds,
                        genPromptPanelOpen: getIsGenPromptPanelOpen(node.id),
                    },
                )
            ) {
                return (
                    <CanvasGenMediaThumb
                        node={node}
                        isDark={presentation.isDark}
                        setNodes={document.setNodes}
                        boxSelectLightShell={props.boxSelectLightShell}
                        enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    />
                );
            }
            return (
                <RembgNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    setNodes={document.setNodes}
                    setConnections={document.setConnections}
                    getConnectedInputImages={props.getConnectedInputImages}
                    generateId={document.generateId}
                    globalApiKey={props.globalApiKey}
                    setHistory={document.setHistory}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    onDownloadSelected={props.onDownloadSelected}
                />
            );

        case 'virtual-try-on':
            if (
                shouldUseCanvasLightThumb(
                    displayQuality,
                    node,
                    interaction.selectedNodeId,
                    props.boxSelectLightShell,
                    props.focusEditActiveSourceNodeId,
                    {
                        selectedNodeIds: interaction.selectedNodeIds,
                        genPromptPanelOpen: getIsGenPromptPanelOpen(node.id),
                    },
                )
            ) {
                return (
                    <CanvasGenMediaThumb
                        node={node}
                        isDark={presentation.isDark}
                        setNodes={document.setNodes}
                        boxSelectLightShell={props.boxSelectLightShell}
                        enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    />
                );
            }
            return (
                <VirtualTryOnNodeInline
                    node={node}
                    nodes={document.nodes}
                    connections={document.connections}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    setNodes={document.setNodes}
                    setConnections={document.setConnections}
                    generateId={document.generateId}
                    globalApiKey={props.globalApiKey}
                    setHistory={document.setHistory}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    onDownloadSelected={props.onDownloadSelected}
                />
            );

        case 'local-save':
            return (
                <LocalSaveNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={document.updateNode}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedInputItems={props.getConnectedInputItems}
                    hasMultiImageSource={props.hasMultiImageSource}
                />
            );
        default:
            return null;
    }
}

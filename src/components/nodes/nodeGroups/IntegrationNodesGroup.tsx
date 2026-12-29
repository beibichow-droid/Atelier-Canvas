import React from 'react';
import type { NodeContentGroupProps } from './types';
import { nodeGroupShellSources } from './nodeGroupShellSources';

import { MotionControlNodeInline } from '../MotionControlNodeInline';
import { VideoRelightNodeInline } from '../VideoRelightNodeInline';
import { CameraMovementNode } from '../CameraMovementNode';
import ProfessionalCameraNode from '../ProfessionalCameraNode';
import { GenMusicNodeInline } from '../GenMusicNodeInline';
import GenSpeechNodeInline from '../GenSpeechNodeInline';
import CustomAgentNode from '../CustomAgentNode';
import { CanvasNode as CanvasNodeComponent } from '../CanvasNode';
import { RhAppNodeInline } from '../RhAppNodeInline';
import { RhComfyNodeInline } from '../RhComfyNodeInline';
import { TableEditorNodeInline } from '../TableEditorNodeInline';
import DoodleCanvasNodeInline from '../DoodleCanvasNodeInline';
import { Director3DNodeInline } from '../Director3DNodeInline';
import { PrevisStageNodeInline } from '../PrevisStageNodeInline';
import { ThreeDNodeInline } from '../ThreeDNodeInline';
import { World3DNodeInline } from '../World3DNodeInline';
import { ThreeDStudioNodeInline } from '../ThreeDStudioNodeInline';
import { CanvasGenMediaThumb } from '../CanvasGenMediaThumb';
import { shouldUseCanvasLightThumb } from '../../../utils/canvasLightThumbPolicy';
import { getIsGenPromptPanelOpen } from '../../../utils/genPromptPanelOpenStore';

export function IntegrationNodesGroup({ props, contentServices, displayQuality }: NodeContentGroupProps) {
    const { node } = props;
    const { presentation, interaction } = nodeGroupShellSources(contentServices);
    switch (node.type) {
        case 'motion-control':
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
                        setNodes={props.setNodes}
                        boxSelectLightShell={props.boxSelectLightShell}
                        enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    />
                );
            }
            return (
                <MotionControlNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    view={presentation.view}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    generate={props.generate as any}
                    generateId={props.generateId}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    apiConfigs={props.apiConfigs}
                    apiStatus={props.apiStatus as any}
                    globalApiKey={props.globalApiKey}
                    klingSubjectLibrary={props.klingSubjectLibrary}
                    setKlingSubjectsOpen={props.setKlingSubjectsOpen}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    documentSession={props.documentSession}
                />
            );

        case 'video-relight':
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
                        setNodes={props.setNodes}
                        boxSelectLightShell={props.boxSelectLightShell}
                        enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    />
                );
            }
            return (
                <VideoRelightNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    generateId={props.generateId}
                    globalApiKey={props.globalApiKey}
                    setHistory={props.setHistory}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    onGenPromptPanelUiChange={props.onGenPromptPanelUiChange}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                />
            );

        case 'camera-movement':
            return (
                <CameraMovementNode
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                />
            );

        case 'professional-camera':
            return (
                <ProfessionalCameraNode
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                />
            );

        case 'gen-music':
            return (
                <GenMusicNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    view={presentation.view}
                    updateNode={props.updateNode}
                    setHistory={props.setHistory}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    generateId={props.generateId}
                    generate={props.generate}
                    connections={props.connections}
                    nodes={props.nodes}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId}
                />
            );

        case 'gen-speech':
            return (
                <GenSpeechNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    view={presentation.view}
                    updateNode={props.updateNode}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    generate={props.generate}
                    connections={props.connections}
                    nodes={props.nodes}
                    setConnections={props.setConnections}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId}
                />
            );

        case 'custom-agent': {
            return (
                <CustomAgentNode
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    connections={props.connections}
                    nodes={props.nodes}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedInputItems={props.getConnectedInputItems}
                    getOrderedInputItems={props.getOrderedInputItems}
                    promptLibrary={props.promptLibrary}
                    setPromptLibrary={props.setPromptLibrary}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    generateId={props.generateId}
                    view={presentation.view}
                    canvasRef={props.canvasRef}
                    connectingSource={props.connectingSource}
                    connectingTarget={props.connectingTarget}
                    connectingInputType={props.connectingInputType}
                    setConnectingSource={props.setConnectingSource}
                    setConnectingTarget={props.setConnectingTarget}
                    setConnectingInputType={props.setConnectingInputType as any}
                    setMousePos={props.setMousePos}
                    getConnectedImageForInput={props.getConnectedImageForInput}
                    dataVersion={props.dataVersion}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                />
            );
        }

        case 'canvas-node':
            return (
                <CanvasNodeComponent
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    deleteNode={props.deleteNode}
                    viewZoom={presentation.view.zoom}
                    connections={props.connections}
                    nodes={props.nodes}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    generateId={props.generateId}
                    selectedNodeId={interaction.selectedNodeId}
                />
            );

        case 'rh-app':
            return (
                <RhAppNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    connections={props.connections}
                    nodes={props.nodes}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedTextForInput={props.getConnectedTextForInput}
                    dataVersion={props.dataVersion}
                    setHistory={props.setHistory}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    setConnectingTarget={props.setConnectingTarget}
                    setConnectingInputType={props.setConnectingInputType as any}
                    setConnectingSource={props.setConnectingSource}
                    connectingSource={props.connectingSource}
                    setMousePos={props.setMousePos}
                    canvasRef={props.canvasRef}
                    view={presentation.view}
                    generateId={props.generateId}
                    onSaveToRhLibrary={props.onSaveToRhLibrary}
                />
            );

        case 'table-editor-node':
            return (
                <TableEditorNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    nodes={props.nodes}
                    connections={props.connections}
                    updateNode={props.updateNode}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    dataVersion={props.dataVersion}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                />
            );

        case 'rh-comfy':
            return (
                <RhComfyNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    connections={props.connections}
                    nodes={props.nodes}
                    getConnectedInputImages={props.getConnectedInputImages}
                    dataVersion={props.dataVersion}
                    setHistory={props.setHistory}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    generateId={props.generateId}
                    onSaveWorkflowToLibrary={props.onSaveWorkflowToLibrary}
                />
            );

        case 'doodle-canvas':
            return (
                <DoodleCanvasNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    nodes={props.nodes}
                    generateId={props.generateId}
                    onDrawingChange={props.onDoodleDrawingChange ? (drawing) => props.onDoodleDrawingChange?.(drawing ? node.id : null) : undefined}
                />
            );

        case 'director-3d':
            return (
                <Director3DNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    onOpenDirector3D={props.onOpenDirector3D}
                />
            );

        case 'previs-stage':
            return (
                <PrevisStageNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    onOpenPrevisStage={props.onOpenPrevisStage}
                />
            );

        case 'gen-3d':
            return (
                <ThreeDNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    view={presentation.view}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    setConnections={props.setConnections}
                    updateNode={props.updateNode}
                    enableGenerationNodeAnimation={props.enableGenerationNodeAnimation}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId}
                    globalApiKey={props.globalApiKey}
                    apiConfigs={props.apiConfigs}
                    isModelHiddenInList={props.isModelHiddenInList}
                    setHistory={props.setHistory}
                    generateId={props.generateId}
                />
            );

        case 'world-3d':
            return (
                <World3DNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    view={presentation.view}
                    selectedNodeId={interaction.selectedNodeId}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    setConnections={props.setConnections}
                    updateNode={props.updateNode}
                    onStartCompactRefCanvasPick={props.onStartCompactRefCanvasPick}
                    compactRefCanvasPickTargetId={props.compactRefCanvasPickTargetId}
                    globalApiKey={props.globalApiKey}
                    apiConfigs={props.apiConfigs}
                />
            );

        case 'three-d-studio':
            return (
                <ThreeDStudioNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    viewZoom={presentation.view.zoom}
                />
            );
        default:
            return null;
    }
}

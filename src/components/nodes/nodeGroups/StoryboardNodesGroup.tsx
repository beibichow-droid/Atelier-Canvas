import React from 'react';
import type { NodeContentGroupProps } from './types';
import { nodeGroupShellSources } from './nodeGroupShellSources';

import StoryboardNodeInline from '../StoryboardNodeInline';
import StoryboardChartNodeInline from '../StoryboardChartNodeInline';
import { VideoAnalyzeNodeInline } from '../VideoAnalyzeNodeInline';
import { ShotBreakdownNodeInline } from '../ShotBreakdownNodeInline';
import { ScriptParseNodeInline } from '../ScriptParseNodeInline';
import VideoInputNodeInline from '../VideoInputNodeInline';
import VideoTimelineNodeInline from '../videoTimeline/VideoTimelineNodeInline';
import { CanvasIdleNodeShell } from '../CanvasIdleNodeShell';

export function StoryboardNodesGroup({ props, contentServices, displayQuality }: NodeContentGroupProps) {
    const { node } = props;
    const { presentation, interaction } = nodeGroupShellSources(contentServices);
    switch (node.type) {
        case 'video-timeline':
            return (
                <VideoTimelineNodeInline
                    node={node}
                    nodes={props.nodes}
                    isDark={presentation.isDark}
                    displayQuality={displayQuality}
                    selected={
                        interaction.selectedNodeId === node.id ||
                        Boolean(interaction.selectedNodeIds?.has(node.id))
                    }
                    updateNode={props.updateNode}
                    onRequestSelect={() => {
                        props.setSelectedNodeId?.(node.id);
                        props.setSelectedNodeIds?.(new Set([node.id]));
                    }}
                    setConnections={props.setConnections}
                    onDownloadFile={props.onDownloadFile}
                />
            );

        case 'video-input': {
            const hasVideoContent = Boolean(
                (typeof node.content === 'string' && node.content.trim()) ||
                (Array.isArray(node.frames) && node.frames.length > 0),
            );
            const keepFullVideoNode =
                !hasVideoContent ||
                node.extractingFrames === true ||
                node.isGenerating === true ||
                (!props.boxSelectLightShell && interaction.selectedNodeId === node.id);
            if (!keepFullVideoNode) {
                return <CanvasIdleNodeShell node={node} isDark={presentation.isDark} kind="video-input" />;
            }
            return (
                <VideoInputNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    frameSelectionRef={props.frameSelectionRef as any}
                    setFrameContextMenu={props.setFrameContextMenu as any}
                    renderQuality={displayQuality}
                />
            );
        }

        case 'video-analyze':
            return (
                <VideoAnalyzeNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    apiConfigs={props.apiConfigs}
                    generateId={props.generateId}
                    handleGeneratePrompts={props.handleGeneratePrompts}
                    handleAutoVideoAnalysis={props.handleAutoVideoAnalysis}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                />
            );

        case 'shot-breakdown':
            return (
                <ShotBreakdownNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    apiConfigs={props.apiConfigs}
                    generateId={props.generateId}
                    handleShotBreakdown={props.handleShotBreakdown}
                    notifyCanvas={props.notifyCanvas}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                />
            );

        case 'script-parse':
            return (
                <ScriptParseNodeInline
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    apiConfigs={props.apiConfigs}
                    handleScriptParse={props.handleScriptParse}
                    handleScriptParseCompose={props.handleScriptParseCompose}
                    handleScriptParseCreateGrid={props.handleScriptParseCreateGrid}
                    notifyCanvas={props.notifyCanvas}
                    setSelectedNodeId={props.setSelectedNodeId}
                    setSelectedNodeIds={props.setSelectedNodeIds}
                    setCharacterLibrary={props.setCharacterLibrary}
                    activeDropdown={props.activeDropdown}
                    setActiveDropdown={props.setActiveDropdown}
                    isModelHiddenInList={props.isModelHiddenInList}
                    selected={
                        interaction.selectedNodeId === node.id && (interaction.selectedNodeIds?.size ?? 0) <= 1
                    }
                />
            );

        case 'storyboard-chart-node':
            return (
                <StoryboardChartNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    connections={props.connections}
                    nodes={props.nodes}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    getConnectedInputImages={props.getConnectedInputImages}
                    getConnectedInputItems={props.getConnectedInputItems}
                    generateChartBatch={props.generateChartBatch}
                    generateFromScriptForChart={props.generateFromScriptForChart}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    generateId={props.generateId}
                    renderQuality={displayQuality}
                    chartArtStyles={props.chartArtStyles}
                />
            );

        case 'storyboard-node':
            return (
                <StoryboardNodeInline
                    node={node}
                    isDark={presentation.isDark}
                    apiConfigs={props.apiConfigs}
                    getConnectedVideoAnalyzeNode={props.getConnectedVideoAnalyzeNode}
                    importShotsFromAnalysis={props.importShotsFromAnalysis}
                    updateShot={props.updateShot}
                    generateSingleShot={props.generateSingleShot}
                    deleteShot={props.deleteShot}
                    addEmptyShot={props.addEmptyShot}
                    setLightboxItem={props.setLightboxItem}
                    setLightboxOpen={props.setLightboxOpen}
                    // 新增props - 用于节点连接检测和互通功能
                    nodes={props.nodes}
                    connections={props.connections}
                    getConnectedInputImages={props.getConnectedInputImages}
                    globalApiKey={props.globalApiKey}
                    dataVersion={props.dataVersion}
                    generateFromScript={props.generateFromScript}
                    splitImageToShots={props.splitImageToShots}
                    generateSequenceFromShot={props.generateSequenceFromShot}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    generateId={props.generateId}
                    characterLibrary={props.characterLibrary}
                    klingSubjectLibrary={props.klingSubjectLibrary}
                    setKlingSubjectsOpen={props.setKlingSubjectsOpen}
                    onDownloadStoryboardVideos={props.onDownloadStoryboardVideos}
                    isDownloading={props.isDownloading}
                    downloadProgress={props.downloadProgress}
                    storyboardCanvasPickTarget={props.storyboardCanvasPickTarget}
                    onStartStoryboardCanvasPick={props.onStartStoryboardCanvasPick}
                    materialLibraryTree={props.materialLibraryTree}
                    getMaterialLibraryPreviewUrl={props.getMaterialLibraryPreviewUrl}
                />
            );
        default:
            return null;
    }
}

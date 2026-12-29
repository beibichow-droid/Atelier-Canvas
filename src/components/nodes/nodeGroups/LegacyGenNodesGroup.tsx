import React from 'react';
import type { NodeContentGroupProps } from './types';
import { nodeGroupShellSources } from './nodeGroupShellSources';

import NovelInputNode from '../NovelInputNode';
import ExtractCharactersScenesNode from '../ExtractCharactersScenesNode';
import DescriptionNode from '../DescriptionNode';
import { GenerateImageNode } from '../GenerateImageNode';
import { GenerateVideoNode } from '../GenerateVideoNode';
import CreateCharacterSceneNode from '../CreateCharacterSceneNode';
import { getDurationsForModel, getDefaultDurationForModel, isGrokVideoModel, isVeoModel, isHailuoModel, supportsStartEndFrames, GROK_VIDEO_RATIOS } from '../../../config/api.constants';

export function LegacyGenNodesGroup({ props, contentServices, displayQuality }: NodeContentGroupProps) {
    const { node } = props;
    const { presentation } = nodeGroupShellSources(contentServices);
    switch (node.type) {
        case 'novel-input':
            return (
                <NovelInputNode
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    apiConfigs={props.apiConfigs}
                />
            );

        case 'extract-characters-scenes':
            return (
                <ExtractCharactersScenesNode
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                />
            );

        case 'character-description':
        case 'scene-description':
            return (
                <DescriptionNode
                    node={node}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setConnections={props.setConnections}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                />
            );

        case 'generate-character-image':
        case 'generate-scene-image':
            return (
                <GenerateImageNode
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setNodes={props.setNodes}
                    setHistory={props.setHistory}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    connectingSource={props.connectingSource}
                    connectingTarget={props.connectingTarget}
                    connectingInputType={props.connectingInputType}
                    setConnectingSource={props.setConnectingSource}
                    setConnectingTarget={props.setConnectingTarget}
                    setConnectingInputType={props.setConnectingInputType as any}
                    setConnections={props.setConnections}
                    setMousePos={props.setMousePos}
                    canvasRef={props.canvasRef}
                    view={presentation.view}
                    getConnectedImageForInput={props.getConnectedImageForInput}
                    generate={props.generate}
                    generateId={props.generateId}
                />
            );

        case 'generate-character-video':
        case 'generate-scene-video':
            return (
                <GenerateVideoNode
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    setHistory={props.setHistory}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    characterLibrary={props.characterLibrary}
                    getDurationsForModel={getDurationsForModel}
                    getDefaultDurationForModel={getDefaultDurationForModel}
                    isGrokVideoModel={isGrokVideoModel}
                    isVeoModel={isVeoModel}
                    isHailuoModel={isHailuoModel}
                    supportsStartEndFrames={supportsStartEndFrames}
                    GROK_VIDEO_RATIOS={GROK_VIDEO_RATIOS}
                    connectingSource={props.connectingSource}
                    connectingTarget={props.connectingTarget}
                    connectingInputType={props.connectingInputType}
                    setConnectingTarget={props.setConnectingTarget}
                    setConnectingInputType={props.setConnectingInputType as any}
                    setMousePos={props.setMousePos}
                    canvasRef={props.canvasRef}
                    view={presentation.view}
                    getConnectedImageForInput={props.getConnectedImageForInput}
                    generate={props.generate}
                />
            );

        case 'create-character':
        case 'create-scene':
            return (
                <CreateCharacterSceneNode
                    node={node}
                    nodes={props.nodes}
                    connections={props.connections}
                    isDark={presentation.isDark}
                    updateNode={props.updateNode}
                    apiConfigs={props.apiConfigs}
                    globalApiKey={props.globalApiKey}
                    setCharacterLibrary={props.setCharacterLibrary}
                />
            );
        default:
            return null;
    }
}

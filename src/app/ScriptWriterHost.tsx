import type { ScriptRevision } from '../features/scriptWriter/scriptWriterRevisions';
import React, { useEffect, useState } from 'react';
import type { ApiConfig } from '../config/api.types';
import { useScriptWriter } from '../hooks/useScriptWriter';
import { ScriptWriterSendDialog } from '../features/scriptWriter/ScriptWriterSendDialog';
import { collectScriptOutputs, episodeOutput, episodeStoryboards, itemOutput, shotOutput, storyboardPack, structuredShotOutput, scriptGenerationPrompt, type ScriptOutput, type ScriptSendTarget, type ScriptCanvasSender } from '../features/scriptWriter/scriptWriterTransfer';
import { storyboardPictures } from '../features/scriptWriter/scriptWriterVideoPrompt';
import type { CanvasNode } from '../types';
import { openStudioGenerationPrompt } from './studioShell/studioGenerationPromptTransfer';
import { goStudioCanvas } from './studioShell/studioShellStore';
import { LazyScriptWriterPanel } from './lazyDeferredUi';

export interface ScriptWriterHostProps {
    isDark: boolean;
    active?: boolean;
    onClose: () => void;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    onSendToCanvas: ScriptCanvasSender;
    getCanvasNodes?: () => CanvasNode[];
}

export function ScriptWriterHost({
    isDark,
    active = true,
    onClose,
    apiConfigs,
    globalApiKey,
    onSendToCanvas,
    getCanvasNodes,
}: ScriptWriterHostProps) {
    const {
        project: scriptProject,
        projectMetas: scriptProjectMetas,
        currentProjectId: currentScriptProjectId,
        setProjectName: setScriptProjectName,
        newProject: newScriptProject,
        newProjectFromRevision,
        switchProject: switchScriptProject,
        deleteProject: deleteScriptProject,
        setOutline: setScriptOutline,
        setScriptPromptCustom,
        setScriptSkillId,
        setEpisodeCount: setScriptEpisodeCount,
        importTxt: importScriptTxt,
        addEpisode: addScriptEpisode,
        removeEpisode: removeScriptEpisode,
        updateEpisode: updateScriptEpisode,
        selectedEpisodeId: selectedScriptEpisodeId,
        setSelectedEpisodeId: setSelectedScriptEpisodeId,
        scriptModel,
        setScriptModel,
        scriptEffort,
        setScriptEffort,
        scriptPlatformGroup,
        setScriptPlatformGroup,
        chatModels: scriptChatModels,
        smartSplitEpisodes,
        smartSplitByDuration,
        generateEpisodeScript,
        generateEpisodeStory,
        generateEpisodeShots,
        generateVideoPrompt,
        videoPromptModelId,
        setVideoPromptModelId,
        episodeTask,
        generationProgress,
        generationThought,
        moveEpisode,
        createDirectEpisode,
        cancelGeneration: cancelScriptGeneration,
        isSplitting: isScriptSplitting,
        isGeneratingEpisode: isGeneratingScriptEpisode,
        splitProgress: scriptSplitProgress,
        extractCharactersScenesProps,
        extractCharactersScenesPropsManual,
        isExtracting: isScriptExtracting,
        extractProgress: scriptExtractProgress,
        allStyles: scriptAllStyles,
        customStyles: scriptCustomStyles,
        addCustomStyle: addScriptCustomStyle,
        removeCustomStyle: removeScriptCustomStyle,
        updateCustomStyle: updateScriptCustomStyle,
        generateStyleWithAI: generateScriptStyleWithAI,
        isGeneratingStyle: isGeneratingScriptStyle,
        generateSceneConceptArt,
        isGeneratingConcept: isGeneratingScriptConcept,
        extractionModelId,
        setExtractionModelId,
        extractionSkillId,
        setExtractionSkillId,
    } = useScriptWriter({ apiConfigs, globalApiKey });

    const [revision, setRevision] = useState<ScriptRevision | null>(null);
    const [pending, setPending] = useState<{ outputs: ScriptOutput[]; selectAll?: boolean } | null>(null);
    const openSend = (outputs: ScriptOutput[], selectAll = false) => { if (outputs.length) setPending({ outputs, selectAll }); };
    const artLook = scriptAllStyles.find(item => item.id === scriptProject.extractionArtStyle)?.prompt || '';
    const busy = isScriptSplitting || Boolean(isGeneratingScriptEpisode) || Boolean(isScriptExtracting) || Boolean(isGeneratingScriptConcept);
    useEffect(() => { if (!active) { setPending(null); setRevision(null); } }, [active]);
    const send = async (outputs: ScriptOutput[], target: ScriptSendTarget) => {
        if (target === 'canvas') { await onSendToCanvas(outputs); goStudioCanvas(); }
        else openStudioGenerationPrompt(scriptGenerationPrompt(outputs));
    };

    return (
        <><LazyScriptWriterPanel
            isOpen={active}
            isDark={isDark}
            project={scriptProject}
            projectMetas={scriptProjectMetas}
            currentProjectId={currentScriptProjectId}
            selectedEpisodeId={selectedScriptEpisodeId}
            isSplitting={isScriptSplitting}
            isGeneratingEpisode={isGeneratingScriptEpisode}
            splitProgress={scriptSplitProgress}
            scriptModel={scriptModel}
            chatModels={scriptChatModels}
            onClose={onClose}
            onSetOutline={setScriptOutline}
            onSetEpisodeCount={setScriptEpisodeCount}
            onSetProjectName={setScriptProjectName}
            onImportTxt={importScriptTxt}
            onSmartSplit={count => { if (!busy) void smartSplitEpisodes(count); }}
            onSmartSplitByDuration={(total, segment) => { if (!busy) void smartSplitByDuration(total, segment); }}
            onAddEpisode={addScriptEpisode}
            onRemoveEpisode={removeScriptEpisode}
            onUpdateEpisode={updateScriptEpisode}
            onSelectEpisode={setSelectedScriptEpisodeId}
            onGenerateEpisode={id => { if (!busy) void generateEpisodeScript(id); }}
            onGenerateStory={id => { if (!busy) void generateEpisodeStory(id); }}
            onGenerateShots={(id, count, append, style) => { if (!busy) void generateEpisodeShots(id, count, append, style); }}
            onSendShots={episode => openSend((episode.shots || []).map(shot => structuredShotOutput(episode, shot)))}
            onMoveEpisode={moveEpisode}
            onDirectEpisode={createDirectEpisode}
            episodeTask={episodeTask}
            generationProgress={generationProgress}
            generationThought={generationThought}
            onCancelGeneration={cancelScriptGeneration}
            onSetScriptModel={setScriptModel}
            scriptEffort={scriptEffort}
            onSetScriptEffort={setScriptEffort}
            scriptPlatformGroup={scriptPlatformGroup}
            onSetScriptPlatformGroup={setScriptPlatformGroup}
            onSetScriptPromptCustom={setScriptPromptCustom}
            onSetScriptSkillId={setScriptSkillId}
            onNewProject={newScriptProject}
            onSwitchProject={switchScriptProject}
            onDeleteProject={deleteScriptProject}
            onOpenRevision={item => { setRevision(item); openSend(collectScriptOutputs({ ...scriptProject, ...item.content })); }}
            onChooseOutputs={() => openSend(collectScriptOutputs(scriptProject))}
            onSendEpisodes={episodes => openSend(episodes.map(episodeOutput))}
            onExtract={style => { if (!busy) void extractCharactersScenesProps(style); }}
            onExtractManual={(style, type, name) => { if (!busy) void extractCharactersScenesPropsManual(style, type, name); }}
            isExtracting={isScriptExtracting}
            extractProgress={scriptExtractProgress}
            onSendItem={(item, type) => openSend([itemOutput(item, type, artLook)])}
            onGenerateSceneConcept={(episode, scene, style, grid) => { if (!busy) void generateSceneConceptArt(episode, scene, style, grid); }}
            isGeneratingConcept={isGeneratingScriptConcept}
            onComposeStoryboards={episode => openSend(episodeStoryboards(episode, scriptProject.extraction, artLook), true)}
            onGenerateVideoPrompt={async (id, request) => {
                if (busy) return;
                await generateVideoPrompt(id, request, storyboardPictures(getCanvasNodes?.() || [], id));
            }}
            readBoards={episodeId => storyboardPictures(getCanvasNodes?.() || [], episodeId)}
            videoPromptModelId={videoPromptModelId}
            onSetVideoPromptModelId={setVideoPromptModelId}
            onSendVideo={episode => openSend(collectScriptOutputs(scriptProject).filter(item => item.id.startsWith(`video:${episode.id}:`) || item.id === `music:${episode.id}`), true)}
            onSendScene={(episodeId, scene, grid) => {
                const episode = scriptProject.episodes.find(item => item.id === episodeId);
                const previous = episode?.scenes?.filter(item => item.sceneNumber < scene.sceneNumber).at(-1);
                openSend(storyboardPack(episodeId, scene, scriptProject.extraction, previous, grid, artLook), true);
            }}
            onSendShot={(episodeId, sceneNumber, text) => openSend([shotOutput(episodeId, sceneNumber, text)])}
            allStyles={scriptAllStyles}
            customStyles={scriptCustomStyles}
            onAddCustomStyle={addScriptCustomStyle}
            onRemoveCustomStyle={removeScriptCustomStyle}
            onUpdateCustomStyle={updateScriptCustomStyle}
            onGenerateStyleWithAI={generateScriptStyleWithAI}
            isGeneratingStyle={isGeneratingScriptStyle}
            extractionModelId={extractionModelId}
            onSetExtractionModelId={setExtractionModelId}
            extractionSkillId={extractionSkillId}
            onSetExtractionSkillId={setExtractionSkillId}
        />{pending && <ScriptWriterSendDialog selectAll={pending.selectAll} onContinue={revision ? () => { newProjectFromRevision(revision); setRevision(null); setPending(null); } : undefined} outputs={pending.outputs} onClose={() => { setPending(null); setRevision(null); }} onSend={send} />}</>
    );
}

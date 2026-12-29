import React, { lazy, memo, Suspense } from 'react';
import type { CanvasNode, KlingSubject } from '../../../types';
import type { ApiConfig } from '../../../config/api.types';
import { isKlingV3OmniModel } from '../../../config/api.constants';
import {
    replaceKlingElementTagsInPrompt,
    replaceKlingImageTagsInPrompt,
} from './klingOmniPromptTags';

const LazyAudioSegmentSelector = lazy(() =>
    import('../../UI/AudioSegmentSelector').then((m) => ({ default: m.AudioSegmentSelector })),
);
const LazyKlingVideoUploadPanel = lazy(() =>
    import('../../UI/KlingVideoUploadPanel').then((m) => ({ default: m.KlingVideoUploadPanel })),
);
const LazyKlingImageUploadPanel = lazy(() =>
    import('../../UI/KlingImageUploadPanel').then((m) => ({ default: m.KlingImageUploadPanel })),
);
const LazyKlingSubjectSelector = lazy(() =>
    import('../../UI/KlingSubjectSelector').then((m) => ({ default: m.KlingSubjectSelector })),
);

export interface GenVideoModelOverlayPanelsProps {
    node: CanvasNode;
    isDark: boolean;
    isWan26: boolean;
    isKlingOmni: boolean;
    isKlingV3: boolean;
    currentModel: string;
    currentModelConfig?: ApiConfig;
    globalApiKey: string;
    genUseAliyunOss: boolean;
    globalOssUploadEnabled: boolean;
    klingSubjectLibrary: KlingSubject[];
    setKlingSubjectsOpen: React.Dispatch<React.SetStateAction<boolean>>;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    showKlingSubjectSelector: boolean;
    setShowKlingSubjectSelector: (show: boolean) => void;
    showKlingImageUploadPanel: boolean;
    setShowKlingImageUploadPanel: (show: boolean) => void;
    showAudioSegmentSelector: boolean;
    pendingAudioFile: File | null;
    onAudioClose: () => void;
    onAudioConfirm: (startTime: number, endTime: number) => void;
    showVideoSegmentSelector: boolean;
    onVideoClose: () => void;
    onVideoSegmentConfirm: (
        file: File,
        startTime: number,
        endTime: number,
        videoUrl?: string,
        referType?: 'base' | 'feature',
        keepOriginalSound?: 'yes' | 'no',
    ) => void;
}

const GenVideoModelOverlayPanelsComponent: React.FC<GenVideoModelOverlayPanelsProps> = ({
    node,
    isDark,
    isWan26,
    isKlingOmni,
    isKlingV3,
    currentModel,
    currentModelConfig,
    globalApiKey,
    genUseAliyunOss,
    globalOssUploadEnabled,
    klingSubjectLibrary,
    setKlingSubjectsOpen,
    updateNode,
    showKlingSubjectSelector,
    setShowKlingSubjectSelector,
    showKlingImageUploadPanel,
    setShowKlingImageUploadPanel,
    showAudioSegmentSelector,
    pendingAudioFile,
    onAudioClose,
    onAudioConfirm,
    showVideoSegmentSelector,
    onVideoClose,
    onVideoSegmentConfirm,
}) => {
    const isKlingV3Omni = isKlingV3OmniModel(currentModel);
    const isOmniLike = isKlingOmni;

    const showAudioPanel =
        node.type === 'gen-video' && isWan26 && showAudioSegmentSelector && pendingAudioFile;
    const showVideoPanel = node.type === 'gen-video' && isOmniLike && showVideoSegmentSelector;
    const showKlingImagePanel = node.type === 'gen-video' && isOmniLike && showKlingImageUploadPanel;
    const showSubjectPanel =
        node.type === 'gen-video' && (isOmniLike || isKlingV3) && showKlingSubjectSelector;

    if (!showAudioPanel && !showVideoPanel && !showKlingImagePanel && !showSubjectPanel) {
        return null;
    }

    return (
        <div data-gen-model-overlay-root className="contents">
        <Suspense fallback={null}>
            {showSubjectPanel && (
                <LazyKlingSubjectSelector
                    isOpen
                    isDark={isDark}
                    klingSubjectLibrary={klingSubjectLibrary}
                    selectedSubjects={(node.settings?.klingSubjects as string[]) || []}
                    onClose={() => setShowKlingSubjectSelector(false)}
                    onConfirm={(selectedIds) => {
                        const clamped = selectedIds.slice(0, 16);
                        const updatedPrompt = replaceKlingElementTagsInPrompt(node.prompt || '', clamped.length);
                        updateNode(node.id, {
                            prompt: updatedPrompt,
                            settings: { ...node.settings, klingSubjects: clamped },
                        });
                        setShowKlingSubjectSelector(false);
                    }}
                    onCreateSubject={() => {
                        setShowKlingSubjectSelector(false);
                        setKlingSubjectsOpen(true);
                    }}
                />
            )}
            {showAudioPanel && (
                <LazyAudioSegmentSelector
                    audioFile={pendingAudioFile}
                    isOpen
                    isDark={isDark}
                    minDuration={3}
                    maxDuration={15}
                    onClose={onAudioClose}
                    onConfirm={onAudioConfirm}
                />
            )}
            {showVideoPanel && (
                <LazyKlingVideoUploadPanel
                    isOpen
                    isDark={isDark}
                    maxDuration={isKlingV3Omni ? 15 : 10}
                    currentVideoFile={(node.settings?.klingVideoFile as File | null) || null}
                    apiKey={currentModelConfig?.key || globalApiKey}
                    baseUrl={currentModelConfig?.url}
                    useOssForUpload={genUseAliyunOss || globalOssUploadEnabled}
                    onClose={onVideoClose}
                    onConfirm={onVideoSegmentConfirm}
                />
            )}
            {showKlingImagePanel && (
                <LazyKlingImageUploadPanel
                    isOpen
                    isDark={isDark}
                    currentImages={(node.settings?.klingImages as Array<{ url: string; file: File }>) || []}
                    apiKey={currentModelConfig?.key || globalApiKey}
                    baseUrl={currentModelConfig?.url || 'https://ai.comfly.chat'}
                    maxImages={7}
                    useOssForUpload={genUseAliyunOss || globalOssUploadEnabled}
                    onClose={() => setShowKlingImageUploadPanel(false)}
                    onConfirm={(images) => {
                        const updatedPrompt = replaceKlingImageTagsInPrompt(node.prompt || '', images.length);
                        updateNode(node.id, {
                            prompt: updatedPrompt,
                            settings: { ...node.settings, klingImages: images },
                        });
                        setShowKlingImageUploadPanel(false);
                    }}
                />
            )}
        </Suspense>
        </div>
    );
};

export const GenVideoModelOverlayPanels = memo(GenVideoModelOverlayPanelsComponent);

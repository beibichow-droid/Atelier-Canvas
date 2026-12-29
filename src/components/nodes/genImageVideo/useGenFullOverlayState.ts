import { useCallback, useRef, useState } from 'react';
import type {
    GenFullOverlayBundle,
    UseGenFullOverlayStateParams,
} from './genFullOverlayTypes';

/** Wan/Kling 弹层与底栏控件状态：由 compact/full entry 注入 */
export function useGenFullOverlayState({
    node,
    updateNode,
    latestVideoInfoRef,
}: UseGenFullOverlayStateParams): GenFullOverlayBundle {
    const [wan26AudioError, setWan26AudioError] = useState<string>('');
    const wan26AudioFileInputRef = useRef<HTMLInputElement>(null);

    const [localShowAudioSelector, setLocalShowAudioSelector] = useState(false);
    const [localPendingAudioFile, setLocalPendingAudioFile] = useState<File | null>(null);

    const [showKlingSubjectSelector, setShowKlingSubjectSelector] = useState(false);
    const klingVideoFileInputRef = useRef<HTMLInputElement>(null);
    const [showKlingImageUploadPanel, setShowKlingImageUploadPanel] = useState(false);

    const showAudioSegmentSelector = localShowAudioSelector;
    const showVideoSegmentSelector = !!node.settings?.showVideoSegmentSelector;
    const pendingAudioFile = localPendingAudioFile;
    const pendingVideoFile = node.settings?.pendingVideoFile as File | null;
    const wan26AudioSegment = node.settings?.wan26AudioSegment as {
        startTime: number;
        endTime: number;
    } | null;
    const klingVideoSegment = node.settings?.klingVideoSegment as {
        startTime: number;
        endTime: number;
    } | null;

    const setShowAudioSegmentSelector = useCallback(
        (show: boolean) => {
            setLocalShowAudioSelector(show);
            updateNode(node.id, {
                settings: { ...node.settings, showAudioSegmentSelector: show },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const setPendingAudioFile = useCallback(
        (file: File | null) => {
            setLocalPendingAudioFile(file);
            updateNode(node.id, {
                settings: { ...node.settings, pendingAudioFile: file },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const setWan26AudioSegment = useCallback(
        (segment: { startTime: number; endTime: number } | null) => {
            updateNode(node.id, {
                settings: { ...node.settings, wan26AudioSegment: segment },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const setShowVideoSegmentSelector = useCallback(
        (show: boolean) => {
            updateNode(node.id, {
                settings: { ...node.settings, showVideoSegmentSelector: show },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const setPendingVideoFile = useCallback(
        (file: File | null) => {
            updateNode(node.id, {
                settings: { ...node.settings, pendingVideoFile: file },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const setKlingVideoSegment = useCallback(
        (segment: { startTime: number; endTime: number } | null) => {
            updateNode(node.id, {
                settings: { ...node.settings, klingVideoSegment: segment },
            });
        },
        [node.id, node.settings, updateNode],
    );

    const handleAudioSegmentConfirm = useCallback(
        (startTime: number, endTime: number) => {
            if (!localPendingAudioFile) return;
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    wan26AudioFile: localPendingAudioFile,
                    wan26AudioSegment: { startTime, endTime },
                    showAudioSegmentSelector: false,
                    pendingAudioFile: null,
                },
            });
            setLocalShowAudioSelector(false);
            setLocalPendingAudioFile(null);
            setWan26AudioError('');
        },
        [localPendingAudioFile, node.id, node.settings, updateNode],
    );

    const handleVideoSegmentConfirm = useCallback(
        (
            file: File,
            startTime: number,
            endTime: number,
            videoUrl?: string,
            referType?: 'base' | 'feature',
            keepOriginalSound?: 'yes' | 'no',
        ) => {
            latestVideoInfoRef.current = {
                klingVideoUrl: videoUrl,
                klingVideoReferType: referType || 'base',
                klingVideoKeepSound: keepOriginalSound || 'yes',
                klingVideoSegment: { startTime, endTime },
            };

            const newSettings = {
                ...node.settings,
                klingVideoFile: file,
                klingVideoSegment: { startTime, endTime },
                klingVideoUrl: videoUrl,
                klingVideoReferType: referType || 'base',
                klingVideoKeepSound: keepOriginalSound || 'yes',
                showVideoSegmentSelector: false,
                pendingVideoFile: null,
            };

            let newPrompt = node.prompt || '';
            if (videoUrl && !newPrompt.includes('<<<video_1>>>')) {
                newPrompt = newPrompt ? `${newPrompt} <<<video_1>>>` : '<<<video_1>>>';
            }

            updateNode(node.id, {
                settings: newSettings,
                prompt: newPrompt,
            });
        },
        [latestVideoInfoRef, node.id, node.prompt, node.settings, updateNode],
    );

    return {
        wan26AudioError,
        setWan26AudioError,
        wan26AudioFileInputRef,
        showAudioSegmentSelector,
        pendingAudioFile,
        showVideoSegmentSelector,
        pendingVideoFile,
        wan26AudioSegment,
        klingVideoSegment,
        showKlingSubjectSelector,
        setShowKlingSubjectSelector,
        showKlingImageUploadPanel,
        setShowKlingImageUploadPanel,
        klingVideoFileInputRef,
        setShowAudioSegmentSelector,
        setPendingAudioFile,
        setWan26AudioSegment,
        setShowVideoSegmentSelector,
        setPendingVideoFile,
        setKlingVideoSegment,
        handleAudioSegmentConfirm,
        handleVideoSegmentConfirm,
    };
}

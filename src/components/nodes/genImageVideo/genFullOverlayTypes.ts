import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode } from '../../../types';

export interface GenFullOverlayLatestVideoInfo {
    klingVideoUrl?: string;
    klingVideoReferType?: 'base' | 'feature';
    klingVideoKeepSound?: 'yes' | 'no';
    klingVideoSegment?: { startTime: number; endTime: number };
}

export interface GenFullOverlayBundle {
    wan26AudioError: string;
    setWan26AudioError: (value: string) => void;
    wan26AudioFileInputRef: MutableRefObject<HTMLInputElement | null>;
    showAudioSegmentSelector: boolean;
    pendingAudioFile: File | null;
    showVideoSegmentSelector: boolean;
    pendingVideoFile: File | null;
    wan26AudioSegment: { startTime: number; endTime: number } | null;
    klingVideoSegment: { startTime: number; endTime: number } | null;
    showKlingSubjectSelector: boolean;
    setShowKlingSubjectSelector: Dispatch<SetStateAction<boolean>>;
    showKlingImageUploadPanel: boolean;
    setShowKlingImageUploadPanel: Dispatch<SetStateAction<boolean>>;
    klingVideoFileInputRef: MutableRefObject<HTMLInputElement | null>;
    setShowAudioSegmentSelector: (show: boolean) => void;
    setPendingAudioFile: (file: File | null) => void;
    setWan26AudioSegment: (segment: { startTime: number; endTime: number } | null) => void;
    setShowVideoSegmentSelector: (show: boolean) => void;
    setPendingVideoFile: (file: File | null) => void;
    setKlingVideoSegment: (segment: { startTime: number; endTime: number } | null) => void;
    handleAudioSegmentConfirm: (startTime: number, endTime: number) => void;
    handleVideoSegmentConfirm: (
        file: File,
        startTime: number,
        endTime: number,
        videoUrl?: string,
        referType?: 'base' | 'feature',
        keepOriginalSound?: 'yes' | 'no',
    ) => void;
}

const noop = () => undefined;

/** 紧凑 chunk 不注入 full overlay 时的占位（避免可选链散落） */
export function createGenFullOverlayStub(): GenFullOverlayBundle {
    const noopRef = { current: null } as MutableRefObject<HTMLInputElement | null>;
    return {
        wan26AudioError: '',
        setWan26AudioError: noop,
        wan26AudioFileInputRef: noopRef,
        showAudioSegmentSelector: false,
        pendingAudioFile: null,
        showVideoSegmentSelector: false,
        pendingVideoFile: null,
        wan26AudioSegment: null,
        klingVideoSegment: null,
        showKlingSubjectSelector: false,
        setShowKlingSubjectSelector: noop as Dispatch<SetStateAction<boolean>>,
        showKlingImageUploadPanel: false,
        setShowKlingImageUploadPanel: noop as Dispatch<SetStateAction<boolean>>,
        klingVideoFileInputRef: noopRef,
        setShowAudioSegmentSelector: noop,
        setPendingAudioFile: noop,
        setWan26AudioSegment: noop,
        setShowVideoSegmentSelector: noop,
        setPendingVideoFile: noop,
        setKlingVideoSegment: noop,
        handleAudioSegmentConfirm: noop,
        handleVideoSegmentConfirm: noop,
    };
}

export interface UseGenFullOverlayStateParams {
    node: CanvasNode;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    latestVideoInfoRef: MutableRefObject<GenFullOverlayLatestVideoInfo>;
}

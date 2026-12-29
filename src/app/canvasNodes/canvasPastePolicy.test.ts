import { expect, it } from 'vitest';
import { decideCanvasPasteTarget, isPastedAudioFile } from './canvasPastePolicy';

const idle = {
    isTextInput: false,
    isProcessing: false,
    selectedNodeType: null as string | null,
    hasImageItem: false,
    hasVideoItem: false,
    hasAudioItem: false,
    singleAudioFile: false,
    hasCanvasFiles: false,
};

it('leaves text inputs alone and prefers selected media node over canvas drop', () => {
    expect(decideCanvasPasteTarget({ ...idle, isTextInput: true, hasCanvasFiles: true })).toBe('ignore');
    expect(decideCanvasPasteTarget({
        ...idle,
        selectedNodeType: 'input-image',
        hasImageItem: true,
        hasCanvasFiles: true,
    })).toBe('into-media-image');
    expect(decideCanvasPasteTarget({
        ...idle,
        selectedNodeType: 'video-input',
        hasVideoItem: true,
    })).toBe('into-media-video');
    expect(decideCanvasPasteTarget({
        ...idle,
        selectedNodeType: 'input-image',
        hasAudioItem: true,
    })).toBe('into-media-audio');
    expect(decideCanvasPasteTarget({
        ...idle,
        selectedNodeType: 'video-input',
        hasAudioItem: true,
        hasCanvasFiles: true,
    })).toBe('canvas-files');
    expect(decideCanvasPasteTarget({
        ...idle,
        selectedNodeType: 'input-image',
        singleAudioFile: true,
        hasCanvasFiles: true,
    })).toBe('into-media-audio-file');
    expect(decideCanvasPasteTarget({ ...idle, hasCanvasFiles: true })).toBe('canvas-files');
    expect(isPastedAudioFile({ type: '', name: 'a.mp3' })).toBe(true);
    expect(isPastedAudioFile({ type: 'text/plain', name: 'a.txt' })).toBe(false);
});

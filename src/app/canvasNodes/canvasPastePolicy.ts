export function decideCanvasPasteTarget(p: {
    isTextInput: boolean;
    isProcessing: boolean;
    selectedNodeType: string | null;
    hasImageItem: boolean;
    hasVideoItem: boolean;
    hasAudioItem: boolean;
    singleAudioFile: boolean;
    hasCanvasFiles: boolean;
}):
    | 'ignore'
    | 'into-media-image'
    | 'into-media-video'
    | 'into-media-audio'
    | 'into-media-audio-file'
    | 'canvas-files'
    | 'none' {
    if (p.isTextInput || p.isProcessing) return 'ignore';
    const intoMedia = p.selectedNodeType === 'input-image' || p.selectedNodeType === 'video-input';
    if (intoMedia) {
        if (p.hasImageItem) return 'into-media-image';
        if (p.hasVideoItem) return 'into-media-video';
        if (p.hasAudioItem && p.selectedNodeType === 'input-image') return 'into-media-audio';
        if (p.selectedNodeType === 'input-image' && p.singleAudioFile) return 'into-media-audio-file';
    }
    if (p.hasCanvasFiles) return 'canvas-files';
    return 'none';
}

export function isPastedAudioFile(file: { type: string; name: string }): boolean {
    return file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name);
}

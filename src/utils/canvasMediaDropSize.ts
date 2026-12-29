/** Shared media-drop defaults; kept independent of media restoration/IO. */
export function defaultCanvasNodeSizeForMediaDrop(mediaType: 'image' | 'video' | 'audio' | '3d'): { width: number; height: number } {
    return mediaType === 'audio' ? { width: 444, height: 250 } : { width: 250, height: 250 };
}
